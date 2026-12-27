export interface MexicoCityDateRange {
  start: Date;
  end: Date;
}

export interface MexicoCityDateOnlyRange {
  startDate: string;
  endDate: string;
}

export interface DateOnlyParts {
  año: number;
  mes: number;
  dia: number;
}

export interface ZonedDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}
