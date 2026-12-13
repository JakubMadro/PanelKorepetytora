import type { Lesson } from '@panel/contracts';
import { formatDatePL, formatPLN, isoWeekday, todayLocal } from '@panel/domain';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useMe } from '@/features/auth/api';
import { useSetLessonStatus } from '@/features/calendar/api';
import { FinancePanel, type FinancePanelState } from '@/features/finance/FinancePanel';
import { studentName } from '@/features/finance/shared';
import { useStudents, useSubjects } from '@/features/students/api';
import { SubjectChip } from '@/features/students/SubjectChip';
import { ApiRequestError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDashboard } from './api';
import { MonthlyChart } from './MonthlyChart';
import { periodRange, PERIODS } from './period';

function useLookups() {
  const students = useStudents('all');
  const subjects = useSubjects();
  return useMemo(
    () => ({
      student: new Map((students.data ?? []).map((s) => [s.id, s])),
      subject: new Map((subjects.data ?? []).map((s) => [s.id, s])),
    }),
    [students.data, subjects.data],
  );
}

/** Zmiana procentowa naliczonego względem okresu porównawczego (null, gdy nie ma z czym). */
export function changePct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function DashboardPage() {
  const { t } = useTranslation();
  const me = useMe();
  const search = useSearch({ from: '/app/' });
  const navigate = useNavigate({ from: '/' });
  const today = todayLocal();
  const okres = search.okres ?? 'miesiac';
  const { current, previous } = periodRange(okres, today, {
    from: search.od,
    to: search.do,
  });
  const dash = useDashboard(current, previous);
  const look = useLookups();
  const [panel, setPanel] = useState<FinancePanelState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const d = dash.data;
  const pct = d ? changePct(d.finance.accruedGr, d.prevAccruedGr) : null;
  const debtors = d?.finance.balances.filter((b) => b.debtGr > 0) ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="m-0 text-sm text-muted">
            {t(`weekdays.${isoWeekday(today)}`)}, {formatDatePL(today)}
          </p>
          <h1 className="m-0 text-2xl font-semibold tracking-tight">
            {t('dashboard.hello', { name: me.data?.displayName.split(' ')[0] ?? '' })}
          </h1>
        </div>
        <Button variant="primary" onClick={() => setPanel({ kind: 'pay' })}>
          <Plus size={16} aria-hidden />
          {t('finance.addPayment')}
        </Button>
      </div>

      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <div
          role="group"
          aria-label={t('dashboard.period')}
          className="inline-flex flex-wrap self-start rounded-lg border border-border bg-surface-2 p-0.5"
        >
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === okres}
              onClick={() =>
                void navigate({
                  search: () =>
                    p === 'wlasny' ? { okres: p, od: current.from, do: current.to } : { okres: p },
                })
              }
              className={cn(
                'min-h-9 rounded-md px-3 text-[13px] font-medium text-muted-2',
                p === okres && 'bg-surface text-fg shadow-sm',
              )}
            >
              {t(`dashboard.periods.${p}`)}
            </button>
          ))}
        </div>
        {okres === 'wlasny' ? (
          <div className="flex items-center gap-2">
            <Input
              type="date"
              aria-label={t('dashboard.from')}
              className="w-40"
              value={current.from}
              onChange={(e) =>
                e.target.value && void navigate({ search: (s) => ({ ...s, od: e.target.value }) })
              }
            />
            <span className="text-muted">–</span>
            <Input
              type="date"
              aria-label={t('dashboard.to')}
              className="w-40"
              value={current.to}
              onChange={(e) =>
                e.target.value && void navigate({ search: (s) => ({ ...s, do: e.target.value }) })
              }
            />
          </div>
        ) : (
          <span className="text-sm text-muted tabular">
            {formatDatePL(current.from)} – {formatDatePL(current.to)}
          </span>
        )}
      </div>

      {notice && <Alert tone="ok">{notice}</Alert>}
      {dash.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      {dash.isPending && <p className="text-sm text-muted">{t('common.loading')}</p>}

      {d && (
        <>
          {d.unmarkedCount > 0 && (
            <UnmarkedCard
              lessons={d.unmarked}
              count={d.unmarkedCount}
              look={look}
              onDone={setNotice}
            />
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label={t('dashboard.accrued')}
              value={formatPLN(d.finance.accruedGr)}
              hint={
                pct === null
                  ? t('dashboard.prevValue', { amount: formatPLN(d.prevAccruedGr) })
                  : t('dashboard.prevPct', {
                      pct: `${pct > 0 ? '+' : ''}${pct}`,
                      amount: formatPLN(d.prevAccruedGr),
                    })
              }
            />
            <Stat
              label={t('dashboard.received')}
              value={formatPLN(d.finance.receivedGr)}
              hint={t('dashboard.receivedHint')}
            />
            <Link
              to="/finanse"
              search={{ zakladka: 'salda', pokaz: 'otwarte' }}
              className="rounded-xl focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Stat
                label={t('finance.debt')}
                value={formatPLN(d.finance.debtGr)}
                hint={t('finance.debtHint', { count: debtors.length })}
                danger={d.finance.debtGr > 0}
              />
            </Link>
            <Stat
              label={t('dashboard.forecast')}
              value={formatPLN(d.forecastGr)}
              hint={t('dashboard.forecastHint', { date: formatDatePL(d.forecastTo) })}
              muted
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Small label={t('dashboard.completed')} value={d.lessons.completed} />
            <Small
              label={t('dashboard.hours')}
              value={(d.lessons.completedMinutes / 60).toLocaleString('pl-PL', {
                maximumFractionDigits: 1,
              })}
            />
            <Small label={t('dashboard.planned')} value={d.lessons.planned} />
            <Small
              label={t('dashboard.cancelled')}
              value={d.lessons.cancelled + d.lessons.noShow}
              hint={t('dashboard.billableCount', { count: d.lessons.cancelledBillable })}
            />
            <Small label={t('dashboard.activeStudents')} value={d.activeStudents} />
          </div>

          <Card>
            <CardTitle>{t('dashboard.chartTitle', { year: d.year })}</CardTitle>
            <MonthlyChart points={d.monthly} from={current.from} to={current.to} />
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardTitle>{t('dashboard.upcoming')}</CardTitle>
              {d.upcoming.length === 0 ? (
                <p className="m-0 text-sm text-muted">{t('dashboard.noUpcoming')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
                  {d.upcoming.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-2">
                      <Link
                        to="/kalendarz"
                        search={{ widok: 'tydzien', data: l.date }}
                        className="flex flex-col hover:underline"
                      >
                        <span className="font-medium">
                          {studentName(look.student.get(l.studentId))}
                        </span>
                        <span className="text-xs text-muted tabular">
                          {formatDatePL(l.date)}, {l.startTime}
                        </span>
                      </Link>
                      <span className="flex flex-col items-end gap-1">
                        <SubjectChip subject={look.subject.get(l.subjectId)} />
                        <span className="text-xs tabular">{formatPLN(l.priceGr)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{t('dashboard.debtors')}</CardTitle>
                {debtors.length > 0 && (
                  <span className="text-sm font-semibold text-danger-fg tabular">
                    {formatPLN(d.finance.debtGr)}
                  </span>
                )}
              </div>
              {debtors.length === 0 ? (
                <p className="m-0 text-sm text-muted">{t('finance.noOpen')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
                  {debtors.slice(0, 8).map((b) => (
                    <li key={b.studentId} className="flex items-center justify-between gap-2">
                      <span className="flex flex-col">
                        <Link
                          to="/uczniowie/$id"
                          params={{ id: b.studentId }}
                          className="font-medium hover:underline"
                        >
                          {studentName(look.student.get(b.studentId))}
                        </Link>
                        <span className="text-xs text-muted">
                          {t('finance.unpaidLessons', { count: b.unpaidCount })}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="text-sm font-medium text-danger-fg tabular hover:underline"
                        // nazwa zaczyna się od widocznej kwoty (WCAG 2.5.3)
                        aria-label={`${formatPLN(b.debtGr)}, ${t('finance.addPayment')}: ${studentName(look.student.get(b.studentId))}`}
                        onClick={() => setPanel({ kind: 'pay', studentId: b.studentId })}
                      >
                        {formatPLN(b.debtGr)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardTitle>{t('dashboard.recentPayments')}</CardTitle>
              {d.recentPayments.length === 0 ? (
                <p className="m-0 text-sm text-muted">{t('dashboard.noPayments')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
                  {d.recentPayments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <span className="flex flex-col">
                        <span className="font-medium">
                          {studentName(look.student.get(p.studentId))}
                        </span>
                        <span className="text-xs text-muted">
                          {formatDatePL(p.receivedOn)} · {t(`finance.methods.${p.method}`)}
                        </span>
                      </span>
                      <span className="font-medium text-ok-fg tabular">
                        {formatPLN(p.amountGr)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                to="/finanse"
                search={{ zakladka: 'platnosci', pokaz: 'otwarte' }}
                className="text-xs text-accent-text hover:underline"
              >
                {t('dashboard.allPayments')}
              </Link>
            </Card>
          </div>
        </>
      )}

      <FinancePanel state={panel} onClose={() => setPanel(null)} onDone={setNotice} />
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  danger,
  muted,
}: {
  label: string;
  value: string;
  hint: string;
  danger?: boolean;
  muted?: boolean;
}) {
  return (
    <Card className={cn('h-full gap-1 p-4', muted && 'bg-surface-2')}>
      <span className="text-xs font-medium text-muted-2">{label}</span>
      <span
        className={cn(
          'text-xl font-semibold tabular tracking-tight',
          danger && 'text-danger-fg',
          muted && 'text-muted-2',
        )}
      >
        {value}
      </span>
      <span className="text-xs text-muted">{hint}</span>
    </Card>
  );
}

function Small({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-surface px-4 py-3">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-lg font-semibold tabular">{value}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** Przypomnienie o zajęciach bez statusu z szybkim oznaczeniem „Przeprowadzone”. */
function UnmarkedCard({
  lessons,
  count,
  look,
  onDone,
}: {
  lessons: Lesson[];
  count: number;
  look: ReturnType<typeof useLookups>;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const setStatus = useSetLessonStatus();
  const [error, setError] = useState<string | null>(null);
  const complete = async (l: Lesson) => {
    setError(null);
    try {
      await setStatus.mutateAsync({ id: l.id, req: { version: l.version, status: 'completed' } });
      onDone(t('dashboard.markedDone', { name: studentName(look.student.get(l.studentId)) }));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };
  return (
    <Card className="border-warn-fg/30">
      <div className="flex flex-col gap-1">
        <CardTitle>{t('dashboard.unmarkedTitle', { count })}</CardTitle>
        <p className="m-0 text-xs text-muted">{t('dashboard.unmarkedInfo')}</p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
        {lessons.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <span className="w-32 text-muted tabular">
                {formatDatePL(l.date)}, {l.startTime}
              </span>
              <span className="font-medium">{studentName(look.student.get(l.studentId))}</span>
              <SubjectChip subject={look.subject.get(l.subjectId)} />
              <span className="tabular">{formatPLN(l.priceGr)}</span>
            </span>
            <span className="flex gap-2">
              <Button
                variant="primary"
                disabled={setStatus.isPending}
                onClick={() => void complete(l)}
              >
                {t('calendar.markCompleted')}
              </Button>
              <Link
                to="/kalendarz"
                search={{ widok: 'tydzien', data: l.date }}
                className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm text-muted-2 hover:bg-surface-2"
              >
                {t('dashboard.otherStatus')}
              </Link>
            </span>
          </li>
        ))}
      </ul>
      {count > lessons.length && (
        <p className="m-0 text-xs text-muted">
          {t('dashboard.unmarkedMore', { count: count - lessons.length })}
        </p>
      )}
    </Card>
  );
}
