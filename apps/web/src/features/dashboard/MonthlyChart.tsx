import type { MonthPoint } from '@panel/contracts';
import { formatPLN } from '@panel/domain';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MONTHS_SHORT } from './labels';

const W = 720;
const H = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 52 };
const BAR = 14; // ≤ 24 px, pas miesiąca zostawia „powietrze”
const GAP = 2; // odstęp w kolorze tła między słupkami pary

/** Czyste wartości osi: 1, 2, 2,5, 5 × 10ⁿ złotych. */
export function niceMax(maxGr: number): { max: number; step: number } {
  if (maxGr <= 0) return { max: 100_000, step: 25_000 };
  const raw = maxGr / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= raw)!;
  return { max: Math.ceil(maxGr / step) * step, step };
}

/** Jeden styl na całej osi: pełne kwoty poniżej 10 000 zł, powyżej w tysiącach. */
export const axisLabel = (gr: number, maxGr: number) => {
  const zl = gr / 100;
  return maxGr >= 1_000_000
    ? `${(zl / 1000).toLocaleString('pl-PL')} tys.`
    : zl.toLocaleString('pl-PL');
};

/** Słupkowy wykres miesięczny: naliczone obok wpływów; zaznaczony wybrany okres. */
export function MonthlyChart({
  points,
  from,
  to,
}: {
  points: MonthPoint[];
  from: string;
  to: string;
}) {
  const { t } = useTranslation();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // na wąskim ekranie pokazujemy od razu ostatnie miesiące (bieżący okres jest zwykle na końcu)
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [table]);
  const peak = Math.max(...points.flatMap((p) => [p.accruedGr, p.receivedGr]), 0);
  const { max, step } = niceMax(peak);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / points.length;
  const y = (gr: number) => PAD.top + plotH - (Math.max(gr, 0) / max) * plotH;
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const inPeriod = (m: string) => m >= from.slice(0, 7) && m <= to.slice(0, 7);
  const series = [
    { key: 'accruedGr' as const, label: t('dashboard.accrued'), color: 'var(--chart-1)' },
    { key: 'receivedGr' as const, label: t('dashboard.received'), color: 'var(--chart-2)' },
  ];

  const bar = (x: number, gr: number, color: string) => {
    const h = Math.max((Math.max(gr, 0) / max) * plotH, 0);
    if (h === 0) return null;
    const r = Math.min(4, h);
    const top = PAD.top + plotH - h;
    // zaokrąglony tylko koniec słupka, podstawa prosta
    const d = `M${x},${PAD.top + plotH}V${top + r}Q${x},${top} ${x + r},${top}H${x + BAR - r}Q${x + BAR},${top} ${x + BAR},${top + r}V${PAD.top + plotH}Z`;
    return <path d={d} fill={color} />;
  };

  const hovered = hover === null ? null : points[hover]!;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="m-0 flex list-none gap-4 p-0 text-xs text-muted-2">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="text-xs text-accent-text hover:underline"
          onClick={() => setTable((v) => !v)}
        >
          {table ? t('dashboard.showChart') : t('dashboard.showTable')}
        </button>
      </div>
      {table ? (
        <table className="w-full text-sm tabular">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 font-medium">{t('dashboard.month')}</th>
              {series.map((s) => (
                <th key={s.key} className="py-1 text-right font-medium">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={p.month} className="border-t border-border">
                <td className="py-1.5">
                  {MONTHS_SHORT[i]} {p.month.slice(0, 4)}
                </td>
                <td className="py-1.5 text-right">{formatPLN(p.accruedGr)}</td>
                <td className="py-1.5 text-right">{formatPLN(p.receivedGr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        // na telefonie wykres zachowuje czytelny rozmiar i przewija się w poziomie
        <div ref={scroller} className="-mx-1 overflow-x-auto px-1">
          <div className="relative min-w-[600px]">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-auto w-full"
              role="img"
              aria-label={t('dashboard.chartLabel')}
              onPointerLeave={() => setHover(null)}
            >
              {points.map((p, i) =>
                inPeriod(p.month) ? (
                  <rect
                    key={`b${p.month}`}
                    x={PAD.left + i * band}
                    y={PAD.top}
                    width={band}
                    height={plotH}
                    fill="var(--surface-2)"
                  />
                ) : null,
              )}
              {ticks.map((v) => (
                <g key={v}>
                  <line
                    x1={PAD.left}
                    x2={W - PAD.right}
                    y1={y(v)}
                    y2={y(v)}
                    stroke="var(--chart-grid)"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD.left - 8}
                    y={y(v)}
                    textAnchor="end"
                    dominantBaseline="middle"
                    fontSize={11}
                    fill="var(--muted)"
                  >
                    {axisLabel(v, max)}
                  </text>
                </g>
              ))}
              {points.map((p, i) => {
                const cx = PAD.left + i * band + band / 2;
                return (
                  <g key={p.month}>
                    {bar(cx - BAR - GAP / 2, p.accruedGr, series[0]!.color)}
                    {bar(cx + GAP / 2, p.receivedGr, series[1]!.color)}
                    <text
                      x={cx}
                      y={H - 8}
                      textAnchor="middle"
                      fontSize={11}
                      fill={inPeriod(p.month) ? 'var(--fg)' : 'var(--muted)'}
                      fontWeight={inPeriod(p.month) ? 600 : 400}
                    >
                      {MONTHS_SHORT[i]}
                    </text>
                    {/* obszar trafienia: cały pas miesiąca */}
                    <rect
                      x={PAD.left + i * band}
                      y={PAD.top}
                      width={band}
                      height={plotH + PAD.bottom}
                      fill="transparent"
                      tabIndex={0}
                      aria-label={`${MONTHS_SHORT[i]}: ${series[0]!.label} ${formatPLN(p.accruedGr)}, ${series[1]!.label} ${formatPLN(p.receivedGr)}`}
                      onPointerEnter={() => setHover(i)}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                    />
                  </g>
                );
              })}
            </svg>
            {hovered && hover !== null && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 z-10 flex flex-col gap-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md"
                style={{
                  left: `${((PAD.left + (hover + 0.5) * band) / W) * 100}%`,
                  transform: hover > 8 ? 'translateX(-105%)' : 'translateX(8%)',
                }}
              >
                <span className="font-medium text-muted-2">
                  {MONTHS_SHORT[hover]} {hovered.month.slice(0, 4)}
                </span>
                {series.map((s) => (
                  <span key={s.key} className="flex items-center gap-2 whitespace-nowrap">
                    <span aria-hidden className="h-0.5 w-3" style={{ background: s.color }} />
                    <strong className="tabular">{formatPLN(hovered[s.key])}</strong>
                    <span className="text-muted">{s.label}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
