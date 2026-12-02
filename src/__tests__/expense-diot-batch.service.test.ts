import { beforeEach, describe, expect, it, vi } from 'vitest';

const { profileFindOne, accruedFindAll, itemsFindAll, getJson, setJson } = vi.hoisted(() => ({
  profileFindOne: vi.fn(),
  accruedFindAll: vi.fn(),
  itemsFindAll: vi.fn(),
  getJson: vi.fn(),
  setJson: vi.fn(),
}));

vi.mock('../database/models/index.js', () => ({
  AccruedExpense: { findAll: accruedFindAll },
  Profile: { findOne: profileFindOne },
  PaymentComplementItem: { findAll: itemsFindAll },
  PaymentComplement: {},
  ProfilePaymentComplement: {},
}));

vi.mock('../services/cache.service.js', () => ({
  getJson,
  setJson,
  getExpensesListTtlSeconds: (): number => 300,
  profileIndexKey: (profileId: string): string => `contafy:idx:${profileId}`,
  expensesDiotBatchKey: (profileId: string, año: number, mes: number): string =>
    `contafy:expenses:diot:batch:${profileId}:${año}:${mes}`,
}));

import { getExpenseDiotBatchService } from '../services/expense-diot-batch.service.js';
import { AppError } from '../utils/AppError.js';

describe('getExpenseDiotBatchService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getJson.mockResolvedValue(null);
    setJson.mockResolvedValue(undefined);
    profileFindOne.mockResolvedValue({ id: 'profile-1' });
    itemsFindAll.mockResolvedValue([]);
  });

  it('responde 404 si el perfil no pertenece al usuario', async () => {
    profileFindOne.mockResolvedValue(null);
    await expect(
      getExpenseDiotBatchService('user-1', { profileId: 'profile-1', mes: 3, año: 2026 })
    ).rejects.toMatchObject({ status: 404 });
  });

  it('consulta el mes pedido y no arma fila con un gasto de otro periodo', async () => {
    accruedFindAll.mockResolvedValue([]);
    const febrero = await getExpenseDiotBatchService('user-1', {
      profileId: 'profile-1',
      mes: 2,
      año: 2026,
    });
    expect(febrero.filas).toHaveLength(0);
    expect(accruedFindAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ mes: 2, año: 2026 }),
      })
    );
  });

  it('mapea un PUE de marzo a los campos 12 y 22', async () => {
    accruedFindAll.mockResolvedValue([
      {
        uuid: 'uuid-marzo',
        rfc_emisor: 'TME031112BC0',
        nombre_emisor: 'Proveedor Nacional SA de CV',
        tipo: 'PUE',
        tipo_origen: 'XML',
        subtotal: '10000.00',
        total: '11600.00',
        fecha: new Date('2026-03-12T16:00:00.000Z'),
        diot_desglose: {
          tipoComprobante: 'I',
          metodoPago: 'PUE',
          moneda: 'MXN',
          tipoCambio: null,
          retencionIva: 0,
          lineas: [
            {
              base: 10000,
              impuesto: '002',
              tipoFactor: 'Tasa',
              tasa: '0.160000',
              importe: 1600,
              objetoImp: '02',
            },
          ],
        },
      },
    ]);

    const marzo = await getExpenseDiotBatchService('user-1', {
      profileId: 'profile-1',
      mes: 3,
      año: 2026,
    });
    expect(marzo.filas[0]?.campos[11]).toBe('10000');
    expect(marzo.filas[0]?.campos[21]).toBe('1600');
    expect(marzo.filas[0]?.campos[1]).toBe('85');
  });

  it('no guarda en caché cuando hay ajustes', async () => {
    accruedFindAll.mockResolvedValue([]);
    await getExpenseDiotBatchService(
      'user-1',
      { profileId: 'profile-1', mes: 3, año: 2026 },
      [
        {
          rfc: 'TME031112BC0',
          tipo_tercero: '04',
          tipo_operacion: '03',
          region: null,
          iva_no_acreditable_porcentaje: 0,
          manifiesto: '01',
        },
      ]
    );
    expect(getJson).not.toHaveBeenCalled();
    expect(setJson).not.toHaveBeenCalled();
  });
});

describe('AppError code', () => {
  it('conserva el código operativo', () => {
    const error = new AppError('operación inválida', 400, 'OPERACION_INVALIDA');
    expect(error.code).toBe('OPERACION_INVALIDA');
  });
});
