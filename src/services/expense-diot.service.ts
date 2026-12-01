import { col, fn, Op } from 'sequelize';
import { AccruedExpense, Profile } from '../database/models/index.js';
import {
  expensesDiotKey,
  getExpensesListTtlSeconds,
  getJson,
  profileIndexKey,
  setJson,
} from './cache.service.js';
import type { DiotAggregateRow, DiotQueryParams, DiotReport, DiotSupplierRow } from '../types/expense-diot.types.js';
import { AppError } from '../utils/AppError.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toCount(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.trunc(parsed);
}

function toMoney(value: string | number | null): number {
  if (value === null) {
    return 0;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.round(parsed * 100) / 100;
}

function readStringOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new AppError(`Respuesta de agregación DIOT inválida (${field})`, 500);
  }
  return value;
}

function readCount(value: unknown): string | number {
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  throw new AppError('Respuesta de agregación DIOT inválida (num_facturas)', 500);
}

function readMoney(value: unknown): string | number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  throw new AppError('Respuesta de agregación DIOT inválida (total_sin_iva)', 500);
}

function readAggregateRow(value: unknown): DiotAggregateRow {
  if (!isRecord(value)) {
    throw new AppError('Respuesta de agregación DIOT inválida', 500);
  }

  return {
    rfc_emisor: readStringOrNull(value.rfc_emisor, 'rfc_emisor'),
    nombre_emisor: readStringOrNull(value.nombre_emisor, 'nombre_emisor'),
    num_facturas: readCount(value.num_facturas),
    total_sin_iva: readMoney(value.total_sin_iva),
  };
}

function buildReport(params: DiotQueryParams, rows: DiotAggregateRow[]): DiotReport {
  const suppliers: DiotSupplierRow[] = [];
  let sinRfcCount = 0;
  let sinRfcTotal = 0;

  for (const row of rows) {
    const numFacturas = toCount(row.num_facturas);
    const totalSinIva = toMoney(row.total_sin_iva);
    const rfc = row.rfc_emisor?.trim() ?? '';

    if (rfc.length === 0) {
      sinRfcCount += numFacturas;
      sinRfcTotal = toMoney(sinRfcTotal + totalSinIva);
      continue;
    }

    suppliers.push({
      rfc_emisor: rfc,
      nombre_emisor: row.nombre_emisor,
      num_facturas: numFacturas,
      total_sin_iva: totalSinIva,
    });
  }

  suppliers.sort((left, right) => right.total_sin_iva - left.total_sin_iva);

  const totalSinIva = toMoney(suppliers.reduce((sum, row) => sum + row.total_sin_iva, 0));

  return {
    data: suppliers,
    sin_rfc: {
      num_facturas: sinRfcCount,
      total_sin_iva: sinRfcTotal,
    },
    periodo: { mes: params.mes, año: params.año },
    total_sin_iva: totalSinIva,
  };
}

async function fetchDiotFromDb(params: DiotQueryParams): Promise<DiotReport> {
  const rawRows: unknown = await AccruedExpense.findAll({
    attributes: [
      'rfc_emisor',
      [fn('MAX', col('nombre_emisor')), 'nombre_emisor'],
      [fn('COUNT', col('id')), 'num_facturas'],
      [fn('SUM', col('subtotal')), 'total_sin_iva'],
    ],
    where: {
      profile_id: params.profileId,
      mes: params.mes,
      año: params.año,
      [Op.or]: [{ tipo: null }, { tipo: { [Op.ne]: 'COMPLEMENTO_PAGO' } }],
    },
    group: ['rfc_emisor'],
    raw: true,
  });

  if (!Array.isArray(rawRows)) {
    throw new AppError('Respuesta de agregación DIOT inválida', 500);
  }

  return buildReport(params, rawRows.map(readAggregateRow));
}

export async function getExpenseDiotService(
  userId: string,
  params: DiotQueryParams
): Promise<DiotReport> {
  const profile = await Profile.findOne({
    where: { id: params.profileId, user_id: userId },
    attributes: ['id'],
  });

  if (!profile) {
    throw new AppError('Perfil no encontrado', 404);
  }

  const cacheKey = expensesDiotKey(params.profileId, params.año, params.mes);
  const cacheMeta = { profileId: params.profileId, domain: 'expenses' as const };

  const cached = await getJson<DiotReport>(cacheKey, cacheMeta);
  if (cached) {
    return cached;
  }

  const result = await fetchDiotFromDb(params);
  await setJson(
    cacheKey,
    result,
    { ttlSeconds: getExpensesListTtlSeconds(), indexKey: profileIndexKey(params.profileId) },
    cacheMeta
  );

  return result;
}
