import { describe, expect, it } from 'vitest';
import { changePct } from '@/features/dashboard/DashboardPage';
import { niceMax } from '@/features/dashboard/MonthlyChart';
import { periodRange } from '@/features/dashboard/period';

describe('okresy pulpitu', () => {
  const today = '2026-01-15';
  it('miesiąc i poprzedni przez granicę roku', () => {
    expect(periodRange('miesiac', today)).toEqual({
      current: { from: '2026-01-01', to: '2026-01-31' },
      previous: { from: '2025-12-01', to: '2025-12-31' },
    });
    expect(periodRange('poprzedni', today)).toEqual({
      current: { from: '2025-12-01', to: '2025-12-31' },
      previous: { from: '2025-11-01', to: '2025-11-30' },
    });
  });

  it('kwartał i rok', () => {
    expect(periodRange('kwartal', '2026-05-10')).toEqual({
      current: { from: '2026-04-01', to: '2026-06-30' },
      previous: { from: '2026-01-01', to: '2026-03-31' },
    });
    expect(periodRange('kwartal', today).previous).toEqual({
      from: '2025-10-01',
      to: '2025-12-31',
    });
    expect(periodRange('rok', today).previous).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });

  it('własny: porównanie z tyloma samymi dniami tuż przed', () => {
    expect(periodRange('wlasny', today, { from: '2026-01-10', to: '2026-01-19' })).toEqual({
      current: { from: '2026-01-10', to: '2026-01-19' },
      previous: { from: '2025-12-31', to: '2026-01-09' },
    });
    // koniec przed początkiem: jeden dzień
    expect(periodRange('wlasny', today, { from: '2026-01-10', to: '2026-01-01' }).current).toEqual({
      from: '2026-01-10',
      to: '2026-01-10',
    });
  });
});

describe('pulpit: liczby', () => {
  it('zmiana procentowa tylko, gdy jest z czym porównać', () => {
    expect(changePct(12000, 10000)).toBe(20);
    expect(changePct(5000, 10000)).toBe(-50);
    expect(changePct(5000, 0)).toBeNull();
  });

  it('czysta skala osi', () => {
    expect(niceMax(0)).toEqual({ max: 100_000, step: 25_000 });
    expect(niceMax(412_000)).toEqual({ max: 600_000, step: 200_000 });
    expect(niceMax(90_000)).toEqual({ max: 100_000, step: 25_000 });
  });
});
