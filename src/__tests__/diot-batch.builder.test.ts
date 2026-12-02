import { describe, expect, it } from 'vitest';
import { buildDiotBatch } from '../services/diot-batch.builder.js';
import type { DiotDesglose } from '../types/cfdi.types.js';
import type {
  DiotAjuste,
  DiotBatchComplementSource,
  DiotBatchExpenseSource,
  DiotBatchFila,
} from '../types/expense-diot-batch.types.js';
import { AppError } from '../utils/AppError.js';

const PERIODO = { mes: 3, año: 2026 };

function desglose(
  lineas: DiotDesglose['lineas'],
  extra: Partial<DiotDesglose> = {}
): DiotDesglose {
  return {
    tipoComprobante: 'I',
    metodoPago: 'PUE',
    moneda: 'MXN',
    tipoCambio: null,
    retencionIva: 0,
    lineas,
    ...extra,
  };
}

function tasa16(base: number, iva: number): DiotDesglose['lineas'][number] {
  return {
    base,
    impuesto: '002',
    tipoFactor: 'Tasa',
    tasa: '0.160000',
    importe: iva,
    objetoImp: '02',
  };
}

function pue(uuid: string, partial: Partial<DiotBatchExpenseSource> = {}): DiotBatchExpenseSource {
  return {
    kind: 'expense',
    uuid,
    rfc: 'TME031112BC0',
    nombre: 'Proveedor Nacional SA de CV',
    tipo: 'PUE',
    tipoOrigen: 'XML',
    subtotal: 10000,
    total: 11600,
    fecha: new Date('2026-03-12T16:00:00.000Z'),
    desglose: desglose([tasa16(10000, 1600)]),
    ...partial,
  };
}

function campo(fila: DiotBatchFila, numero: number): string | null {
  return fila.campos[numero - 1] ?? null;
}

function ajuste(partial: Partial<DiotAjuste> & Pick<DiotAjuste, 'tipo_operacion'>): DiotAjuste {
  return {
    rfc: 'TME031112BC0',
    tipo_tercero: '04',
    region: null,
    iva_no_acreditable_porcentaje: 0,
    manifiesto: '01',
    ...partial,
  };
}

