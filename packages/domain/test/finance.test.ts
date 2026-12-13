import { describe, expect, it } from 'vitest';
import {
  allocateFifo,
  chargeStatus,
  coverFromCredit,
  takeForRefund,
  validateAllocations,
} from '../src/finance';

const c = (id: string, accrualDate: string, amountGr: number, paidGr = 0) => ({
  id,
  accrualDate,
  amountGr,
  paidGr,
});

describe('status należności', () => {
  it('nieopłacona, częściowo, opłacona', () => {
    expect(chargeStatus(18000, 0)).toBe('unpaid');
    expect(chargeStatus(18000, 1)).toBe('partial');
    expect(chargeStatus(18000, 18000)).toBe('paid');
  });
});

describe('FIFO', () => {
  const charges = [
    c('b', '2026-12-08', 18000),
    c('a', '2026-12-01', 12000, 2000),
    c('c', '2026-12-15', 22000),
  ];

  it('najpierw najstarsze, częściowo ostatnia', () => {
    expect(allocateFifo(20000, charges)).toEqual([
      { chargeId: 'a', amountGr: 10000 },
      { chargeId: 'b', amountGr: 10000 },
    ]);
  });

  it('nadwyżka zostaje jako przedpłata (nie jest alokowana)', () => {
    const r = allocateFifo(60000, charges);
    expect(r.reduce((s, a) => s + a.amountGr, 0)).toBe(50000);
  });

  it('kwota 0 i brak należności', () => {
    expect(allocateFifo(0, charges)).toEqual([]);
    expect(allocateFifo(5000, [])).toEqual([]);
  });
});

describe('niezmienniki rozliczeń', () => {
  const charges = [c('a', '2026-12-01', 12000, 2000), c('b', '2026-12-08', 18000)];
  it('przyjmuje poprawne rozliczenie ręczne', () => {
    expect(() =>
      validateAllocations(
        20000,
        [
          { chargeId: 'b', amountGr: 18000 },
          { chargeId: 'a', amountGr: 2000 },
        ],
        charges,
      ),
    ).not.toThrow();
  });
  it.each([
    ['suma większa niż płatność', 10000, [{ chargeId: 'b', amountGr: 10001 }]],
    ['więcej niż brakuje', 50000, [{ chargeId: 'a', amountGr: 10001 }]],
    ['obca należność', 50000, [{ chargeId: 'x', amountGr: 100 }]],
    [
      'powtórzona należność',
      50000,
      [
        { chargeId: 'b', amountGr: 100 },
        { chargeId: 'b', amountGr: 100 },
      ],
    ],
    ['kwota zerowa', 50000, [{ chargeId: 'b', amountGr: 0 }]],
    ['ułamek grosza', 50000, [{ chargeId: 'b', amountGr: 10.5 }]],
  ])('odrzuca: %s', (_name, pay, allocs) => {
    expect(() => validateAllocations(pay, allocs, charges)).toThrow();
  });
});

describe('przedpłaty', () => {
  const sources = [
    { id: 'p2', receivedOn: '2026-12-10', availableGr: 30000 },
    { id: 'p1', receivedOn: '2026-12-01', availableGr: 5000 },
  ];
  it('nowa należność pokrywana od najstarszej przedpłaty', () => {
    expect(coverFromCredit(22000, sources)).toEqual([
      { paymentId: 'p1', amountGr: 5000 },
      { paymentId: 'p2', amountGr: 17000 },
    ]);
    expect(coverFromCredit(50000, sources).reduce((s, x) => s + x.amountGr, 0)).toBe(35000);
  });
  it('zwrot od najnowszej płatności, nie więcej niż saldo', () => {
    expect(takeForRefund(32000, sources)).toEqual([
      { paymentId: 'p2', amountGr: 30000 },
      { paymentId: 'p1', amountGr: 2000 },
    ]);
    expect(() => takeForRefund(35001, sources)).toThrow();
  });
});
