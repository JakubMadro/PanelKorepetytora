/**
 * Raporty roczne (docs/ETAP2, 5.5). Agregacje liczone na żywo z „faktów” (należności, wpływy,
 * zajęcia), bez utrzymywanych sum, które mogłyby się rozjechać (docs/ETAP1, 6.5).
 */

export type Measure = 'accrued' | 'received';

export interface ReportFacts {
  year: number;
  accrued: {
    year: number;
    month: number;
    studentId: string;
    subjectId: string | null;
    amountGr: number;
  }[];
  cash: { year: number; month: number; studentId: string; amountGr: number }[];
  lessons: {
    year: number;
    month: number;
    studentId: string;
    subjectId: string;
    status: 'completed' | 'cancelled' | 'no_show';
    billable: boolean;
    minutes: number;
  }[];
}

export interface ReportView {
  year: number;
  measure: Measure;
  /** null = cały rok; 1–12 = wybrany miesiąc (filtruje karty i podziały). */
  month: number | null;
  totals: {
    amountGr: number;
    prevAmountGr: number;
    /** Godziny przeprowadzonych zajęć (w minutach). */
    completedMinutes: number;
    completedCount: number;
    /** Naliczone za przeprowadzone zajęcia ÷ godziny (grosze/h); null bez godzin. */
    avgHourlyGr: number | null;
    cancelledCount: number;
    cancelledBillableCount: number;
  };
  /** Miara w kolejnych miesiącach: rok raportu i rok poprzedni. */
  months: { month: number; amountGr: number; prevAmountGr: number; minutes: number }[];
  /** Zawsze z przychodu naliczonego: płatności nie są przypisane do przedmiotów. */
  bySubject: { subjectId: string | null; amountGr: number; minutes: number; share: number }[];
  byStudent: { studentId: string; amountGr: number; minutes: number }[];
}

const sumBy = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

export function buildReport(
  facts: ReportFacts,
  measure: Measure,
  month: number | null,
): ReportView {
  const { year } = facts;
  const inYear = <T extends { year: number }>(xs: T[], y: number) => xs.filter((x) => x.year === y);
  const inMonth = <T extends { month: number }>(xs: T[]) =>
    month === null ? xs : xs.filter((x) => x.month === month);
  const money = measure === 'accrued' ? facts.accrued : facts.cash;

  const cur = inYear(money, year);
  const prev = inYear(money, year - 1);
  const lessons = inYear(facts.lessons, year);
  const accrued = inMonth(inYear(facts.accrued, year));
  const selLessons = inMonth(lessons);
  const completed = selLessons.filter((l) => l.status === 'completed');
  const completedMinutes = sumBy(completed, (l) => l.minutes);
  const cancelled = selLessons.filter((l) => l.status !== 'completed');

  // średnia stawka: naliczone za przeprowadzone zajęcia (z przedmiotem) ÷ godziny
  const lessonAccrued = sumBy(
    accrued.filter((a) => a.subjectId !== null),
    (a) => a.amountGr,
  );
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    amountGr: sumBy(
      cur.filter((x) => x.month === i + 1),
      (x) => x.amountGr,
    ),
    prevAmountGr: sumBy(
      prev.filter((x) => x.month === i + 1),
      (x) => x.amountGr,
    ),
    minutes: sumBy(
      lessons.filter((l) => l.month === i + 1 && l.status === 'completed'),
      (l) => l.minutes,
    ),
  }));

  const subjects = new Map<string | null, { amountGr: number; minutes: number }>();
  for (const a of accrued) {
    const s = subjects.get(a.subjectId) ?? { amountGr: 0, minutes: 0 };
    s.amountGr += a.amountGr;
    subjects.set(a.subjectId, s);
  }
  for (const l of completed) {
    const s = subjects.get(l.subjectId) ?? { amountGr: 0, minutes: 0 };
    s.minutes += l.minutes;
    subjects.set(l.subjectId, s);
  }
  const accruedTotal = sumBy(accrued, (a) => a.amountGr);

  const students = new Map<string, { amountGr: number; minutes: number }>();
  for (const x of inMonth(cur)) {
    const s = students.get(x.studentId) ?? { amountGr: 0, minutes: 0 };
    s.amountGr += x.amountGr;
    students.set(x.studentId, s);
  }
  for (const l of completed) {
    const s = students.get(l.studentId) ?? { amountGr: 0, minutes: 0 };
    s.minutes += l.minutes;
    students.set(l.studentId, s);
  }

  return {
    year,
    measure,
    month,
    totals: {
      amountGr: sumBy(inMonth(cur), (x) => x.amountGr),
      prevAmountGr: sumBy(inMonth(prev), (x) => x.amountGr),
      completedMinutes,
      completedCount: completed.length,
      avgHourlyGr:
        completedMinutes > 0 ? Math.round((lessonAccrued * 60) / completedMinutes) : null,
      cancelledCount: cancelled.length,
      cancelledBillableCount: cancelled.filter((l) => l.billable).length,
    },
    months,
    bySubject: [...subjects]
      .map(([subjectId, v]) => ({
        subjectId,
        ...v,
        share: accruedTotal > 0 ? v.amountGr / accruedTotal : 0,
      }))
      .sort((a, b) => b.amountGr - a.amountGr || b.minutes - a.minutes),
    byStudent: [...students]
      .map(([studentId, v]) => ({ studentId, ...v }))
      .filter((s) => s.amountGr !== 0 || s.minutes > 0)
      .sort((a, b) => b.amountGr - a.amountGr || b.minutes - a.minutes),
  };
}

/**
 * CSV dla polskiego Excela: średnik, BOM UTF-8, CRLF. Komórki zaczynające się od = + - @
 * (lub tabulatora/CR) dostają apostrof, żeby arkusz nie wykonał ich jako formuły (CSV injection).
 * Liczby przekazuj jako `number`, wtedy nie są poprzedzane apostrofem (np. kwoty ujemne).
 */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return '';
    if (typeof v === 'number')
      return (Number.isInteger(v) ? String(v) : v.toFixed(2)).replace('.', ',');
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** Kwota w groszach jako liczba złotych do CSV (np. 15050 → 150.5, w CSV „150,5”). */
export const grToZl = (gr: number) => gr / 100;
