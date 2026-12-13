/**
 * Kwoty pieniężne są w całej aplikacji liczbami całkowitymi w groszach.
 * Nigdy nie używamy liczb zmiennoprzecinkowych do przechowywania ani sumowania kwot.
 */
export type Grosze = number;

export class MoneyError extends Error {}

export function assertGrosze(value: number, label = 'kwota'): asserts value is Grosze {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} musi być liczbą całkowitą w groszach`);
  }
}

export function assertPositiveGrosze(value: number, label = 'kwota'): asserts value is Grosze {
  assertGrosze(value, label);
  if (value <= 0) throw new MoneyError(`${label} musi być większa od zera`);
}

/**
 * Cena zajęć = stawka godzinowa × minuty / 60, zaokrąglona do pełnego grosza
 * (połówki w górę). Liczone wyłącznie na liczbach całkowitych.
 */
export function lessonPrice(hourlyRateGr: Grosze, durationMinutes: number): Grosze {
  assertGrosze(hourlyRateGr, 'stawka');
  if (hourlyRateGr < 0) throw new MoneyError('stawka nie może być ujemna');
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw new MoneyError('czas trwania musi być dodatnią liczbą minut');
  }
  return Math.floor((hourlyRateGr * durationMinutes + 30) / 60);
}

export function sumGrosze(values: readonly Grosze[]): Grosze {
  let total = 0;
  for (const v of values) {
    assertGrosze(v);
    total += v;
  }
  assertGrosze(total, 'suma');
  return total;
}

const zlFormatter = new Intl.NumberFormat('pl-PL', {
  maximumFractionDigits: 0,
  useGrouping: 'always',
});

/** 198000 → "1 980,00 zł" (spacje niełamiące jako separator tysięcy). */
export function formatPLN(gr: Grosze): string {
  assertGrosze(gr);
  const sign = gr < 0 ? '-' : '';
  const abs = Math.abs(gr);
  const zl = Math.trunc(abs / 100);
  const rest = abs % 100;
  const text = zlFormatter.format(zl).replace(/\s/g, '\u00a0');
  return `${sign}${text},${String(rest).padStart(2, '0')}\u00a0zł`;
}

/**
 * Parsuje kwotę wpisaną przez użytkownika ("120", "120,5", "1 200,50 zł", "120.50")
 * na grosze. Zwraca null, gdy tekst nie jest poprawną kwotą.
 */
export function parsePLN(input: string): Grosze | null {
  const cleaned = input
    .replace(/zł/gi, '')
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const negative = cleaned.startsWith('-');
  const [whole = '0', frac = ''] = cleaned.replace('-', '').split('.');
  const value = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}
