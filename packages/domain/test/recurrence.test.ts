import { describe, expect, it } from 'vitest';
import { addDays, diffDays, isoWeekday, startOfIsoWeek } from '../src/dates';
import { lastOccurrence, occurrencesBetween, overlaps, toRRule } from '../src/recurrence';
import { localToUtc } from '../src/time';

describe('daty', () => {
  it('dodaje dni przez granice miesięcy i lat przestępnych', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(isoWeekday('2026-12-13')).toBe(7);
    expect(startOfIsoWeek('2026-12-13')).toBe('2026-12-07');
  });
});

describe('zajęcia cykliczne', () => {
  it('co tydzień we wtorek i czwartek', () => {
    const rule = { interval: 1 as const, weekdays: [2, 4], startDate: '2026-12-01' };
    expect(occurrencesBetween(rule, '2026-12-01', '2026-12-14')).toEqual([
      '2026-12-01',
      '2026-12-03',
      '2026-12-08',
      '2026-12-10',
    ]);
  });

  it('co 2 tygodnie liczone od tygodnia rozpoczęcia', () => {
    const rule = { interval: 2 as const, weekdays: [1, 3], startDate: '2026-12-02' };
    expect(occurrencesBetween(rule, '2026-11-01', '2026-12-31')).toEqual([
      '2026-12-02',
      '2026-12-14',
      '2026-12-16',
      '2026-12-28',
      '2026-12-30',
    ]);
  });

  it('liczba zajęć liczona od początku serii, niezależnie od przedziału', () => {
    const rule = { interval: 1 as const, weekdays: [2], startDate: '2026-12-01', count: 4 };
    expect(occurrencesBetween(rule, '2026-12-10', '2027-03-01')).toEqual([
      '2026-12-15',
      '2026-12-22',
    ]);
    expect(lastOccurrence(rule)).toBe('2026-12-22');
  });

  it('data końcowa włącznie', () => {
    const rule = {
      interval: 1 as const,
      weekdays: [2],
      startDate: '2026-12-01',
      until: '2026-12-15',
    };
    expect(occurrencesBetween(rule, '2026-12-01', '2027-01-31')).toEqual([
      '2026-12-01',
      '2026-12-08',
      '2026-12-15',
    ]);
    expect(lastOccurrence({ ...rule, until: null })).toBeNull();
  });

  it('godzina lokalna zostaje po zmianie czasu (wtorek 17:00 przed i po 29.03.2026)', () => {
    const rule = { interval: 1 as const, weekdays: [2], startDate: '2026-03-24' };
    const [before, after] = occurrencesBetween(rule, '2026-03-24', '2026-03-31');
    expect(localToUtc(before!, '17:00').toISOString()).toBe('2026-03-24T16:00:00.000Z');
    expect(localToUtc(after!, '17:00').toISOString()).toBe('2026-03-31T15:00:00.000Z');
  });

  it('zapis RFC 5545', () => {
    expect(toRRule({ interval: 2, weekdays: [4, 2], startDate: '2026-12-01', count: 10 })).toBe(
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;WKST=MO;COUNT=10',
    );
    expect(
      toRRule({ interval: 1, weekdays: [1], startDate: '2026-12-01', until: '2027-06-30' }),
    ).toBe('FREQ=WEEKLY;INTERVAL=1;BYDAY=MO;WKST=MO;UNTIL=20270630');
  });

  it('nakładanie się terminów: styk nie jest konfliktem', () => {
    expect(overlaps('10:00', '11:00', '10:30', '12:00')).toBe(true);
    expect(overlaps('10:00', '11:00', '11:00', '12:00')).toBe(false);
  });
});
