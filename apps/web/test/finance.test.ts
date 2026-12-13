import { describe, expect, it } from 'vitest';
import { monthRange, shiftMonth } from '@/features/finance/FinancePage';

describe('okres w finansach', () => {
  it('zakres miesiąca uwzględnia długość miesiąca i rok przestępny', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-04')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
  });

  it('przesuwanie miesięcy przez granicę roku', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-06', -18)).toBe('2024-12');
  });
});
