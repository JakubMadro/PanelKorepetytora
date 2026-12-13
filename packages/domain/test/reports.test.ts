import { describe, expect, it } from 'vitest';
import { buildReport, grToZl, toCsv, type ReportFacts } from '../src/reports';

const facts: ReportFacts = {
  year: 2026,
  accrued: [
    { year: 2026, month: 1, studentId: 'ola', subjectId: 'chem', amountGr: 22000 },
    { year: 2026, month: 1, studentId: 'ola', subjectId: 'bio', amountGr: 18000 },
    { year: 2026, month: 2, studentId: 'kacper', subjectId: 'chem', amountGr: 20000 },
    { year: 2026, month: 2, studentId: 'kacper', subjectId: null, amountGr: 5000 },
    { year: 2025, month: 1, studentId: 'ola', subjectId: 'chem', amountGr: 10000 },
  ],
  cash: [
    { year: 2026, month: 1, studentId: 'ola', amountGr: 50000 },
    { year: 2026, month: 2, studentId: 'ola', amountGr: -10000 },
    { year: 2025, month: 12, studentId: 'kacper', amountGr: 30000 },
  ],
  lessons: [
    {
      year: 2026,
      month: 1,
      studentId: 'ola',
      subjectId: 'chem',
      status: 'completed',
      billable: true,
      minutes: 60,
    },
    {
      year: 2026,
      month: 1,
      studentId: 'ola',
      subjectId: 'bio',
      status: 'completed',
      billable: true,
      minutes: 60,
    },
    {
      year: 2026,
      month: 2,
      studentId: 'kacper',
      subjectId: 'chem',
      status: 'completed',
      billable: true,
      minutes: 60,
    },
    {
      year: 2026,
      month: 2,
      studentId: 'kacper',
      subjectId: 'chem',
      status: 'cancelled',
      billable: false,
      minutes: 60,
    },
    {
      year: 2026,
      month: 2,
      studentId: 'ola',
      subjectId: 'chem',
      status: 'no_show',
      billable: true,
      minutes: 60,
    },
    {
      year: 2025,
      month: 2,
      studentId: 'ola',
      subjectId: 'chem',
      status: 'completed',
      billable: true,
      minutes: 600,
    },
  ],
};

describe('raport roczny', () => {
  it('przychód naliczony: suma, rok do roku, godziny, średnia stawka, odwołane', () => {
    const r = buildReport(facts, 'accrued', null);
    expect(r.totals).toEqual({
      amountGr: 65000,
      prevAmountGr: 10000,
      completedMinutes: 180,
      completedCount: 3,
      // (220 + 180 + 200) zł za 3 h; należność ręczna (materiały) się nie liczy
      avgHourlyGr: 20000,
      cancelledCount: 2,
      cancelledBillableCount: 1,
    });
    expect(r.months[0]).toEqual({ month: 1, amountGr: 40000, prevAmountGr: 10000, minutes: 120 });
    expect(r.months[1]).toEqual({ month: 2, amountGr: 25000, prevAmountGr: 0, minutes: 60 });
    expect(r.bySubject).toEqual([
      { subjectId: 'chem', amountGr: 42000, minutes: 120, share: 42000 / 65000 },
      { subjectId: 'bio', amountGr: 18000, minutes: 60, share: 18000 / 65000 },
      { subjectId: null, amountGr: 5000, minutes: 0, share: 5000 / 65000 },
    ]);
    expect(r.byStudent).toEqual([
      { studentId: 'ola', amountGr: 40000, minutes: 120 },
      { studentId: 'kacper', amountGr: 25000, minutes: 60 },
    ]);
  });

  it('wpływy: wpłaty minus zwroty, przedmioty dalej z naliczonego', () => {
    const r = buildReport(facts, 'received', null);
    expect(r.totals.amountGr).toBe(40000);
    expect(r.totals.prevAmountGr).toBe(30000);
    expect(r.months[1]!.amountGr).toBe(-10000);
    expect(r.months[11]!.prevAmountGr).toBe(30000);
    expect(r.byStudent).toEqual([
      { studentId: 'ola', amountGr: 40000, minutes: 120 },
      { studentId: 'kacper', amountGr: 0, minutes: 60 },
    ]);
    expect(r.bySubject[0]!.amountGr).toBe(42000);
  });

  it('wybrany miesiąc filtruje karty i podziały, ale nie wykres miesięcy', () => {
    const r = buildReport(facts, 'accrued', 2);
    expect(r.totals).toMatchObject({
      amountGr: 25000,
      prevAmountGr: 0,
      completedMinutes: 60,
      cancelledCount: 2,
      avgHourlyGr: 20000,
    });
    expect(r.byStudent.map((s) => s.studentId)).toEqual(['kacper']);
    expect(r.months).toHaveLength(12);
    expect(r.months[0]!.amountGr).toBe(40000);
  });

  it('pusty rok: zera i brak średniej', () => {
    const r = buildReport({ year: 2030, accrued: [], cash: [], lessons: [] }, 'accrued', null);
    expect(r.totals.avgHourlyGr).toBeNull();
    expect(r.bySubject).toEqual([]);
    expect(r.months.every((m) => m.amountGr === 0)).toBe(true);
  });
});

describe('CSV', () => {
  it('średnik, BOM, przecinek dziesiętny, cudzysłowy', () => {
    expect(
      toCsv([
        ['Uczeń', 'Kwota'],
        ['Nowak; Ola', grToZl(15050)],
        ['Kacper "K"', -100],
      ]),
    ).toBe('﻿Uczeń;Kwota\r\n"Nowak; Ola";150,50\r\n"Kacper ""K""";-100\r\n');
  });

  it('ochrona przed wstrzyknięciem formuł', () => {
    const out = toCsv([['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)', 'ok']]);
    expect(out).toBe('﻿"\'=HYPERLINK(""x"")";\'+1;\'-2;\'@SUM(A1);ok\r\n');
  });
});
