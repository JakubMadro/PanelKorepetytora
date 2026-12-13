import type { MonthPoint } from '@panel/contracts';
import { formatPLN } from '@panel/domain';
import { useTranslation } from 'react-i18next';
import { ColumnChart, moneyAxis } from '@/components/charts/ColumnChart';
import { MONTHS_SHORT } from '@/components/charts/labels';

/** Pulpit: naliczone obok wpływów w każdym miesiącu roku, wybrany okres podświetlony. */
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
  return (
    <ColumnChart
      labels={MONTHS_SHORT}
      longLabels={points.map((p, i) => `${MONTHS_SHORT[i]} ${p.month.slice(0, 4)}`)}
      series={[
        {
          label: t('dashboard.accrued'),
          color: 'var(--chart-1)',
          values: points.map((p) => p.accruedGr),
        },
        {
          label: t('dashboard.received'),
          color: 'var(--chart-2)',
          values: points.map((p) => p.receivedGr),
        },
      ]}
      format={formatPLN}
      axis={moneyAxis}
      highlighted={(i) => {
        const m = points[i]!.month;
        return m >= from.slice(0, 7) && m <= to.slice(0, 7);
      }}
      ariaLabel={t('dashboard.chartLabel')}
      firstColumn={t('charts.month')}
    />
  );
}
