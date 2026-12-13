import { describe, expect, it } from 'vitest';
import {
  formatDatePL,
  formatDateTimePL,
  isIsoDate,
  localToUtc,
  todayLocal,
  utcToLocal,
} from '../src/time';

describe('localToUtc', () => {
  it('uwzględnia czas zimowy (UTC+1)', () => {
    expect(localToUtc('2026-12-15', '17:00').toISOString()).toBe('2026-12-15T16:00:00.000Z');
  });
  it('uwzględnia czas letni (UTC+2)', () => {
    expect(localToUtc('2026-07-14', '17:00').toISOString()).toBe('2026-07-14T15:00:00.000Z');
  });
  it('wtorek 17:00 zostaje 17:00 po zmianie czasu w marcu 2026', () => {
    // zmiana czasu: 29.03.2026
    const before = localToUtc('2026-03-24', '17:00');
    const after = localToUtc('2026-03-31', '17:00');
    expect(utcToLocal(before).time).toBe('17:00');
    expect(utcToLocal(after).time).toBe('17:00');
    expect(after.getTime() - before.getTime()).toBe((7 * 24 - 1) * 3600 * 1000);
  });
  it('odrzuca niepoprawne daty i godziny', () => {
    expect(() => localToUtc('2026-02-30', '10:00')).toThrow(RangeError);
    expect(() => localToUtc('2026-02-10', '24:00')).toThrow(RangeError);
  });
});

describe('formatowanie', () => {
  it('formatuje daty jako DD.MM.YYYY', () => {
    expect(formatDatePL('2026-01-05')).toBe('05.01.2026');
    expect(formatDateTimePL('2026-12-15T16:00:00.000Z')).toBe('15.12.2026 17:00');
  });
  it('dzisiejsza data w Warszawie, a nie w UTC', () => {
    expect(todayLocal(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });
  it('waliduje daty', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-1-01')).toBe(false);
  });
});
