import Period from '../database/models/Period.model.js';
import { getMexicoCityMonthDateOnlyRange } from '../utils/mexico-city-date.util.js';

const getPeriodDates = (mes: number, año: number) => {
  return getMexicoCityMonthDateOnlyRange(mes, año);
};

export const findPeriodForMont = async (
  profileId: string,
  mes: number,
  año: number
): Promise<Period | null> => {
  const { startDate, endDate } = getPeriodDates(mes, año);
  return Period.findOne({
    where: {
      profile_id: profileId,
      start_date: startDate,
      end_date: endDate,
    },
    attributes: ['id'],
  });
};

export const ensurePeriodExist = async (profileId: string, mes: number, año: number) => {
  const { startDate, endDate } = getPeriodDates(mes, año);

  const [period] = await Period.findOrCreate({
    where: {
      profile_id: profileId,
      start_date: startDate,
      end_date: endDate,
    },
    defaults: {
      profile_id: profileId,
      start_date: startDate,
      end_date: endDate,
    },
  });
  return period;
};
