import type { DiotLineaImpuesto } from '../types/cfdi.types.js';
import type {
  DiotAjuste,
  DiotAviso,
  DiotBatchDocumento,
  DiotBatchFila,
  DiotBatchPeriodo,
  DiotBatchReport,
  DiotBatchSource,
  DiotOrigenDocumento,
  DiotRegionAjuste,
  DiotTipoTercero,
} from '../types/expense-diot-batch.types.js';
import { AppError } from '../utils/AppError.js';

type Bucket = 'norte' | 'sur' | 'tasa16' | 'exento' | 'tasa0' | 'noObjeto';

interface BucketSum {
  base: number;
  iva: number;
  devBase: number;
  devIva: number;
}

interface GroupState {
  rfc: string;
  nombre: string | null;
  tipoTercero: DiotTipoTercero;
  operacion: string;
  porcentaje: number;
  region: DiotRegionAjuste | null;
  manifiesto: '01' | '02';
  buckets: Record<Bucket, BucketSum>;
  retencionCents: number;
  avisos: Set<DiotAviso>;
  documentos: DiotBatchDocumento[];
  uuids: Set<string>;
  creditUuids: Set<string>;
}

interface ResolvedAjuste {
  tipoTercero: DiotTipoTercero;
  operacion: string;
  porcentaje: number;
  region: DiotRegionAjuste | null;
  manifiesto: '01' | '02';
}

const OPERACIONES: Record<DiotTipoTercero, readonly string[]> = {
  '04': ['02', '03', '06', '08', '85'],
  '05': ['02', '03', '07'],
  '15': ['87'],
};

const OPERACION_DEFAULT: Record<DiotTipoTercero, string> = {
  '04': '85',
  '05': '07',
  '15': '87',
};

const AVISO_ORDEN: readonly DiotAviso[] = [
  'PRORRATEO_ESTIMADO',
  'NOTA_EXCEDE_BASE',
  'TASA_8_SIN_DOMICILIO',
  'EXTRANJERO_SIN_PAIS',
];

const BUCKETS: readonly Bucket[] = ['norte', 'sur', 'tasa16', 'exento', 'tasa0', 'noObjeto'];

function emptyBuckets(): Record<Bucket, BucketSum> {
  return {
    norte: { base: 0, iva: 0, devBase: 0, devIva: 0 },
    sur: { base: 0, iva: 0, devBase: 0, devIva: 0 },
    tasa16: { base: 0, iva: 0, devBase: 0, devIva: 0 },
    exento: { base: 0, iva: 0, devBase: 0, devIva: 0 },
    tasa0: { base: 0, iva: 0, devBase: 0, devIva: 0 },
    noObjeto: { base: 0, iva: 0, devBase: 0, devIva: 0 },
  };
}

function normalizeRfc(rfc: string | null): string {
  return (rfc ?? '').replace(/\s+/g, '').toUpperCase();
}

export function inferTipoTercero(rfc: string): DiotTipoTercero {
  if (rfc === 'XAXX010101000') return '15';
  if (rfc === 'XEXX010101000') return '05';
  if (rfc.length === 12 || rfc.length === 13) return '04';
  return '05';
}

function toCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

function pesosFromCents(cents: number): number {
  if (cents <= 0) return 0;
  return Math.round(cents / 100);
}

function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

function conversionFactor(moneda: string, tipoCambio: number | null): number | null {
  const code = moneda.trim().toUpperCase();
  if (code.length === 0 || code === 'MXN') return 1;
  if (tipoCambio === null || !Number.isFinite(tipoCambio) || tipoCambio <= 0) return null;
  return tipoCambio;
}

function formatMexicoDate(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha);
}

