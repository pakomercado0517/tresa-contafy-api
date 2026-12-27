import { describe, expect, it } from 'vitest';
import {
  getMexicoCityMonthRange,
  getMexicoCityRangeFromDateOnlyPeriod,
  getMexicoCityYearRange,
  getMexicoCityYearToDateRange,
  mexicoCityLocalToUtc,
  parseDateOnlyParts,
} from '../utils/mexico-city-date.util';

describe('mexico-city-date', () => {
  it('convierte el inicio de noviembre a las 06:00 UTC', () => {
    expect(mexicoCityLocalToUtc(2026, 11, 1).toISOString()).toBe('2026-11-01T06:00:00.000Z');
  });

  it('incluye un CFDI del 30 de noviembre a las 23:23 hora México dentro de noviembre', () => {
    const range = getMexicoCityMonthRange(11, 2026);
    const gastoNoche = new Date('2026-12-01T05:23:54.000Z');

    expect(range.start.toISOString()).toBe('2026-11-01T06:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(gastoNoche >= range.start && gastoNoche < range.end).toBe(true);
  });

  it('deja fuera de noviembre un CFDI del 1 de diciembre hora México', () => {
    const range = getMexicoCityMonthRange(11, 2026);
    const gastoDiciembre = new Date('2026-12-01T06:00:00.000Z');

    expect(gastoDiciembre < range.end).toBe(false);
  });

  it('no incluye en diciembre un CFDI del 30 de noviembre a las 23:23 hora México', () => {
    const range = getMexicoCityMonthRange(12, 2026);
    const gastoNoche = new Date('2026-12-01T05:23:54.000Z');

    expect(range.start.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(gastoNoche >= range.start && gastoNoche < range.end).toBe(false);
  });

  it('arma el año fiscal de México', () => {
    const range = getMexicoCityYearRange(2026);

    expect(range.start.toISOString()).toBe('2026-01-01T06:00:00.000Z');
    expect(range.end.toISOString()).toBe('2027-01-01T06:00:00.000Z');
  });

  it('arma el acumulado del año hasta el mes indicado', () => {
    const range = getMexicoCityYearToDateRange(11, 2026);

    expect(range.start.toISOString()).toBe('2026-01-01T06:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-12-01T06:00:00.000Z');
  });

  it('interpreta un período DATEONLY inclusive en hora de México', () => {
    const range = getMexicoCityRangeFromDateOnlyPeriod('2026-11-01', '2026-11-30');

    expect(range.start.toISOString()).toBe('2026-11-01T06:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-12-01T06:00:00.000Z');
  });

  it('lee las partes de un DATEONLY sin mover el día', () => {
    expect(parseDateOnlyParts('2026-11-30')).toEqual({ año: 2026, mes: 11, dia: 30 });
    expect(parseDateOnlyParts(new Date('2026-11-30T00:00:00.000Z'))).toEqual({
      año: 2026,
      mes: 11,
      dia: 30,
    });
  });
});
