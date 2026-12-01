export interface DiotQueryParams {
  profileId: string;
  mes: number;
  año: number;
}

export interface DiotSupplierRow {
  rfc_emisor: string;
  nombre_emisor: string | null;
  num_facturas: number;
  total_sin_iva: number;
}

export interface DiotSinRfc {
  num_facturas: number;
  total_sin_iva: number;
}

export interface DiotReport {
  data: DiotSupplierRow[];
  sin_rfc: DiotSinRfc;
  periodo: {
    mes: number;
    año: number;
  };
  total_sin_iva: number;
}

/** Fila cruda del GROUP BY antes de separar emisores sin RFC. */
export interface DiotAggregateRow {
  rfc_emisor: string | null;
  nombre_emisor: string | null;
  num_facturas: string | number;
  total_sin_iva: string | number | null;
}
