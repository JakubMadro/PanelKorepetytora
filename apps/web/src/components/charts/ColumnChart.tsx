import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

const W = 720;
const H = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 52 };
const BAR = 14; // ≤ 24 px, pas zostawia „powietrze”
const GAP = 2; // odstęp w kolorze tła między słupkami grupy

/** Czyste wartości osi: 1, 2, 2,5, 5 × 10ⁿ. */
export function niceMax(peak: number, empty = 100_000): { max: number; step: number } {
  if (peak <= 0) return { max: empty, step: empty / 4 };
  const raw = peak / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= raw)!;
  return { max: Math.ceil(peak / step) * step, step };
}

/** Oś kwot w groszach, jeden styl: pełne złote poniżej 10 000 zł, powyżej w tysiącach. */
export const moneyAxis = (gr: number, maxGr: number) => {
  const zl = gr / 100;
  return maxGr >= 1_000_000
    ? `${(zl / 1000).toLocaleString('pl-PL')} tys.`
    : zl.toLocaleString('pl-PL');
};

export interface ChartSeries {
  label: string;
  color: string;
  values: number[];
}

/**
 * Wykres kolumnowy (grupy słupków), zgodny z zasadami wykresów: cienkie słupki zaokrąglone na
 * końcu, linia bazowa, podpowiedź dla każdej grupy, legenda i przełącznik na tabelę.
 */
export function ColumnChart({
  labels,
  longLabels = labels,
  series,
  format,
  axis,
  emptyMax,
  highlighted,
  selected = null,
  onSelect,
  ariaLabel,
  firstColumn,
}: {
  labels: string[];
  /** Pełne etykiety do podpowiedzi i tabeli (np. „gru 2026”). */
  longLabels?: string[];
  series: ChartSeries[];
  format: (v: number) => string;
  axis: (v: number, max: number) => string;
  /** Skala osi, gdy wszystkie wartości są zerowe. */
  emptyMax?: number;
  highlighted?: (i: number) => boolean;
  selected?: number | null;
  onSelect?: (i: number) => void;
  ariaLabel: string;
  firstColumn: string;
}) {
  const { t } = useTranslation();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // na wąskim ekranie pokazujemy od razu ostatnie miesiące
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [table]);
  const peak = Math.max(...series.flatMap((s) => s.values), 0);
  const { max, step } = niceMax(peak, emptyMax);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / labels.length;
  const y = (v: number) => PAD.top + plotH - (Math.max(v, 0) / max) * plotH;
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const groupW = series.length * BAR + (series.length - 1) * GAP;

  const bar = (x: number, v: number, color: string) => {
    const h = (Math.max(v, 0) / max) * plotH;
    if (h <= 0) return null;
    const r = Math.min(4, h);
    const top = PAD.top + plotH - h;
    // zaokrąglony tylko koniec słupka, podstawa prosta
    const d = `M${x},${PAD.top + plotH}V${top + r}Q${x},${top} ${x + r},${top}H${x + BAR - r}Q${x + BAR},${top} ${x + BAR},${top + r}V${PAD.top + plotH}Z`;
    return <path d={d} fill={color} />;
  };

  const describe = (i: number) =>
    `${longLabels[i]}: ${series.map((s) => `${s.label} ${format(s.values[i] ?? 0)}`).join(', ')}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {series.length > 1 ? (
          <ul className="m-0 flex list-none gap-4 p-0 text-xs text-muted-2">
            {series.map((s) => (
              <li key={s.label} className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
          </ul>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="text-xs text-accent-text hover:underline"
          onClick={() => setTable((v) => !v)}
        >
          {table ? t('charts.showChart') : t('charts.showTable')}
        </button>
      </div>
      {table ? (
        <table className="w-full text-sm tabular">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 font-medium">{firstColumn}</th>
              {series.map((s) => (
                <th key={s.label} className="py-1 text-right font-medium">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((_, i) => (
              <tr
                key={i}
                className={cn('border-t border-border', selected === i && 'font-semibold')}
              >
                <td className="py-1.5">{longLabels[i]}</td>
                {series.map((s) => (
                  <td key={s.label} className="py-1.5 text-right">
                    {format(s.values[i] ?? 0)}
                  </td>
                ))}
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
              // „group”, nie „img”: w środku są fokusowalne miesiące (role img nie może ich mieć)
              role="group"
              aria-label={ariaLabel}
              onPointerLeave={() => setHover(null)}
            >
              {labels.map((l, i) =>
                highlighted?.(i) || selected === i ? (
                  <rect
                    key={`h${i}`}
                    x={PAD.left + i * band}
                    y={PAD.top}
                    width={band}
                    height={plotH}
                    fill={selected === i ? 'var(--accent-soft)' : 'var(--surface-2)'}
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
                    {axis(v, max)}
                  </text>
                </g>
              ))}
              {labels.map((label, i) => {
                const cx = PAD.left + i * band + band / 2;
                const strong = highlighted?.(i) || selected === i;
                return (
                  <g key={i}>
                    {series.map((s, k) => (
                      <g key={s.label}>
                        {bar(cx - groupW / 2 + k * (BAR + GAP), s.values[i] ?? 0, s.color)}
                      </g>
                    ))}
                    <text
                      x={cx}
                      y={H - 8}
                      textAnchor="middle"
                      fontSize={11}
                      fill={strong ? 'var(--fg)' : 'var(--muted)'}
                      fontWeight={strong ? 600 : 400}
                    >
                      {label}
                    </text>
                    {/* obszar trafienia: cały pas */}
                    <rect
                      x={PAD.left + i * band}
                      y={PAD.top}
                      width={band}
                      height={plotH + PAD.bottom}
                      fill="transparent"
                      tabIndex={0}
                      role={onSelect ? 'button' : 'img'}
                      aria-pressed={onSelect ? selected === i : undefined}
                      aria-label={describe(i)}
                      className={onSelect ? 'cursor-pointer' : undefined}
                      onPointerEnter={() => setHover(i)}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                      onClick={() => onSelect?.(i)}
                      onKeyDown={(e) => {
                        if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onSelect(i);
                        }
                      }}
                    />
                  </g>
                );
              })}
            </svg>
            {hover !== null && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 z-10 flex flex-col gap-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md"
                style={{
                  left: `${((PAD.left + (hover + 0.5) * band) / W) * 100}%`,
                  transform: hover > labels.length * 0.7 ? 'translateX(-105%)' : 'translateX(8%)',
                }}
              >
                <span className="font-medium text-muted-2">{longLabels[hover]}</span>
                {series.map((s) => (
                  <span key={s.label} className="flex items-center gap-2 whitespace-nowrap">
                    <span aria-hidden className="h-0.5 w-3" style={{ background: s.color }} />
                    <strong className="tabular">{format(s.values[hover] ?? 0)}</strong>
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
