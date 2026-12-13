import { addDays, diffDays, isoWeekday, startOfIsoWeek } from './dates';

/**
 * Reguła zajęć cyklicznych: co tydzień albo co 2 tygodnie, w wybrane dni tygodnia,
 * od daty rozpoczęcia do daty końcowej albo przez określoną liczbę zajęć.
 * Odpowiada podzbiorowi RFC 5545: FREQ=WEEKLY;INTERVAL=1|2;BYDAY=…;UNTIL|COUNT.
 */
export interface WeeklyRule {
  interval: 1 | 2;
  /** Dni tygodnia ISO (1 = pn … 7 = nd). */
  weekdays: number[];
  startDate: string;
  /** Ostatni możliwy dzień (włącznie). */
  until?: string | null;
  /** Łączna liczba zajęć w serii, liczona od daty rozpoczęcia. */
  count?: number | null;
}

/** Bezpiecznik przed nieskończoną pętlą przy błędnych danych. */
const MAX_SCAN_DAYS = 366 * 5;

/**
 * Daty wystąpień reguły w przedziale [from, to] (włącznie), w kolejności rosnącej.
 * Wystąpienia liczone są zawsze od daty rozpoczęcia, więc `count` działa tak samo
 * niezależnie od wybranego przedziału.
 */
export function occurrencesBetween(rule: WeeklyRule, from: string, to: string): string[] {
  const days = new Set(rule.weekdays);
  const week0 = startOfIsoWeek(rule.startDate);
  const result: string[] = [];
  let produced = 0;
  for (let i = 0; i <= MAX_SCAN_DAYS; i++) {
    const date = addDays(rule.startDate, i);
    if (date > to) break;
    if (rule.until && date > rule.until) break;
    if (rule.count != null && produced >= rule.count) break;
    const week = Math.floor(diffDays(week0, date) / 7);
    if (!days.has(isoWeekday(date)) || week % rule.interval !== 0) continue;
    produced++;
    if (date >= from) result.push(date);
  }
  return result;
}

/** Ostatni dzień serii albo null, gdy seria nie ma końca. */
export function lastOccurrence(rule: WeeklyRule): string | null {
  if (rule.count != null) {
    const all = occurrencesBetween(rule, rule.startDate, addDays(rule.startDate, MAX_SCAN_DAYS));
    return all.at(-1) ?? null;
  }
  if (rule.until) return occurrencesBetween(rule, rule.startDate, rule.until).at(-1) ?? null;
  return null;
}

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** Zapis reguły w standardzie RFC 5545 (np. do eksportu kalendarza .ics). */
export function toRRule(rule: WeeklyRule): string {
  const parts = [
    'FREQ=WEEKLY',
    `INTERVAL=${rule.interval}`,
    `BYDAY=${[...rule.weekdays]
      .sort()
      .map((d) => BYDAY[d - 1])
      .join(',')}`,
    'WKST=MO',
  ];
  if (rule.count != null) parts.push(`COUNT=${rule.count}`);
  else if (rule.until) parts.push(`UNTIL=${rule.until.replaceAll('-', '')}`);
  return parts.join(';');
}

/** Czy przedziały [aStart, aEnd) i [bStart, bEnd) nachodzą na siebie. */
export function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}
