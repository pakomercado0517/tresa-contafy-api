import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Op } from 'sequelize';
import { AppError } from '../utils/AppError.js';
import type { DiotReport } from '../types/expense-diot.types.js';

const { profileFindOne, accruedFindAll, getJson, setJson } = vi.hoisted(() => ({
  profileFindOne: vi.fn(),
  accruedFindAll: vi.fn(),
  getJson: vi.fn(),
  setJson: vi.fn(),
}));

vi.mock('../database/models/index.js', () => ({
  AccruedExpense: { findAll: accruedFindAll },
  Profile: { findOne: profileFindOne },
}));

vi.mock('../services/cache.service.js', () => ({
  getJson,
  setJson,
  getExpensesListTtlSeconds: (): number => 300,
  profileIndexKey: (profileId: string): string => `contafy:idx:${profileId}`,
  expensesDiotKey: (profileId: string, año: number, mes: number): string =>
    `contafy:expenses:diot:${profileId}:${año}:${mes}`,
}));

import { getExpenseDiotService } from '../services/expense-diot.service.js';

const params = { profileId: 'profile-1', mes: 11, año: 2026 };

describe('expense-diot.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getJson.mockResolvedValue(null);
    setJson.mockResolvedValue(undefined);
    profileFindOne.mockResolvedValue({ id: 'profile-1' });
  });

  it('agrupa por RFC, separa los gastos sin RFC y suma solo el subtotal reportable', async () => {
    accruedFindAll.mockResolvedValue([
      {
        rfc_emisor: 'AAA010101AA1',
        nombre_emisor: 'Alfa SA',
        num_facturas: '2',
        total_sin_iva: '150.00',
      },
      {
        rfc_emisor: 'BBB010101BB1',
        nombre_emisor: 'Beta SA',
        num_facturas: '1',
        total_sin_iva: '200.00',
      },
      {
        rfc_emisor: null,
        nombre_emisor: null,
        num_facturas: '1',
        total_sin_iva: '80.00',
      },
    ]);

    const result = await getExpenseDiotService('user-1', params);

    expect(result).toEqual({
      data: [
        {
          rfc_emisor: 'BBB010101BB1',
          nombre_emisor: 'Beta SA',
          num_facturas: 1,
          total_sin_iva: 200,
        },
        {
          rfc_emisor: 'AAA010101AA1',
          nombre_emisor: 'Alfa SA',
          num_facturas: 2,
          total_sin_iva: 150,
        },
      ],
      sin_rfc: { num_facturas: 1, total_sin_iva: 80 },
      periodo: { mes: 11, año: 2026 },
      total_sin_iva: 350,
    });

    const firstCall: unknown = accruedFindAll.mock.calls[0]?.[0];
    if (typeof firstCall !== 'object' || firstCall === null || !('where' in firstCall)) {
      throw new Error('findAll no recibió el filtro esperado');
    }
    const where = firstCall.where;
    if (typeof where !== 'object' || where === null) {
      throw new Error('findAll no recibió el filtro esperado');
    }

    expect(where).toMatchObject({
      profile_id: 'profile-1',
      mes: 11,
      año: 2026,
    });
    const whereRecord: Record<string | symbol, unknown> = { ...where };
    expect(whereRecord[Op.or]).toEqual([
      { tipo: null },
      { tipo: { [Op.ne]: 'COMPLEMENTO_PAGO' } },
    ]);

    expect(setJson).toHaveBeenCalledWith(
      'contafy:expenses:diot:profile-1:2026:11',
      result,
      { ttlSeconds: 300, indexKey: 'contafy:idx:profile-1' },
      { profileId: 'profile-1', domain: 'expenses' }
    );
  });

  it('devuelve la caché del perfil sin consultar la base', async () => {
    const cached: DiotReport = {
      data: [],
      sin_rfc: { num_facturas: 0, total_sin_iva: 0 },
      periodo: { mes: 11, año: 2026 },
      total_sin_iva: 0,
    };
    getJson.mockResolvedValue(cached);

    const result = await getExpenseDiotService('user-1', params);

    expect(result).toEqual(cached);
    expect(accruedFindAll).not.toHaveBeenCalled();
  });

  it('rechaza un perfil que no pertenece al usuario', async () => {
    profileFindOne.mockResolvedValue(null);

    await expect(getExpenseDiotService('user-1', params)).rejects.toBeInstanceOf(AppError);
    expect(accruedFindAll).not.toHaveBeenCalled();
  });
});
