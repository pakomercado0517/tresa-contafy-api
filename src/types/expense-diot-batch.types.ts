import type { DiotDesglose, ImpuestosDrPayload } from './cfdi.types.js';

export type DiotTipoTercero = '04' | '05' | '15';
export type DiotRegionAjuste = 'norte' | 'sur' | 'nacional';
export type DiotOrigenDocumento = 'PUE' | 'COMPLEMENTO_PAGO' | 'EGRESO';

export type DiotAviso =
  | 'PPD_SIN_COMPLEMENTO'
  | 'PRORRATEO_ESTIMADO'
  | 'SIN_DESGLOSE_IMPUESTOS'
  | 'MONEDA_EXTRANJERA'
  | 'NOTA_EXCEDE_BASE'
  | 'TASA_8_SIN_DOMICILIO'
  | 'EXTRANJERO_SIN_PAIS'
  | 'OPERACION_INVALIDA';

export interface DiotAjuste {
  rfc: string;
  tipo_tercero: DiotTipoTercero;
  tipo_operacion: string;
  region: DiotRegionAjuste | null;
  iva_no_acreditable_porcentaje: number;
  manifiesto: '01' | '02';
}

export interface DiotBatchExpenseSource {
  kind: 'expense';
  uuid: string;
  rfc: string | null;
  nombre: string | null;
  tipo: 'PUE' | 'PPD' | 'COMPLEMENTO_PAGO' | null;
  tipoOrigen: 'XML' | 'MANUAL';
  subtotal: number;
  total: number;
  fecha: Date;
  desglose: DiotDesglose | null;
}

export interface DiotBatchComplementSource {
  kind: 'complement';
  uuid: string;
  fechaPago: Date;
  impuestosDr: ImpuestosDrPayload | null;
  factura: {
    rfc: string | null;
    nombre: string | null;
    tipo: 'PUE' | 'PPD' | 'COMPLEMENTO_PAGO' | null;
    total: number;
    desglose: DiotDesglose | null;
  } | null;
}

export type DiotBatchSource = DiotBatchExpenseSource | DiotBatchComplementSource;

export interface DiotBatchDocumento {
  uuid: string;
  origen: DiotOrigenDocumento;
  tipo_comprobante: string;
  fecha_pago: string;
  moneda: string;
  base: string;
  iva: string;
  tasa: string | null;
  estimado: boolean;
}

export interface DiotBatchFila {
  rfc: string;
  nombre: string | null;
  tipo_tercero: DiotTipoTercero;
  tipo_operacion: string;
  num_documentos: number;
  campos: Array<string | null>;
  avisos: DiotAviso[];
  documentos: DiotBatchDocumento[];
}

export interface DiotExcluidoConteo {
  num_documentos: number;
}

export interface DiotExcluidoSinRfc extends DiotExcluidoConteo {
  total_sin_iva: string;
}

export interface DiotBatchReport {
  periodo: { mes: number; año: number };
  filas: DiotBatchFila[];
  excluidos: {
    sin_rfc: DiotExcluidoSinRfc;
    ppd_sin_complemento: DiotExcluidoConteo;
    manuales: DiotExcluidoConteo;
    sin_desglose: DiotExcluidoConteo;
    moneda_extranjera: DiotExcluidoConteo;
    notas_sin_base: DiotExcluidoConteo;
  };
}

export interface DiotBatchPeriodo {
  mes: number;
  año: number;
}
