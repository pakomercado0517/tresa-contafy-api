/**
 * Tipos e interfaces para el parser XML CFDI
 */

export type TipoCFDI = "PUE" | "PPD" | "COMPLEMENTO_PAGO";

export interface CFDI {
  uuid: string; // UUID del timbre fiscal
  fecha: Date; // Fecha de emisión
  tipo: TipoCFDI;
  total: number; // Total con IVA
  subtotal: number; // Subtotal sin IVA
  iva: number; // IVA calculado (fallback: total - subtotal cuando no hay Impuestos)
  iva_amount?: number; // TotalImpuestosTrasladados (IVA trasladado)
  retencion_iva_amount?: number; // Suma Retenciones donde Impuesto=002
  retencion_isr_amount?: number; // Suma Retenciones donde Impuesto=001
  rfcEmisor: string; // RFC del emisor
  nombreEmisor: string; // Nombre/razón social emisor
  regimenFiscalEmisor: string; // Régimen fiscal del emisor (clave SAT)
  rfcReceptor: string; // RFC del receptor
  nombreReceptor: string; // Nombre/razón social receptor
  regimenFiscalReceptor: string; // Régimen fiscal del receptor (clave SAT)
  concepto: string; // Descripción/concepto principal
  mes: number; // Mes extraído (1-12)
  año: number; // Año extraído
  pagos?: Pago[]; // Pagos parciales (solo PPD)
  complementoPago?: ComplementoPago; // Datos de complemento (solo COMPLEMENTO_PAGO)
  version?: string; // Versión del CFDI (3.3 o 4.0)
  diotDesglose?: DiotDesglose;
}

export interface Pago {
  fechaPago: Date;
  formaPago: string;
  monedaPago: string;
  monto: number;
  numOperacion?: string;
}

export interface ComplementoPago {
  pagos: ComplementoPagoItem[];
}

export interface ComplementoPagoItem {
  fechaPago: Date;
  formaPago: string;
  monedaPago: string;
  tipoCambio: number;
  monto: number;
  numOperacion?: string | undefined;
  facturasRelacionadas: FacturaRelacionada[];
}

export interface FacturaRelacionada {
  uuid: string; // UUID de la factura PPD relacionada
  monedaDR: string;
  tipoCambioDR: number;
  metodoPagoDR: string;
  numParcialidad: number;
  impSaldoAnt: number;
  /** Subtotal para flujo de caja. Puede ser BaseDR y no el ImpPagado del SAT. */
  impPagado: number;
  impSaldoInsoluto: number;
  /** ImpPagado real y desglose de ImpuestosDR. No sustituye a impPagado. */
  impuestosDr: ImpuestosDrPayload;
}

/** Línea de IVA o de acto no objeto, lista para clasificar en la DIOT. */
export interface DiotLineaImpuesto {
  base: number;
  /** 002 = IVA. Null cuando el concepto no desglosa impuesto. */
  impuesto: string | null;
  tipoFactor: string | null;
  /** Tasa con 6 decimales, por ejemplo 0.160000. Null en exento o no objeto. */
  tasa: string | null;
  importe: number;
  objetoImp: string | null;
}

export interface DiotDesglose {
  tipoComprobante: string;
  metodoPago: "PUE" | "PPD" | null;
  moneda: string;
  tipoCambio: number | null;
  retencionIva: number;
  lineas: DiotLineaImpuesto[];
}

export interface DiotTrasladoDr {
  baseDR: number;
  impuesto: string;
  tipoFactor: string;
  tasa: string | null;
  importeDR: number;
}

/** Se persiste en cada documento relacionado. Null en la columna significa histórico sin nodo. */
export interface ImpuestosDrPayload {
  impPagado: number;
  moneda: string;
  tipoCambio: number | null;
  objetoImp: string | null;
  traslados: DiotTrasladoDr[];
  retencionIva: number;
}

