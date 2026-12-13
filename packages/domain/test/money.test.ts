import { describe, expect, it } from 'vitest';
import { formatPLN, lessonPrice, MoneyError, parsePLN, sumGrosze } from '../src/money';

describe('lessonPrice', () => {
  it('liczy cenę ze stawki godzinowej', () => {
    expect(lessonPrice(22000, 90)).toBe(33000);
    expect(lessonPrice(18000, 60)).toBe(18000);
    expect(lessonPrice(9000, 45)).toBe(6750);
  });
  it('zaokrągla połówki grosza w górę', () => {
    // 10001 gr/h × 30 min = 5000,5 gr → 5001
    expect(lessonPrice(10001, 30)).toBe(5001);
    // 10001 gr/h × 20 min = 3333,67 gr → 3334
    expect(lessonPrice(10001, 20)).toBe(3334);
    // 10000 gr/h × 1 min = 166,67 gr → 167
    expect(lessonPrice(10000, 1)).toBe(167);
    // 100 gr/h × 1 min = 1,67 gr → 2
    expect(lessonPrice(100, 1)).toBe(2);
    // 90 gr/h × 1 min = 1,5 gr → 2
    expect(lessonPrice(90, 1)).toBe(2);
  });
  it('odrzuca niepoprawne dane', () => {
    expect(() => lessonPrice(100.5, 60)).toThrow(MoneyError);
    expect(() => lessonPrice(-100, 60)).toThrow(MoneyError);
    expect(() => lessonPrice(100, 0)).toThrow(MoneyError);
    expect(() => lessonPrice(100, 1.5)).toThrow(MoneyError);
  });
});

describe('formatPLN', () => {
  it('formatuje grosze po polsku', () => {
    expect(formatPLN(198000)).toBe('1 980,00 zł');
    expect(formatPLN(5)).toBe('0,05 zł');
    expect(formatPLN(123456789)).toBe('1 234 567,89 zł');
    expect(formatPLN(-12050)).toBe('-120,50 zł');
    expect(formatPLN(0)).toBe('0,00 zł');
  });
});

describe('parsePLN', () => {
  it('parsuje różne zapisy', () => {
    expect(parsePLN('120')).toBe(12000);
    expect(parsePLN('120,5')).toBe(12050);
    expect(parsePLN('1 200,50 zł')).toBe(120050);
    expect(parsePLN('120.05')).toBe(12005);
    expect(parsePLN('1 980,00 zł')).toBe(198000);
  });
  it('odrzuca śmieci', () => {
    expect(parsePLN('')).toBeNull();
    expect(parsePLN('12,345')).toBeNull();
    expect(parsePLN('abc')).toBeNull();
    expect(parsePLN('1,2,3')).toBeNull();
  });
});

describe('sumGrosze', () => {
  it('sumuje dokładnie', () => {
    expect(sumGrosze([10, 20, 30])).toBe(60);
    expect(sumGrosze([])).toBe(0);
    expect(() => sumGrosze([0.1, 0.2])).toThrow(MoneyError);
  });
});