function classifyLine(linea: DiotLineaImpuesto): Bucket | 'tasa8' | null {
  if (linea.tipoFactor === 'Exento' && (linea.impuesto === '002' || linea.impuesto === null)) {
    return 'exento';
  }
  if (linea.impuesto === '002' && linea.tipoFactor === 'Tasa') {
    if (linea.tasa === '0.160000') return 'tasa16';
    if (linea.tasa === '0.080000') return 'tasa8';
    if (linea.tasa === '0.000000') return 'tasa0';
  }
  if (linea.objetoImp === '01' || linea.objetoImp === '03') return 'noObjeto';
  return null;
}

function placeRate(bucket: Bucket | 'tasa8', region: DiotRegionAjuste | null): Bucket {
  if (bucket !== 'tasa8') return bucket;
  return region === 'sur' ? 'sur' : 'norte';
}

function writePesos(campos: Array<string | null>, field: number, cents: number): void {
  const pesos = pesosFromCents(cents);
  if (pesos <= 0) return;
  if (pesos >= 100_000_000_000_000) {
    throw new AppError('Un importe de la DIOT supera 14 dígitos', 400);
  }
  campos[field - 1] = String(pesos);
}

function splitIva(netCents: number, porcentaje: number): { acred: number; noAcred: number } {
  const net = Math.max(0, netCents) / 100;
  const total = Math.round(net);
  const noAcred = Math.round((net * porcentaje) / 100);
  return { acred: Math.max(0, total - noAcred), noAcred };
}

function resolveAjustes(
  sources: DiotBatchSource[],
  ajustes: DiotAjuste[]
): Map<string, ResolvedAjuste> {
  const tipos = new Map<string, DiotTipoTercero>();
  for (const source of sources) {
    const rfc = normalizeRfc(source.kind === 'expense' ? source.rfc : source.factura?.rfc ?? null);
    if (rfc.length === 0 || tipos.has(rfc)) continue;
    tipos.set(rfc, inferTipoTercero(rfc));
  }

  const resolved = new Map<string, ResolvedAjuste>();
  for (const ajuste of ajustes) {
    const rfc = normalizeRfc(ajuste.rfc);
    const inferido = tipos.get(rfc);
    if (!inferido) continue;
    if (ajuste.tipo_tercero !== inferido) {
      throw new AppError('El tipo de tercero no se puede modificar', 400);
    }
    if (!OPERACIONES[inferido].includes(ajuste.tipo_operacion)) {
      throw new AppError(
        'El tipo de operación no corresponde al tipo de tercero',
        400,
        'OPERACION_INVALIDA'
      );
    }
    resolved.set(rfc, {
      tipoTercero: inferido,
      operacion: ajuste.tipo_operacion,
      porcentaje: ajuste.iva_no_acreditable_porcentaje,
      region: ajuste.region,
      manifiesto: ajuste.manifiesto,
    });
  }
  return resolved;
}

function ajusteDe(rfc: string, tipo: DiotTipoTercero, ajustes: Map<string, ResolvedAjuste>): ResolvedAjuste {
  return (
    ajustes.get(rfc) ?? {
      tipoTercero: tipo,
      operacion: OPERACION_DEFAULT[tipo],
      porcentaje: 0,
      region: null,
      manifiesto: '01',
    }
  );
}

function groupKey(rfc: string, tipo: DiotTipoTercero, operacion: string): string {
  return `${rfc}|${tipo}|${operacion}`;
}

/**
 * Arma las filas de 54 campos a partir de movimientos ya recortados al periodo.
 * No lee la base. Los ajustes no se persisten.
 */
