import {
  studentFullName,
  type EditScope,
  type Lesson,
  type LessonStatus,
  type Student,
  type Subject,
} from '@panel/contracts';
import { formatDatePL, formatPLN, parsePLN } from '@panel/domain';
import { Link } from '@tanstack/react-router';
import { Repeat } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiRequestError } from '@/lib/api';
import { SubjectChip } from '@/features/students/SubjectChip';
import { useCharges } from '@/features/finance/api';
import { PaymentForm } from '@/features/finance/forms';
import { ChargeStatusBadge } from '@/features/finance/shared';
import { useDeleteLesson, useSeries, useSetLessonStatus } from './api';

const TONE: Record<LessonStatus, 'accent' | 'ok' | 'neutral' | 'warn'> = {
  planned: 'accent',
  completed: 'ok',
  cancelled: 'neutral',
  no_show: 'warn',
};

export function StatusBadge({ status }: { status: LessonStatus }) {
  const { t } = useTranslation();
  return <Badge tone={TONE[status]}>{t(`calendar.statuses.${status}`)}</Badge>;
}

type Step =
  | { kind: 'view' }
  | { kind: 'status'; status: LessonStatus }
  | { kind: 'delete' }
  | { kind: 'pay' };

export function LessonDetails({
  lesson,
  student,
  subject,
  now,
  onEdit,
  onDone,
}: {
  lesson: Lesson;
  student: Student | undefined;
  subject: Subject | undefined;
  now: Date;
  onEdit: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>({ kind: 'view' });
  const [error, setError] = useState<string | null>(null);
  const setStatus = useSetLessonStatus();
  const series = useSeries(lesson.seriesId);
  const charges = useCharges({ studentId: lesson.studentId }, lesson.chargeId !== null);
  const charge = charges.data?.find((c) => c.id === lesson.chargeId);
  const started = new Date(lesson.startsAt) <= now;

  const quick = async (status: LessonStatus) => {
    setError(null);
    try {
      await setStatus.mutateAsync({
        id: lesson.id,
        req: { version: lesson.version, status },
      });
      onDone(t(`calendar.statuses.${status}`));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };

  if (step.kind === 'status') {
    return (
      <StatusDecision
        lesson={lesson}
        status={step.status}
        onCancel={() => setStep({ kind: 'view' })}
        onDone={onDone}
      />
    );
  }
  if (step.kind === 'pay') {
    return <PaymentForm studentId={lesson.studentId} onDone={(message) => onDone(message)} />;
  }
  if (step.kind === 'delete') {
    return (
      <DeleteLesson lesson={lesson} onCancel={() => setStep({ kind: 'view' })} onDone={onDone} />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-col gap-1.5">
        {student ? (
          <Link
            to="/uczniowie/$id"
            params={{ id: student.id }}
            className="text-lg font-semibold hover:underline"
          >
            {studentFullName(student)}
          </Link>
        ) : (
          <span className="text-lg font-semibold">–</span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <SubjectChip subject={subject} />
          <StatusBadge status={lesson.status} />
        </div>
      </div>
      <dl className="m-0 grid grid-cols-[110px_1fr] gap-y-2 text-sm">
        <dt className="text-muted">{t('calendar.date')}</dt>
        <dd className="m-0 tabular">
          {formatDatePL(lesson.date)}, {lesson.startTime}–{lesson.endTime}
        </dd>
        <dt className="text-muted">{t('calendar.price')}</dt>
        <dd className="m-0 tabular">
          {formatPLN(lesson.priceGr)}
          {!lesson.priceOverridden && (
            <span className="text-xs text-muted">
              {' '}
              ({formatPLN(lesson.hourlyRateGr)}/h × {lesson.durationMinutes} min)
            </span>
          )}
          {lesson.billing && (
            <span className="block text-xs text-muted">
              {lesson.billing.billable
                ? t('calendar.billable', { amount: formatPLN(lesson.billing.amountGr) })
                : t('calendar.notBillable')}
            </span>
          )}
        </dd>
        {charge && (
          <>
            <dt className="text-muted">{t('finance.lessonCharge')}</dt>
            <dd className="m-0 flex flex-wrap items-center gap-2 tabular">
              {formatPLN(charge.amountGr)}
              <ChargeStatusBadge charge={charge} />
              {charge.status === 'partial' && (
                <span className="text-xs text-muted">
                  {t('finance.paidOf', { amount: formatPLN(charge.paidGr) })}
                </span>
              )}
            </dd>
          </>
        )}
        {lesson.seriesId && (
          <>
            <dt className="text-muted">{t('calendar.series')}</dt>
            <dd className="m-0 flex items-center gap-1.5">
              <Repeat size={14} aria-hidden className="text-muted" />
              {series.data ? <SeriesText series={series.data} /> : '…'}
              {lesson.detached && <Badge>{t('calendar.detached')}</Badge>}
            </dd>
          </>
        )}
        {lesson.statusNote && (
          <>
            <dt className="text-muted">{t('calendar.statusNote')}</dt>
            <dd className="m-0">{lesson.statusNote}</dd>
          </>
        )}
        {lesson.notes && (
          <>
            <dt className="text-muted">{t('calendar.notes')}</dt>
            <dd className="m-0 whitespace-pre-wrap">{lesson.notes}</dd>
          </>
        )}
      </dl>

      <div className="flex flex-wrap gap-2">
        {lesson.status === 'planned' ? (
          <>
            <Button
              variant="primary"
              disabled={!started || setStatus.isPending}
              onClick={() => void quick('completed')}
            >
              {t('calendar.markCompleted')}
            </Button>
            <Button onClick={() => setStep({ kind: 'status', status: 'cancelled' })}>
              {t('calendar.markCancelled')}
            </Button>
            {started && (
              <Button onClick={() => setStep({ kind: 'status', status: 'no_show' })}>
                {t('calendar.markNoShow')}
              </Button>
            )}
          </>
        ) : (
          <Button disabled={setStatus.isPending} onClick={() => void quick('planned')}>
            {t('calendar.markPlanned')}
          </Button>
        )}
        {charge && charge.status !== 'paid' && (
          <Button variant="primary" onClick={() => setStep({ kind: 'pay' })}>
            {t('finance.addPayment')}
          </Button>
        )}
      </div>
      {charge && charge.paidGr > 0 && (
        <p className="m-0 text-xs text-muted">
          {t('finance.chargeReleaseInfo', { amount: formatPLN(charge.paidGr) })}
        </p>
      )}
      {lesson.status === 'planned' && !started && (
        <p className="m-0 text-xs text-muted">{t('calendar.futureInfo')}</p>
      )}
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button onClick={onEdit}>{t('calendar.edit')}</Button>
        {lesson.status === 'planned' && (
          <Button variant="danger" onClick={() => setStep({ kind: 'delete' })}>
            {t('calendar.delete')}
          </Button>
        )}
      </div>
    </div>
  );
}

export function SeriesText({
  series,
}: {
  series: { interval: number; weekdays: number[]; until: string | null; count: number | null };
}) {
  const { t } = useTranslation();
  const days = series.weekdays.map((d) => t(`weekdaysShort.${d}`)).join(', ');
  const freq = series.interval === 2 ? t('calendar.every2Weeks') : t('calendar.everyWeek');
  return (
    <span>
      {t('calendar.seriesEvery', { freq, days })}
      {series.count != null && `, ${t('calendar.seriesCount', { count: series.count })}`}
      {series.count == null &&
        series.until &&
        `, ${t('calendar.seriesUntil', { date: formatDatePL(series.until) })}`}
    </span>
  );
}

/** Odwołane / niezrealizowane: wymagana decyzja o płatności (bez wartości domyślnej). */
function StatusDecision({
  lesson,
  status,
  onCancel,
  onDone,
}: {
  lesson: Lesson;
  status: LessonStatus;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const setStatus = useSetLessonStatus();
  const [choice, setChoice] = useState<'full' | 'other' | 'none' | null>(null);
  const [amount, setAmount] = useState('');
  const [by, setBy] = useState<'student' | 'tutor'>('student');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | undefined>();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!choice) {
      setError(t('calendar.billingRequired'));
      return;
    }
    let billing: { billable: false } | { billable: true; amountGr: number } = { billable: false };
    if (choice === 'full') billing = { billable: true, amountGr: lesson.priceGr };
    if (choice === 'other') {
      const gr = parsePLN(amount);
      if (gr === null || gr <= 0) {
        setAmountError(t('calendar.billingAmountError'));
        return;
      }
      billing = { billable: true, amountGr: gr };
    }
    try {
      await setStatus.mutateAsync({
        id: lesson.id,
        req: {
          version: lesson.version,
          status,
          billing,
          cancelledBy: status === 'cancelled' ? by : null,
          statusNote: note,
        },
      });
      onDone(t(`calendar.statuses.${status}`));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };

  // Płatne pełną kwotą ma sens tylko, gdy zajęcia mają cenę.
  const options = [...(lesson.priceGr > 0 ? (['full'] as const) : []), 'other', 'none'] as const;

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <p className="m-0 text-sm font-semibold">{t(`calendar.statuses.${status}`)}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 text-[15px] font-semibold">
          {t('calendar.billingQuestion')}
        </legend>
        {options.map((o) => (
          <label key={o} className="flex min-h-10 items-center gap-2 text-sm">
            <input
              type="radio"
              name="billing"
              checked={choice === o}
              onChange={() => setChoice(o)}
            />
            {o === 'full'
              ? t('calendar.billingFull', { price: formatPLN(lesson.priceGr) })
              : o === 'other'
                ? t('calendar.billingOther')
                : t('calendar.billingNone')}
          </label>
        ))}
      </fieldset>
      {choice === 'other' && (
        <Field label={t('calendar.billingAmount')} error={amountError}>
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
        </Field>
      )}
      {status === 'cancelled' && (
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 text-[13px] font-medium text-muted-2">
            {t('calendar.cancelledBy')}
          </legend>
          <div className="flex gap-4">
            {(['student', 'tutor'] as const).map((b) => (
              <label key={b} className="flex items-center gap-2 text-sm">
                <input type="radio" name="by" checked={by === b} onChange={() => setBy(b)} />
                {b === 'student' ? t('calendar.byStudent') : t('calendar.byTutor')}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Field label={t('calendar.statusNote')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={setStatus.isPending}>
          {t('calendar.confirmStatus')}
        </Button>
        <Button onClick={onCancel}>{t('calendar.cancel')}</Button>
      </div>
    </form>
  );
}

function DeleteLesson({
  lesson,
  onCancel,
  onDone,
}: {
  lesson: Lesson;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const del = useDeleteLesson();
  const [error, setError] = useState<string | null>(null);
  const run = async (scope: EditScope) => {
    try {
      const r = await del.mutateAsync({ id: lesson.id, version: lesson.version, scope });
      onDone(t('calendar.deleted', { count: r.deleted }));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm font-semibold">{t('calendar.deleteTitle')}</p>
      <p className="m-0 text-sm text-muted">{t('calendar.deleteInfo')}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button variant="danger" disabled={del.isPending} onClick={() => void run('one')}>
        {t('calendar.deleteOne')}
      </Button>
      {lesson.seriesId && (
        <Button variant="danger" disabled={del.isPending} onClick={() => void run('following')}>
          {t('calendar.deleteFollowing')}
        </Button>
      )}
      <Button onClick={onCancel}>{t('calendar.cancel')}</Button>
    </div>
  );
}
