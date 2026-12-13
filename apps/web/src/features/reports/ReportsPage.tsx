import { buildReport, formatPLN, todayLocal, type Measure } from '@panel/domain';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ColumnChart, moneyAxis } from '@/components/charts/ColumnChart';
import { MONTHS_SHORT } from '@/components/charts/labels';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { changePct } from '@/features/dashboard/DashboardPage';
import { useFinanceSummary } from '@/features/finance/api';
import { studentName } from '@/features/finance/shared';
import { useStudents, useSubjects } from '@/features/students/api';
import { SubjectChip } from '@/features/students/SubjectChip';
import { cn } from '@/lib/cn';
import { useReport } from './api';
import { download } from '@/lib/download';
import { reportCsv } from './csv';

export const REPORT_MEASURES = ['naliczony', 'wplywy'] as const;
const toMeasure = (m: (typeof REPORT_MEASURES)[number]): Measure =>
  m === 'wplywy' ? 'received' : 'accrued';

const MONTHS_LONG = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
];

export const formatHours = (minutes: number) =>
  `${(minutes / 60).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} h`;

export function ReportsPage() {
  const { t } = useTranslation();
  const search = useSearch({ from: '/app/raporty' });
  const navigate = useNavigate({ from: '/raporty' });
  const today = todayLocal();
  const year = search.rok ?? Number(today.slice(0, 4));
  const measure = toMeasure(search.miara);
  const month = search.miesiac ?? null;
  const data = useReport(year);
  const students = useStudents('all');
  const subjects = useSubjects();
  const debt = useFinanceSummary(today, today);
  const set = (patch: Partial<typeof search>) =>
    void navigate({ search: (s) => ({ ...s, ...patch }) });

  const report = useMemo(
    () => (data.data ? buildReport(data.data, measure, month) : null),
    [data.data, measure, month],
  );
  const studentById = useMemo(
    () => new Map((students.data ?? []).map((s) => [s.id, s])),
    [students.data],
  );
  const subjectById = useMemo(
    () => new Map((subjects.data ?? []).map((s) => [s.id, s])),
    [subjects.data],
  );
  const measureLabel = t(`reports.measures.${measure}`);
  const period = month ? `${MONTHS_LONG[month - 1]} ${year}` : String(year);

  const exportCsv = () => {
    if (!report) return;
    const csv = reportCsv(
      report,
      {
        subject: (id) => (id ? (subjectById.get(id)?.name ?? '–') : t('reports.otherCharges')),
        student: (id) => studentName(studentById.get(id)),
        month: (m) => MONTHS_LONG[m - 1]!,
      },
      t,
    );
    download(
      `raport-${year}${month ? `-${String(month).padStart(2, '0')}` : ''}-${search.miara}.csv`,
      csv,
    );
  };

  const r = report;
  const pct = r ? changePct(r.totals.amountGr, r.totals.prevAmountGr) : null;
  const maxStudent = Math.max(...(r?.byStudent.map((s) => s.amountGr) ?? [0]), 1);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('reports.title')}</h1>
        <Button onClick={exportCsv} disabled={!r}>
          <Download size={16} aria-hidden />
          {t('reports.exportCsv')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button
            aria-label={t('reports.prevYear')}
            onClick={() => set({ rok: year - 1, miesiac: undefined })}
          >
            <ChevronLeft size={16} aria-hidden />
          </Button>
          <span className="min-w-16 text-center text-[15px] font-semibold tabular">{year}</span>
          <Button
            aria-label={t('reports.nextYear')}
            onClick={() => set({ rok: year + 1, miesiac: undefined })}
          >
            <ChevronRight size={16} aria-hidden />
          </Button>
        </div>
        <div
          role="group"
          aria-label={t('reports.measure')}
          className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5"
        >
          {REPORT_MEASURES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === search.miara}
              onClick={() => set({ miara: m })}
              className={cn(
                'min-h-9 rounded-md px-3 text-[13px] font-medium text-muted-2',
                m === search.miara && 'bg-surface text-fg shadow-sm',
              )}
            >
              {t(`reports.measures.${toMeasure(m)}`)}
            </button>
          ))}
        </div>
        {month && (
          <button
            type="button"
            onClick={() => set({ miesiac: undefined })}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-[13px] font-medium text-accent-text"
          >
            {t('reports.onlyMonth', { month: MONTHS_LONG[month - 1] })}
            <X size={14} aria-label={t('reports.clearMonth')} />
          </button>
        )}
      </div>

      {data.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      {data.isPending && <p className="text-sm text-muted">{t('common.loading')}</p>}

      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label={`${measureLabel} · ${period}`}
              value={formatPLN(r.totals.amountGr)}
              hint={
                pct === null
                  ? t('reports.prevYearValue', { amount: formatPLN(r.totals.prevAmountGr) })
                  : t('reports.prevYearPct', {
                      pct: `${pct > 0 ? '+' : ''}${pct}`,
                      amount: formatPLN(r.totals.prevAmountGr),
                    })
              }
            />
            <Stat
              label={t('reports.hours')}
              value={formatHours(r.totals.completedMinutes)}
              hint={t('reports.lessonsCount', { count: r.totals.completedCount })}
            />
            <Stat
              label={t('reports.avgHourly')}
              value={r.totals.avgHourlyGr === null ? '–' : formatPLN(r.totals.avgHourlyGr)}
              hint={t('reports.avgHourlyHint')}
            />
            <Stat
              label={t('reports.cancelled')}
              value={String(r.totals.cancelledCount)}
              hint={t('reports.cancelledBillable', { count: r.totals.cancelledBillableCount })}
            />
          </div>

          <Card>
            <div className="flex flex-col gap-1">
              <CardTitle>{t('reports.byMonth', { measure: measureLabel })}</CardTitle>
              <p className="m-0 text-xs text-muted">{t('reports.clickMonth')}</p>
            </div>
            <ColumnChart
              labels={MONTHS_SHORT}
              longLabels={MONTHS_LONG}
              series={[
                {
                  label: String(year),
                  color: 'var(--chart-1)',
                  values: r.months.map((m) => m.amountGr),
                },
                {
                  label: String(year - 1),
                  color: 'var(--chart-3)',
                  values: r.months.map((m) => m.prevAmountGr),
                },
              ]}
              format={formatPLN}
              axis={moneyAxis}
              selected={month ? month - 1 : null}
              onSelect={(i) => set({ miesiac: month === i + 1 ? undefined : i + 1 })}
              ariaLabel={t('reports.byMonthLabel', { measure: measureLabel, year })}
              firstColumn={t('charts.month')}
            />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="flex flex-col gap-1">
                <CardTitle>{t('reports.bySubject', { period })}</CardTitle>
                <p className="m-0 text-xs text-muted">{t('reports.bySubjectInfo')}</p>
              </div>
              {r.bySubject.length === 0 ? (
                <p className="m-0 text-sm text-muted">{t('reports.empty')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0 text-sm">
                  {r.bySubject.map((s) => {
                    const subject = s.subjectId ? subjectById.get(s.subjectId) : undefined;
                    return (
                      <li key={s.subjectId ?? 'other'} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          {s.subjectId ? (
                            <SubjectChip subject={subject} />
                          ) : (
                            <span className="text-muted-2">{t('reports.otherCharges')}</span>
                          )}
                          <span className="flex items-baseline gap-3 tabular">
                            <span className="text-xs text-muted">{formatHours(s.minutes)}</span>
                            <span className="font-medium">{formatPLN(s.amountGr)}</span>
                            <span className="w-12 text-right text-xs text-muted">
                              {Math.round(s.share * 100)}%
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-surface-2" aria-hidden>
                          <div
                            className="h-1.5 rounded-full"
                            style={{
                              width: `${Math.max(s.share * 100, 1)}%`,
                              background: subject?.color ?? 'var(--muted)',
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card>
              <div className="flex flex-col gap-1">
                <CardTitle>{t('reports.byStudent', { measure: measureLabel, period })}</CardTitle>
                <p className="m-0 text-xs text-muted">{t('reports.byStudentInfo')}</p>
              </div>
              {r.byStudent.length === 0 ? (
                <p className="m-0 text-sm text-muted">{t('reports.empty')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
                  {r.byStudent.map((s) => (
                    <li key={s.studentId}>
                      <Link
                        to="/uczniowie/$id"
                        params={{ id: s.studentId }}
                        className="flex flex-col gap-1 rounded-md hover:bg-surface-2"
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            {studentName(studentById.get(s.studentId))}
                          </span>
                          <span className="flex items-baseline gap-3 tabular">
                            <span className="text-xs text-muted">{formatHours(s.minutes)}</span>
                            <span className="font-medium">{formatPLN(s.amountGr)}</span>
                          </span>
                        </span>
                        <span className="h-2 rounded-r-full" aria-hidden>
                          <span
                            className="block h-2 rounded-r-full"
                            style={{
                              width: `${Math.max((Math.max(s.amountGr, 0) / maxStudent) * 100, 0.5)}%`,
                              background: 'var(--chart-1)',
                            }}
                          />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card>
            <CardTitle>{t('reports.hoursByMonth', { year })}</CardTitle>
            <ColumnChart
              labels={MONTHS_SHORT}
              longLabels={MONTHS_LONG}
              series={[
                {
                  label: t('reports.hours'),
                  color: 'var(--chart-1)',
                  values: r.months.map((m) => m.minutes / 60),
                },
              ]}
              format={(h) => formatHours(h * 60)}
              axis={(h) => h.toLocaleString('pl-PL')}
              emptyMax={8}
              selected={month ? month - 1 : null}
              onSelect={(i) => set({ miesiac: month === i + 1 ? undefined : i + 1 })}
              ariaLabel={t('reports.hoursByMonth', { year })}
              firstColumn={t('charts.month')}
            />
          </Card>
          <Card className="flex-row flex-wrap items-center gap-x-6 gap-y-2">
            <CardTitle>{t('reports.debtTitle')}</CardTitle>
            <span
              className={cn(
                'text-2xl font-semibold tabular',
                (debt.data?.debtGr ?? 0) > 0 && 'text-danger-fg',
              )}
            >
              {debt.data ? formatPLN(debt.data.debtGr) : '…'}
            </span>
            <p className="m-0 text-xs text-muted">
              {t('finance.debtHint', {
                count: debt.data?.balances.filter((b) => b.debtGr > 0).length ?? 0,
              })}
            </p>
            <Link
              to="/finanse"
              search={{ zakladka: 'salda', pokaz: 'otwarte' }}
              className="text-sm text-accent-text hover:underline"
            >
              {t('reports.debtLink')}
            </Link>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="gap-1 p-4">
      <span className="text-xs font-medium text-muted-2">{label}</span>
      <span className="text-xl font-semibold tabular tracking-tight">{value}</span>
      <span className="text-xs text-muted">{hint}</span>
    </Card>
  );
}
