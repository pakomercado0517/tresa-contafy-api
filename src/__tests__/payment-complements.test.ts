import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PaymentComplementItem } from '../database/models/index.js';
import { mapPagoToItem } from '../services/payment-complement.service.js';
import { calcularEstadoPPD } from '../services/payment-status.service.js';

import type { ComplementoPagoItem, FacturaRelacionada } from '../types/cfdi.types.js';

describe('Payment complements multi-factura', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('mapea monto_pago usando impPagado por factura en pagos con multiples doctos', () => {
    const pago: ComplementoPagoItem = {
      fechaPago: new Date('2025-12-30T17:00:45Z'),
      formaPago: '03',
      monedaPago: 'MXN',
      tipoCambio: 1,
      monto: 1000,
      facturasRelacionadas: [],
    };
    const facturaRelacionada: FacturaRelacionada = {
      uuid: 'AAAA1111-2222-3333-4444-555555555555',
      monedaDR: 'MXN',
      tipoCambioDR: 1,
      metodoPagoDR: 'PPD',
      numParcialidad: 1,
      impSaldoAnt: 600,
      impPagado: 600,
      impSaldoInsoluto: 0,
      impuestosDr: {
        impPagado: 600,
        moneda: 'MXN',
        tipoCambio: null,
        objetoImp: '02',
        traslados: [],
        retencionIva: 0,
      },
    };

    const item = mapPagoToItem(pago, facturaRelacionada, 'profile-id', 'complement-id');

    expect(item.monto_pago).toBe(600);
    expect(item.imp_pagado).toBe(600);
  });

  it('calcula totalPagado usando imp_pagado en estado PPD para evitar duplicacion', async () => {
    vi.spyOn(PaymentComplementItem, 'findAll').mockResolvedValue([
      {
        imp_pagado: 600,
        monto_pago: 1000,
        imp_saldo_insoluto: 0,
        fecha_pago: new Date('2025-12-30T17:00:45Z'),
      },
      {
        imp_pagado: 400,
        monto_pago: 1000,
        imp_saldo_insoluto: 0,
        fecha_pago: new Date('2025-12-30T17:00:45Z'),
      },
    ] as never);

    const estado = await calcularEstadoPPD('factura-uuid', [], 1000, 'profile-id');

    expect(estado.totalPagado).toBeCloseTo(1000, 2);
    expect(estado.saldoPendiente).toBeCloseTo(0, 2);
    expect(PaymentComplementItem.findAll).toHaveBeenCalled();
  });
});
