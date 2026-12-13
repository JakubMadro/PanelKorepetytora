import { assertGrosze, MoneyError, type Grosze } from './money';

/**
 * Logika rozliczeń (docs/ETAP1, rozdział 6). Czyste funkcje na groszach, bez dostępu do bazy,
 * żeby każdą regułę dało się przetestować osobno.
 */

export type ChargeStatus = 'unpaid' | 'partial' | 'paid';

export function chargeStatus(amountGr: Grosze, paidGr: Grosze): ChargeStatus {
  if (paidGr <= 0) return 'unpaid';
  return paidGr >= amountGr ? 'paid' : 'partial';
}

export interface OpenCharge {
  id: string;
  accrualDate: string;
  amountGr: Grosze;
  paidGr: Grosze;
}

export interface Allocation {
  chargeId: string;
  amountGr: Grosze;
}

export const outstanding = (c: Pick<OpenCharge, 'amountGr' | 'paidGr'>): Grosze =>
  c.amountGr - c.paidGr;

/** Kolejność FIFO: najstarsze należności najpierw (przy tej samej dacie po identyfikatorze). */
export function byAccrual<T extends { accrualDate: string; id: string }>(a: T, b: T): number {
  return a.accrualDate.localeCompare(b.accrualDate) || a.id.localeCompare(b.id);
}

/** Automatyczny podział kwoty na najstarsze nieopłacone należności. */
export function allocateFifo(amountGr: Grosze, charges: readonly OpenCharge[]): Allocation[] {
  assertGrosze(amountGr);
  let left = amountGr;
  const result: Allocation[] = [];
  for (const c of [...charges].sort(byAccrual)) {
    if (left <= 0) break;
    const take = Math.min(left, outstanding(c));
    if (take <= 0) continue;
    result.push({ chargeId: c.id, amountGr: take });
    left -= take;
  }
  return result;
}

/**
 * Sprawdza niezmienniki alokacji płatności:
 * dodatnie kwoty w groszach, każda należność raz, nie więcej niż brakuje do jej opłacenia,
 * suma nie większa niż płatność. `charges` to należności tego samego ucznia
 * (z `paidGr` BEZ tej płatności).
 */
export function validateAllocations(
  paymentGr: Grosze,
  allocations: readonly Allocation[],
  charges: readonly OpenCharge[],
): void {
  assertGrosze(paymentGr);
  const byId = new Map(charges.map((c) => [c.id, c]));
  const seen = new Set<string>();
  let sum = 0;
  for (const a of allocations) {
    assertGrosze(a.amountGr);
    if (a.amountGr <= 0) throw new MoneyError('kwota rozliczenia musi być dodatnia');
    if (seen.has(a.chargeId)) throw new MoneyError('należność powtarza się w rozliczeniu');
    seen.add(a.chargeId);
    const c = byId.get(a.chargeId);
    if (!c) throw new MoneyError('należność nie należy do tego ucznia albo jest unieważniona');
    if (a.amountGr > outstanding(c))
      throw new MoneyError('rozliczenie przekracza kwotę należności');
    sum += a.amountGr;
  }
  if (sum > paymentGr) throw new MoneyError('rozliczenia przekraczają kwotę płatności');
}

export interface CreditSource {
  id: string;
  receivedOn: string;
  /** Niewykorzystana część płatności (przedpłata). */
  availableGr: Grosze;
}

/**
 * Pokrycie nowej należności z przedpłat ucznia: od najstarszej płatności (FIFO).
 * Zwraca, ile wziąć z której płatności.
 */
export function coverFromCredit(
  neededGr: Grosze,
  sources: readonly CreditSource[],
): { paymentId: string; amountGr: Grosze }[] {
  assertGrosze(neededGr);
  let left = neededGr;
  const result: { paymentId: string; amountGr: Grosze }[] = [];
  const sorted = [...sources].sort(
    (a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.id.localeCompare(b.id),
  );
  for (const s of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, s.availableGr);
    if (take <= 0) continue;
    result.push({ paymentId: s.id, amountGr: take });
    left -= take;
  }
  return result;
}

/** Zwrot przedpłaty: od najnowszej płatności (najpierw oddajemy ostatnio wpłacone pieniądze). */
export function takeForRefund(
  amountGr: Grosze,
  sources: readonly CreditSource[],
): { paymentId: string; amountGr: Grosze }[] {
  const total = sources.reduce((s, x) => s + x.availableGr, 0);
  if (amountGr > total) throw new MoneyError('zwrot przekracza dostępną przedpłatę');
  let left = amountGr;
  const result: { paymentId: string; amountGr: Grosze }[] = [];
  const sorted = [...sources].sort(
    (a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.id.localeCompare(a.id),
  );
  for (const s of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, s.availableGr);
    if (take <= 0) continue;
    result.push({ paymentId: s.id, amountGr: take });
    left -= take;
  }
  return result;
}
