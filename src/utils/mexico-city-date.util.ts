import type {
  DateOnlyParts,
  MexicoCityDateOnlyRange,
  MexicoCityDateRange,
  ZonedDateTimeParts,
} from '../types/mexico-city-date.types.js';

export const MEXICO_CITY_TIME_ZONE = 'America/Mexico_City';

function readPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): number {
  const value = parts.find((part) => part.type === type)?.value;
  return Number(value);
}

function getZonedDateTimeParts(date: Date, timeZone: string): ZonedDateTimeParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  return {
    year: readPart(parts, 'year'),
    month: readPart(parts, 'month'),
    day: readPart(parts, 'day'),
    hour: readPart(parts, 'hour'),
    minute: readPart(parts, 'minute'),
    second: readPart(parts, 'second'),
  };
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const zoned = getZonedDateTimeParts(date, timeZone);
  const asUtc = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    zoned.second
  );
  return asUtc - date.getTime();
}

/**
 * Interpreta una fecha/hora civil de America/Mexico_City como instante UTC.
 */
export function mexicoCityLocalToUtc(
  año: number,
  mes: number,
  dia: number,
  hora = 0,
  minuto = 0,
  segundo = 0
): Date {
  const utcGuess = new Date(Date.UTC(año, mes - 1, dia, hora, minuto, segundo));
  const offsetMs = getTimeZoneOffsetMs(utcGuess, MEXICO_CITY_TIME_ZONE);
  const adjusted = new Date(utcGuess.getTime() - offsetMs);
  const adjustedOffsetMs = getTimeZoneOffsetMs(adjusted, MEXICO_CITY_TIME_ZONE);

  if (adjustedOffsetMs !== offsetMs) {
    return new Date(utcGuess.getTime() - adjustedOffsetMs);
  }

  return adjusted;
}

function getLastDayOfMonth(año: number, mes: number): number {
  return new Date(Date.UTC(año, mes, 0)).getUTCDate();
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Rango [inicio, fin) del mes fiscal en America/Mexico_City.
 */
export function getMexicoCityMonthRange(mes: number, año: number): MexicoCityDateRange {
  const start = mexicoCityLocalToUtc(año, mes, 1);
  const nextMes = mes === 12 ? 1 : mes + 1;
  const nextAño = mes === 12 ? año + 1 : año;
  const end = mexicoCityLocalToUtc(nextAño, nextMes, 1);
  return { start, end };
}

/**
 * Rango [inicio, fin) del año fiscal en America/Mexico_City.
 */
export function getMexicoCityYearRange(año: number): MexicoCityDateRange {
  return {
    start: mexicoCityLocalToUtc(año, 1, 1),
    end: mexicoCityLocalToUtc(año + 1, 1, 1),
  };
}

/**
 * Rango [inicio, fin) desde el 1 de enero hasta el primer día del mes siguiente.
 */
export function getMexicoCityYearToDateRange(mes: number, año: number): MexicoCityDateRange {
  const monthRange = getMexicoCityMonthRange(mes, año);
  return {
    start: mexicoCityLocalToUtc(año, 1, 1),
    end: monthRange.end,
  };
}

export function getMexicoCityMonthDateOnlyRange(
  mes: number,
  año: number
): MexicoCityDateOnlyRange {
  const lastDay = getLastDayOfMonth(año, mes);
  return {
    startDate: `${año}-${pad2(mes)}-01`,
    endDate: `${año}-${pad2(mes)}-${pad2(lastDay)}`,
  };
}

export function dateOnlyToMexicoCityStart(value: Date | string): Date {
  const parts = parseDateOnlyParts(value);
  return mexicoCityLocalToUtc(parts.año, parts.mes, parts.dia);
}

export function parseDateOnlyParts(value: Date | string): DateOnlyParts {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (!match) {
      throw new Error(`Fecha DATEONLY inválida: ${value}`);
    }
    return {
      año: Number(match[1]),
      mes: Number(match[2]),
      dia: Number(match[3]),
    };
  }

  return {
    año: value.getUTCFullYear(),
    mes: value.getUTCMonth() + 1,
    dia: value.getUTCDate(),
  };
}

/**
 * Convierte un período DATEONLY (inicio/fin inclusive) a rango [inicio, fin) en hora de México.
 */
export function getMexicoCityRangeFromDateOnlyPeriod(
  startDate: Date | string,
  endDate: Date | string
): MexicoCityDateRange {
  const startParts = parseDateOnlyParts(startDate);
  const endParts = parseDateOnlyParts(endDate);
  const start = mexicoCityLocalToUtc(startParts.año, startParts.mes, startParts.dia);
  const endExclusiveDay = new Date(Date.UTC(endParts.año, endParts.mes - 1, endParts.dia + 1));

  return {
    start,
    end: mexicoCityLocalToUtc(
      endExclusiveDay.getUTCFullYear(),
      endExclusiveDay.getUTCMonth() + 1,
      endExclusiveDay.getUTCDate()
    ),
  };
}
