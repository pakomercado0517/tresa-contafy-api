import { Op } from 'sequelize';
import {
  AccruedExpense,
  PaymentComplement,
  PaymentComplementItem,
  Profile,
  ProfilePaymentComplement,
} from '../database/models/index.js';
import { calculateMesYAno } from '../parsers/base.parser.js';
import {
  expensesDiotBatchKey,
  getExpensesListTtlSeconds,
  getJson,
  profileIndexKey,
  setJson,
} from './cache.service.js';
import { buildDiotBatch } from './diot-batch.builder.js';
import type { DiotDesglose, DiotLineaImpuesto, DiotTrasladoDr, ImpuestosDrPayload } from '../types/cfdi.types.js';
import type {
  DiotAjuste,
  DiotBatchComplementSource,
  DiotBatchExpenseSource,
  DiotBatchReport,
  DiotBatchSource,
} from '../types/expense-diot-batch.types.js';
import type { DiotQueryParams } from '../types/expense-diot.types.js';
import { AppError } from '../utils/AppError.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function readNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readLinea(value: unknown): DiotLineaImpuesto | null {
  if (!isRecord(value)) return null;
  return {
    base: asNumber(value.base),
    impuesto: readNullableString(value.impuesto),
    tipoFactor: readNullableString(value.tipoFactor),
    tasa: readNullableString(value.tasa),
    importe: asNumber(value.importe),
    objetoImp: readNullableString(value.objetoImp),
  };
}

function readDesglose(value: unknown): DiotDesglose | null {
  if (!isRecord(value) || !Array.isArray(value.lineas)) return null;
  const metodo = value.metodoPago;
  const lineas = value.lineas.map(readLinea).filter((linea): linea is DiotLineaImpuesto => linea !== null);
  return {
    tipoComprobante: typeof value.tipoComprobante === 'string' ? value.tipoComprobante : '',
    metodoPago: metodo === 'PUE' || metodo === 'PPD' ? metodo : null,
    moneda: typeof value.moneda === 'string' ? value.moneda : 'MXN',
    tipoCambio: value.tipoCambio === null || value.tipoCambio === undefined ? null : asNumber(value.tipoCambio),
    retencionIva: asNumber(value.retencionIva),
    lineas,
  };
}

function readTraslado(value: unknown): DiotTrasladoDr | null {
  if (!isRecord(value)) return null;
  const impuesto = readNullableString(value.impuesto);
  if (!impuesto) return null;
  return {
    baseDR: asNumber(value.baseDR),
    impuesto,
    tipoFactor: typeof value.tipoFactor === 'string' ? value.tipoFactor : '',
    tasa: readNullableString(value.tasa),
    importeDR: asNumber(value.importeDR),
  };
}

function readImpuestosDr(value: unknown): ImpuestosDrPayload | null {
  if (!isRecord(value) || !Array.isArray(value.traslados)) return null;
  const traslados = value.traslados
    .map(readTraslado)
    .filter((traslado): traslado is DiotTrasladoDr => traslado !== null);
  return {
    impPagado: asNumber(value.impPagado),
    moneda: typeof value.moneda === 'string' ? value.moneda : 'MXN',
    tipoCambio: value.tipoCambio === null || value.tipoCambio === undefined ? null : asNumber(value.tipoCambio),
    objetoImp: readNullableString(value.objetoImp),
    traslados,
    retencionIva: asNumber(value.retencionIva),
  };
}

function mapExpense(expense: AccruedExpense): DiotBatchExpenseSource {
  const tipo = expense.tipo;
  return {
    kind: 'expense',
    uuid: expense.uuid ?? '',
    rfc: expense.rfc_emisor,
    nombre: expense.nombre_emisor,
    tipo: tipo === 'PUE' || tipo === 'PPD' || tipo === 'COMPLEMENTO_PAGO' ? tipo : null,
    tipoOrigen: expense.tipo_origen,
    subtotal: asNumber(expense.subtotal),
    total: asNumber(expense.total),
    fecha: asDate(expense.fecha),
    desglose: readDesglose(expense.diot_desglose),
  };
}

