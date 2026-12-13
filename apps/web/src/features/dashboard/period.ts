import { addDays } from '@panel/domain';

export const PERIODS = ['miesiac', 'poprzedni', 'kwartal', 'rok', 'wlasny'] as const;
export type Period = (typeof PERIODS)[number];

export interface Range {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) =>
  addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`, -1);
const month = (y: number, m: number): Range => ({ from: `${y}-${pad(m)}-01`, to: lastDay(y, m) });
const shift = (y: number, m: number, by: number): [number, number] => {
  const i = y * 12 + m - 1 + by;
  return [Math.floor(i / 12), (i % 12) + 1];
};

/**
 * Okres pulpitu i okres porównawczy: miesiąc ↔ poprzedni miesiąc, kwartał ↔ poprzedni kwartał,
 * rok ↔ poprzedni rok, własny ↔ tyle samo dni bezpośrednio wcześniej.
 */
export function periodRange(
  period: Period,
  today: string,
  custom?: Partial<Range>,
): { current: Range; previous: Range } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  switch (period) {
    case 'miesiac':
      return { current: month(y, m), previous: month(...shift(y, m, -1)) };
    case 'poprzedni':
      return { current: month(...shift(y, m, -1)), previous: month(...shift(y, m, -2)) };
    case 'kwartal': {
      const q = Math.floor((m - 1) / 3) * 3 + 1;
      const [py, pm] = shift(y, q, -3);
      return {
        current: { from: `${y}-${pad(q)}-01`, to: lastDay(y, q + 2) },
        previous: { from: `${py}-${pad(pm)}-01`, to: lastDay(py, pm + 2) },
      };
    }
    case 'rok':
      return {
        current: { from: `${y}-01-01`, to: `${y}-12-31` },
        previous: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
      };
    case 'wlasny': {
      const fallback = month(y, m);
      const from = custom?.from ?? fallback.from;
      const to = custom?.to && custom.to >= from ? custom.to : custom?.from ? from : fallback.to;
      const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
      const prevTo = addDays(from, -1);
      return { current: { from, to }, previous: { from: addDays(prevTo, -days), to: prevTo } };
    }
  }
}