export function buildDiotBatch(
  periodo: DiotBatchPeriodo,
  sources: DiotBatchSource[],
  ajustes: DiotAjuste[] = []
): DiotBatchReport {
  const resolved = resolveAjustes(sources, ajustes);
  const groups = new Map<string, GroupState>();
  const excluidos = {
    sin_rfc: { num_documentos: 0, totalCents: 0 },
    ppd_sin_complemento: 0,
    manuales: 0,
    sin_desglose: 0,
    moneda_extranjera: 0,
    notas_sin_base: 0,
  };
  const ppdUuids = new Set<string>();
  const pagados = new Set<string>();

  const ensureGroup = (
    rfc: string,
    nombre: string | null,
    config: ResolvedAjuste
  ): GroupState => {
    const key = groupKey(rfc, config.tipoTercero, config.operacion);
    const existing = groups.get(key);
    if (existing) {
      if (!existing.nombre && nombre) existing.nombre = nombre;
      return existing;
    }
    const created: GroupState = {
      rfc,
      nombre,
      tipoTercero: config.tipoTercero,
      operacion: config.operacion,
      porcentaje: config.porcentaje,
      region: config.region,
      manifiesto: config.manifiesto,
      buckets: emptyBuckets(),
      retencionCents: 0,
      avisos: new Set(),
      documentos: [],
      uuids: new Set(),
      creditUuids: new Set(),
    };
    if (config.tipoTercero === '05') created.avisos.add('EXTRANJERO_SIN_PAIS');
    groups.set(key, created);
    return created;
  };

  const pushLine = (
    group: GroupState,
    input: {
      bucket: Bucket | 'tasa8';
      baseCents: number;
      ivaCents: number;
      credit: boolean;
      uuid: string;
      origen: DiotOrigenDocumento;
      tipoComprobante: string;
      fecha: Date;
      moneda: string;
      tasa: string | null;
      estimado: boolean;
    }
  ): void => {
    const bucket = placeRate(input.bucket, group.region);
    const sum = group.buckets[bucket];
    if (input.credit) {
      sum.devBase += input.baseCents;
      sum.devIva += input.ivaCents;
      group.creditUuids.add(input.uuid);
    } else {
      sum.base += input.baseCents;
      sum.iva += input.ivaCents;
    }
    if (input.bucket === 'tasa8') group.avisos.add('TASA_8_SIN_DOMICILIO');
    if (input.estimado) group.avisos.add('PRORRATEO_ESTIMADO');
    group.uuids.add(input.uuid);
    group.documentos.push({
      uuid: input.uuid,
      origen: input.origen,
      tipo_comprobante: input.tipoComprobante,
      fecha_pago: formatMexicoDate(input.fecha),
      moneda: input.moneda.trim().toUpperCase() || 'MXN',
      base: money(input.baseCents),
      iva: money(input.ivaCents),
      tasa: input.tasa,
      estimado: input.estimado,
    });
  };

  const addLines = (
    group: GroupState,
    lineas: DiotLineaImpuesto[],
    factor: number,
    meta: {
      credit: boolean;
      uuid: string;
      origen: DiotOrigenDocumento;
      tipoComprobante: string;
      fecha: Date;
      moneda: string;
      estimado: boolean;
    }
  ): boolean => {
    let added = false;
    for (const linea of lineas) {
      const bucket = classifyLine(linea);
      if (!bucket) continue;
      pushLine(group, {
        bucket,
        baseCents: toCents(linea.base * factor),
        ivaCents: toCents(linea.importe * factor),
        credit: meta.credit,
        uuid: meta.uuid,
        origen: meta.origen,
        tipoComprobante: meta.tipoComprobante,
        fecha: meta.fecha,
        moneda: meta.moneda,
        tasa: linea.tasa,
        estimado: meta.estimado,
      });
      added = true;
    }
    return added;
  };

  for (const source of sources) {
    if (source.kind === 'complement') pagados.add(source.uuid);
  }

  for (const source of sources) {
    if (source.kind === 'expense') {
      if (source.tipoOrigen === 'MANUAL') {
        excluidos.manuales += 1;
        continue;
      }
      const rfc = normalizeRfc(source.rfc);
      if (rfc.length === 0) {
        excluidos.sin_rfc.num_documentos += 1;
        excluidos.sin_rfc.totalCents += toCents(source.subtotal);
        continue;
      }
      const credit = source.desglose?.tipoComprobante === 'E';
      const paymentRow =
        source.tipo === 'COMPLEMENTO_PAGO' || source.desglose?.tipoComprobante === 'P';
      if (paymentRow) continue;
      const ppd =
        !credit && (source.tipo === 'PPD' || source.desglose?.metodoPago === 'PPD');
      if (ppd) {
        ppdUuids.add(source.uuid);
        continue;
      }
      if (!source.desglose || source.desglose.lineas.length === 0) {
        excluidos.sin_desglose += 1;
        continue;
      }
      const factor = conversionFactor(source.desglose.moneda, source.desglose.tipoCambio);
      if (factor === null) {
        excluidos.moneda_extranjera += 1;
        continue;
      }
      const config = ajusteDe(rfc, inferTipoTercero(rfc), resolved);
      const group = ensureGroup(rfc, source.nombre, config);
      const added = addLines(group, source.desglose.lineas, factor, {
        credit,
        uuid: source.uuid,
        origen: credit ? 'EGRESO' : 'PUE',
        tipoComprobante: source.desglose.tipoComprobante || (credit ? 'E' : 'I'),
        fecha: source.fecha,
        moneda: source.desglose.moneda,
        estimado: false,
      });
      if (!added) {
        excluidos.sin_desglose += 1;
        continue;
      }
      const retencion = toCents(source.desglose.retencionIva * factor);
      group.retencionCents += credit ? -retencion : retencion;
      continue;
    }

    const factura = source.factura;
    const rfc = normalizeRfc(factura?.rfc ?? null);
    if (!factura || rfc.length === 0 || factura.tipo === 'PUE') {
      if (factura?.tipo !== 'PUE') excluidos.sin_desglose += 1;
      continue;
    }
    if (source.impuestosDr === null) {
      excluidos.sin_desglose += 1;
      continue;
    }
    const factor = conversionFactor(source.impuestosDr.moneda, source.impuestosDr.tipoCambio);
    if (factor === null) {
      excluidos.moneda_extranjera += 1;
      continue;
    }
    const config = ajusteDe(rfc, inferTipoTercero(rfc), resolved);
    const group = ensureGroup(rfc, factura.nombre, config);
    const meta = {
      credit: false,
      uuid: source.uuid,
      origen: 'COMPLEMENTO_PAGO' as const,
      tipoComprobante: 'P',
      fecha: source.fechaPago,
      moneda: source.impuestosDr.moneda,
    };

    if (
      source.impuestosDr.traslados.length === 0 &&
      (source.impuestosDr.objetoImp === '01' || source.impuestosDr.objetoImp === '03')
    ) {
      pushLine(group, {
        bucket: 'noObjeto',
        baseCents: toCents(source.impuestosDr.impPagado * factor),
        ivaCents: 0,
        estimado: false,
        tasa: null,
        ...meta,
      });
      continue;
    }

    if (source.impuestosDr.traslados.length > 0) {
      const lineas: DiotLineaImpuesto[] = source.impuestosDr.traslados.map((traslado) => ({
        base: traslado.baseDR,
        impuesto: traslado.impuesto,
        tipoFactor: traslado.tipoFactor,
        tasa: traslado.tasa,
        importe: traslado.importeDR,
        objetoImp: source.impuestosDr?.objetoImp ?? null,
      }));
      const added = addLines(group, lineas, factor, { ...meta, estimado: false });
      if (!added) {
        excluidos.sin_desglose += 1;
        continue;
      }
      group.retencionCents += toCents(source.impuestosDr.retencionIva * factor);
      continue;
    }

    const lineasFactura = factura.desglose?.lineas ?? [];
    const baseFactura = lineasFactura.reduce((sum, linea) => sum + linea.base + linea.importe, 0);
    const total = factura.total > 0 ? factura.total : baseFactura;
    if (lineasFactura.length === 0 || total <= 0) {
      excluidos.sin_desglose += 1;
      continue;
    }
    const ratio = Math.min(1, source.impuestosDr.impPagado / total);
    const added = addLines(group, lineasFactura, factor * ratio, { ...meta, estimado: true });
    if (!added) {
      excluidos.sin_desglose += 1;
      continue;
    }
    group.retencionCents += toCents((factura.desglose?.retencionIva ?? 0) * factor * ratio);
  }

  for (const uuid of ppdUuids) {
    if (!pagados.has(uuid)) excluidos.ppd_sin_complemento += 1;
  }

  const filas: DiotBatchFila[] = [];
  for (const group of groups.values()) {
    let exceeded = false;
    let hasBase = false;
    for (const bucket of BUCKETS) {
      const sum = group.buckets[bucket];
      if (sum.devBase > sum.base || sum.devIva > sum.iva) {
        exceeded = true;
        sum.devBase = sum.base;
        sum.devIva = sum.iva;
      }
      if (sum.base > 0 || sum.iva > 0) hasBase = true;
    }
    if (!hasBase) {
      if (group.creditUuids.size > 0) excluidos.notas_sin_base += group.creditUuids.size;
      continue;
    }
    if (exceeded) group.avisos.add('NOTA_EXCEDE_BASE');

    const campos: Array<string | null> = Array.from({ length: 54 }, () => null);
    campos[0] = group.tipoTercero;
    campos[1] = group.operacion;
    campos[2] = group.rfc;
    campos[53] = group.manifiesto;

    const norte = splitIva(group.buckets.norte.iva - group.buckets.norte.devIva, group.porcentaje);
    const sur = splitIva(group.buckets.sur.iva - group.buckets.sur.devIva, group.porcentaje);
    const tasa16 = splitIva(
      group.buckets.tasa16.iva - group.buckets.tasa16.devIva,
      group.porcentaje
    );

    writePesos(campos, 8, group.buckets.norte.base);
    writePesos(campos, 9, group.buckets.norte.devBase);
    writePesos(campos, 10, group.buckets.sur.base);
    writePesos(campos, 11, group.buckets.sur.devBase);
    writePesos(campos, 12, group.buckets.tasa16.base);
    writePesos(campos, 13, group.buckets.tasa16.devBase);
    writePesos(campos, 18, norte.acred * 100);
    writePesos(campos, 20, sur.acred * 100);
    writePesos(campos, 22, tasa16.acred * 100);
    writePesos(campos, 29, norte.noAcred * 100);
    writePesos(campos, 33, sur.noAcred * 100);
    writePesos(campos, 37, tasa16.noAcred * 100);
    writePesos(campos, 48, Math.max(0, group.retencionCents));
    writePesos(campos, 50, group.buckets.exento.base - group.buckets.exento.devBase);
    writePesos(campos, 51, group.buckets.tasa0.base - group.buckets.tasa0.devBase);
    writePesos(campos, 52, group.buckets.noObjeto.base - group.buckets.noObjeto.devBase);

    const hasImporte = campos.slice(7, 53).some((campo) => campo !== null);
    if (!hasImporte) continue;

    filas.push({
      rfc: group.rfc,
      nombre: group.nombre,
      tipo_tercero: group.tipoTercero,
      tipo_operacion: group.operacion,
      num_documentos: group.uuids.size,
      campos,
      avisos: AVISO_ORDEN.filter((aviso) => group.avisos.has(aviso)),
      documentos: group.documentos,
    });
  }

  filas.sort((left, right) => left.rfc.localeCompare(right.rfc, 'es'));

  return {
    periodo,
    filas,
    excluidos: {
      sin_rfc: {
        num_documentos: excluidos.sin_rfc.num_documentos,
        total_sin_iva: (excluidos.sin_rfc.totalCents / 100).toFixed(2),
      },
      ppd_sin_complemento: { num_documentos: excluidos.ppd_sin_complemento },
      manuales: { num_documentos: excluidos.manuales },
      sin_desglose: { num_documentos: excluidos.sin_desglose },
      moneda_extranjera: { num_documentos: excluidos.moneda_extranjera },
      notas_sin_base: { num_documentos: excluidos.notas_sin_base },
    },
  };
}