function mapComplement(
  item: PaymentComplementItem,
  expense: AccruedExpense | null
): DiotBatchComplementSource {
  const tipo = expense?.tipo ?? null;
  return {
    kind: 'complement',
    uuid: item.factura_uuid,
    fechaPago: asDate(item.fecha_pago),
    impuestosDr: readImpuestosDr(item.impuestos_dr),
    factura: expense
      ? {
          rfc: expense.rfc_emisor,
          nombre: expense.nombre_emisor,
          tipo: tipo === 'PUE' || tipo === 'PPD' || tipo === 'COMPLEMENTO_PAGO' ? tipo : null,
          total: asNumber(expense.total),
          desglose: readDesglose(expense.diot_desglose),
        }
      : null,
  };
}

async function loadSources(params: DiotQueryParams): Promise<DiotBatchSource[]> {
  const rangeStart = new Date(Date.UTC(params.año, params.mes - 1, 1) - DAY_MS);
  const rangeEnd = new Date(Date.UTC(params.año, params.mes, 1) + DAY_MS);

  const [expenses, items] = await Promise.all([
    AccruedExpense.findAll({
      where: { profile_id: params.profileId, mes: params.mes, año: params.año },
      attributes: [
        'uuid',
        'rfc_emisor',
        'nombre_emisor',
        'tipo',
        'tipo_origen',
        'subtotal',
        'total',
        'fecha',
        'diot_desglose',
      ],
    }),
    PaymentComplementItem.findAll({
      where: {
        profile_id: params.profileId,
        fecha_pago: { [Op.gte]: rangeStart, [Op.lt]: rangeEnd },
      },
      include: [
        {
          model: PaymentComplement,
          as: 'complement',
          required: true,
          attributes: ['id'],
          include: [
            {
              model: ProfilePaymentComplement,
              as: 'profile_links',
              required: true,
              attributes: ['id'],
              where: { profile_id: params.profileId, role: 'EGRESO' },
            },
          ],
        },
      ],
    }),
  ]);

  const periodItems = items.filter((item) => {
    const parts = calculateMesYAno(asDate(item.fecha_pago));
    return parts.mes === params.mes && parts.año === params.año;
  });
  const uuids = [...new Set(periodItems.map((item) => item.factura_uuid))];
  const related =
    uuids.length === 0
      ? []
      : await AccruedExpense.findAll({
          where: { profile_id: params.profileId, uuid: { [Op.in]: uuids } },
          attributes: ['uuid', 'rfc_emisor', 'nombre_emisor', 'tipo', 'total', 'diot_desglose'],
        });
  const relatedByUuid = new Map(
    related.flatMap((expense) => (expense.uuid ? [[expense.uuid, expense] as const] : []))
  );

  return [
    ...expenses.map(mapExpense),
    ...periodItems.map((item) => mapComplement(item, relatedByUuid.get(item.factura_uuid) ?? null)),
  ];
}

export async function getExpenseDiotBatchService(
  userId: string,
  params: DiotQueryParams,
  ajustes: DiotAjuste[] = []
): Promise<DiotBatchReport> {
  const profile = await Profile.findOne({
    where: { id: params.profileId, user_id: userId },
    attributes: ['id'],
  });
  if (!profile) throw new AppError('Perfil no encontrado', 404);

  const cacheable = ajustes.length === 0;
  const cacheKey = expensesDiotBatchKey(params.profileId, params.año, params.mes);
  const cacheMeta = { profileId: params.profileId, domain: 'expenses' as const };

  if (cacheable) {
    const cached = await getJson<DiotBatchReport>(cacheKey, cacheMeta);
    if (cached) return cached;
  }

  const sources = await loadSources(params);
  const report = buildDiotBatch({ mes: params.mes, año: params.año }, sources, ajustes);

  if (cacheable) {
    await setJson(
      cacheKey,
      report,
      { ttlSeconds: getExpensesListTtlSeconds(), indexKey: profileIndexKey(params.profileId) },
      cacheMeta
    );
  }

  return report;
}