describe('buildDiotBatch', () => {
  it('coloca un PUE al 16% en los campos 12 y 22', () => {
    const report = buildDiotBatch(PERIODO, [pue('uuid-marzo')]);
    const fila = report.filas[0];
    expect(fila).toBeDefined();
    expect(fila?.campos).toHaveLength(54);
    expect(campo(fila as DiotBatchFila, 1)).toBe('04');
    expect(campo(fila as DiotBatchFila, 2)).toBe('85');
    expect(campo(fila as DiotBatchFila, 3)).toBe('TME031112BC0');
    expect(campo(fila as DiotBatchFila, 12)).toBe('10000');
    expect(campo(fila as DiotBatchFila, 22)).toBe('1600');
    expect(campo(fila as DiotBatchFila, 54)).toBe('01');
    expect(fila?.campos.filter((value) => value === '0')).toHaveLength(0);
  });

  it('no suma el PPD por su mes de emisión y solo toma el complemento pagado', () => {
    const ppd: DiotBatchExpenseSource = pue('uuid-ppd', {
      tipo: 'PPD',
      desglose: desglose([tasa16(10000, 1600)], { metodoPago: 'PPD' }),
    });
    const sinPago = buildDiotBatch(PERIODO, [ppd]);
    expect(sinPago.filas).toHaveLength(0);
    expect(sinPago.excluidos.ppd_sin_complemento.num_documentos).toBe(1);

    const complemento: DiotBatchComplementSource = {
      kind: 'complement',
      uuid: 'uuid-ppd',
      fechaPago: new Date('2026-04-02T18:00:00.000Z'),
      impuestosDr: {
        impPagado: 11600,
        moneda: 'MXN',
        tipoCambio: null,
        objetoImp: '02',
        retencionIva: 0,
        traslados: [
          {
            baseDR: 10000,
            impuesto: '002',
            tipoFactor: 'Tasa',
            tasa: '0.160000',
            importeDR: 1600,
          },
        ],
      },
      factura: {
        rfc: 'TME031112BC0',
        nombre: 'Proveedor Nacional SA de CV',
        tipo: 'PPD',
        total: 11600,
        desglose: desglose([tasa16(10000, 1600)], { metodoPago: 'PPD' }),
      },
    };
    const pagado = buildDiotBatch(PERIODO, [ppd, complemento]);
    expect(pagado.excluidos.ppd_sin_complemento.num_documentos).toBe(0);
    expect(pagado.filas).toHaveLength(1);
    expect(campo(pagado.filas[0] as DiotBatchFila, 12)).toBe('10000');
    expect(campo(pagado.filas[0] as DiotBatchFila, 22)).toBe('1600');
    expect(pagado.filas[0]?.documentos[0]?.origen).toBe('COMPLEMENTO_PAGO');
  });

  it('topa la nota de crédito y aparta la nota que no tiene base en el mes', () => {
    const base = pue('uuid-base');
    const nota = pue('uuid-nota', {
      subtotal: 1000,
      total: 1160,
      desglose: desglose([tasa16(1000, 160)], { tipoComprobante: 'E' }),
    });
    const dentro = buildDiotBatch(PERIODO, [base, nota]);
    expect(campo(dentro.filas[0] as DiotBatchFila, 12)).toBe('10000');
    expect(campo(dentro.filas[0] as DiotBatchFila, 13)).toBe('1000');
    expect(campo(dentro.filas[0] as DiotBatchFila, 22)).toBe('1440');

    const exceso = pue('uuid-exceso', {
      subtotal: 11000,
      total: 12760,
      desglose: desglose([tasa16(11000, 1760)], { tipoComprobante: 'E' }),
    });
    const topada = buildDiotBatch(PERIODO, [base, exceso]);
    expect(campo(topada.filas[0] as DiotBatchFila, 13)).toBe('10000');
    expect(campo(topada.filas[0] as DiotBatchFila, 22)).toBeNull();
    expect(topada.filas[0]?.avisos).toContain('NOTA_EXCEDE_BASE');

    const sola = buildDiotBatch(PERIODO, [exceso]);
    expect(sola.filas).toHaveLength(0);
    expect(sola.excluidos.notas_sin_base.num_documentos).toBe(1);
  });

  it('manda manuales y gastos sin RFC a excluidos', () => {
    const report = buildDiotBatch(PERIODO, [
      pue('manual', { tipoOrigen: 'MANUAL', desglose: null }),
      pue('sin-rfc', { rfc: '  ', subtotal: 500.5, desglose: null }),
    ]);
    expect(report.filas).toHaveLength(0);
    expect(report.excluidos.manuales.num_documentos).toBe(1);
    expect(report.excluidos.sin_rfc).toEqual({
      num_documentos: 1,
      total_sin_iva: '500.50',
    });
  });

  it('prorratea un complemento nuevo sin ImpuestosDR y no prorratea el histórico', () => {
    const factura = {
      rfc: 'TME031112BC0',
      nombre: 'Proveedor Nacional SA de CV',
      tipo: 'PPD' as const,
      total: 1160,
      desglose: desglose([tasa16(1000, 160)], { metodoPago: 'PPD' }),
    };
    const estimado: DiotBatchComplementSource = {
      kind: 'complement',
      uuid: 'uuid-est',
      fechaPago: new Date('2026-03-20T18:00:00.000Z'),
      impuestosDr: {
        impPagado: 580,
        moneda: 'MXN',
        tipoCambio: null,
        objetoImp: '02',
        traslados: [],
        retencionIva: 0,
      },
      factura,
    };
    const nuevo = buildDiotBatch(PERIODO, [estimado]);
    expect(nuevo.filas[0]?.documentos[0]?.estimado).toBe(true);
    expect(nuevo.filas[0]?.avisos).toContain('PRORRATEO_ESTIMADO');
    expect(campo(nuevo.filas[0] as DiotBatchFila, 12)).toBe('500');
    expect(campo(nuevo.filas[0] as DiotBatchFila, 22)).toBe('80');

    const viejo: DiotBatchComplementSource = { ...estimado, impuestosDr: null, uuid: 'uuid-viejo' };
    const historico = buildDiotBatch(PERIODO, [viejo]);
    expect(historico.filas).toHaveLength(0);
    expect(historico.excluidos.sin_desglose.num_documentos).toBe(1);
  });

  it('aplica operación, porcentaje no acreditable y región sin mover la tasa 16', () => {
    const mixto = pue('uuid-mixto', {
      desglose: desglose([
        tasa16(10000, 1600),
        {
          base: 800,
          impuesto: '002',
          tipoFactor: 'Tasa',
          tasa: '0.080000',
          importe: 64,
          objetoImp: '02',
        },
      ]),
    });
    const operacion = buildDiotBatch(PERIODO, [mixto], [ajuste({ tipo_operacion: '03' })]);
    expect(campo(operacion.filas[0] as DiotBatchFila, 2)).toBe('03');
    expect(campo(operacion.filas[0] as DiotBatchFila, 12)).toBe('10000');
    expect(campo(operacion.filas[0] as DiotBatchFila, 22)).toBe('1600');

    const noAcreditable = buildDiotBatch(PERIODO, [pue('uuid-na')], [
      ajuste({ tipo_operacion: '85', iva_no_acreditable_porcentaje: 100 }),
    ]);
    expect(campo(noAcreditable.filas[0] as DiotBatchFila, 22)).toBeNull();
    expect(campo(noAcreditable.filas[0] as DiotBatchFila, 37)).toBe('1600');

    const sur = buildDiotBatch(PERIODO, [mixto], [
      ajuste({ tipo_operacion: '85', region: 'sur' }),
    ]);
    const fila = sur.filas[0] as DiotBatchFila;
    expect(campo(fila, 8)).toBeNull();
    expect(campo(fila, 10)).toBe('800');
    expect(campo(fila, 20)).toBe('64');
    expect(campo(fila, 12)).toBe('10000');
    expect(campo(fila, 22)).toBe('1600');
    expect(fila.avisos).toContain('TASA_8_SIN_DOMICILIO');
  });

  it('rechaza la operación 85 en un proveedor extranjero', () => {
    const extranjero = pue('uuid-ext', { rfc: 'XEXX010101000' });
    expect(() =>
      buildDiotBatch(PERIODO, [extranjero], [
        ajuste({ rfc: 'XEXX010101000', tipo_tercero: '05', tipo_operacion: '85' }),
      ])
    ).toThrow(AppError);
    try {
      buildDiotBatch(PERIODO, [extranjero], [
        ajuste({ rfc: 'XEXX010101000', tipo_tercero: '05', tipo_operacion: '85' }),
      ]);
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('OPERACION_INVALIDA');
      expect((error as AppError).status).toBe(400);
    }
  });
});
