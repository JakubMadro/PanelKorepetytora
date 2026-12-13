import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';

/** Strefa czasowa najemcy. Na razie stała; w przyszłości z ustawień najemcy. */
export const DEFAULT_TIME_ZONE = 'Europe/Warsaw';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isIsoDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

export function isLocalTime(value: string): boolean {
  return TIME_RE.test(value);
}

/**
 * Zamienia lokalną datę i godzinę (np. "2026-03-31", "17:00" w Europe/Warsaw)
 * na chwilę w UTC. Uwzględnia zmianę czasu letniego/zimowego.
 */
export function localToUtc(date: string, time: string, timeZone = DEFAULT_TIME_ZONE): Date {
  if (!isIsoDate(date)) throw new RangeError(`Niepoprawna data: ${date}`);
  if (!isLocalTime(time)) throw new RangeError(`Niepoprawna godzina: ${time}`);
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  return new Date(new TZDate(y, mo - 1, d, h, mi, 0, timeZone).getTime());
}

/** Lokalna data (YYYY-MM-DD) i godzina (HH:mm) dla chwili w UTC. */
export function utcToLocal(
  instant: Date | string,
  timeZone = DEFAULT_TIME_ZONE,
): { date: string; time: string } {
  const z = new TZDate(new Date(instant).getTime(), timeZone);
  return { date: format(z, 'yyyy-MM-dd'), time: format(z, 'HH:mm') };
}

/** "2026-12-13" → "13.12.2026" */
export function formatDatePL(isoDate: string): string {
  if (!isIsoDate(isoDate)) throw new RangeError(`Niepoprawna data: ${isoDate}`);
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

/** Chwila w UTC → "13.12.2026 17:00" w strefie najemcy. */
export function formatDateTimePL(instant: Date | string, timeZone = DEFAULT_TIME_ZONE): string {
  const { date, time } = utcToLocal(instant, timeZone);
  return `${formatDatePL(date)} ${time}`;
}

/** Dzisiejsza data w strefie najemcy (YYYY-MM-DD). */
export function todayLocal(now: Date = new Date(), timeZone = DEFAULT_TIME_ZONE): string {
  return utcToLocal(now, timeZone).date;
}
