import {
  studentFullName,
  type Lesson,
  type LessonCheckResult,
  type Student,
  type Subject,
} from '@panel/contracts';
import { formatDatePL, formatPLN, isoWeekday, lessonPrice } from '@panel/domain';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ApiRequestError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { checkLesson, useCreateLesson, useUpdateLesson } from './api';
import {
  emptyValues,
  formField,
  toCreateRequest,
  toUpdateRequest,
  validate,
  valuesFromLesson,
  type LessonFormValues,
} from './form';

type Errors = Partial<Record<keyof LessonFormValues | 'root', string>>;

export function LessonForm({
  lesson,
  initial,
  students,
  subjects,
  onDone,
}: {
  lesson?: Lesson;
  initial?: { date: string; startTime: string; studentId?: string };
  students: Student[];
  subjects: Subject[];
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const mode = lesson ? 'edit' : 'create';
  const [v, setV] = useState<LessonFormValues>(() => {
    if (lesson) return valuesFromLesson(lesson);
    const base = emptyValues(initial?.date, initial?.startTime);
    const s = students.find((x) => x.id === initial?.studentId);
    return s ? withStudent(base, s) : base;
  });
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [check, setCheck] = useState<LessonCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const create = useCreateLesson();
  const update = useUpdateLesson();
  const locked = lesson !== undefined && lesson.status !== 'planned';

  const active = students.filter((s) => !s.archivedAt || s.id === lesson?.studentId);
  const student = students.find((s) => s.id === v.studentId);
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const rates = (student?.subjectRates ?? []).filter(
    (r) => !subjectById.get(r.subjectId)?.archived || r.subjectId === lesson?.subjectId,
  );
  const set = <K extends keyof LessonFormValues>(key: K, value: LessonFormValues[K]) =>
    setV((old) => ({
      ...old,
      [key]: value,
      ignoreConflicts: key === 'ignoreConflicts' ? (value as boolean) : false,
    }));

  // Błędy na bieżąco dopiero po pierwszej próbie zapisu.
  useEffect(() => {
    if (submitted) setErrors(validate(v, mode));
  }, [v, submitted, mode]);

  // Podgląd: cena, liczba zajęć i konflikty (z opóźnieniem, bez zapisu).
  const checkKey = JSON.stringify({ ...v, notes: '', ignoreConflicts: false });
  useEffect(() => {
    if (locked || Object.keys(validate(v, mode)).length > 0) {
      setCheck(null);
      return;
    }
    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(() => {
      const req = toCreateRequest(v);
      checkLesson({
        studentId: v.studentId,
        subjectId: req.subjectId,
        date: req.date,
        startTime: req.startTime,
        durationMinutes: req.durationMinutes,
        priceOverrideGr: req.priceOverrideGr ?? null,
        repeat: mode === 'create' ? (req.repeat ?? null) : null,
        lessonId: lesson?.id ?? null,
        scope: v.scope,
      })
        .then((r) => !cancelled && setCheck(r))
        .catch(() => !cancelled && setCheck(null))
        .finally(() => !cancelled && setChecking(false));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // Celowo tylko checkKey: zmiana notatek nie wymaga ponownego sprawdzenia terminu.
  }, [checkKey]);

  const rate = student?.subjectRates.find((r) => r.subjectId === v.subjectId);
  const minutes = Number(v.durationMinutes);
  const ratePrice =
    rate && Number.isInteger(minutes) && minutes > 0
      ? lessonPrice(rate.hourlyRateGr, minutes)
      : null;
  const conflicts = check?.conflicts ?? [];
  const names = new Map(students.map((s) => [s.id, studentFullName(s)]));
  const saving = create.isPending || update.isPending;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const found = validate(v, mode);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (conflicts.length && !v.ignoreConflicts) {
      setErrors({ root: t('calendar.conflictTitle') });
      return;
    }
    try {
      if (lesson) {
        await update.mutateAsync({ id: lesson.id, req: toUpdateRequest(v, lesson.version) });
        onDone(t('calendar.saved'));
      } else {
        const res = await create.mutateAsync(toCreateRequest(v));
        onDone(t('calendar.created', { count: res.lessons.length }));
      }
    } catch (err) {
      if (err instanceof ApiRequestError) {
        const next: Errors = { root: err.message };
        for (const [path, msg] of Object.entries(err.fields)) next[formField(path)] ??= msg;
        setErrors(next);
      } else setErrors({ root: t('errors.generic') });
    }
  };

  if (active.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="info">{t('calendar.noStudents')}</Alert>
        <Link
          to="/uczniowie"
          search={{ widok: 'active' }}
          className="text-sm text-accent-text underline"
        >
          {t('calendar.goStudents')}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
      {locked && (
        <Alert tone="info">
          {t('calendar.onlyNotes', { status: t(`calendar.statuses.${lesson.status}`) })}
        </Alert>
      )}
      {errors.root && !conflicts.length && <Alert tone="danger">{errors.root}</Alert>}

      <fieldset disabled={locked} className="m-0 flex flex-col gap-4 border-0 p-0">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('calendar.student')} error={errors.studentId}>
            <Select
              value={v.studentId}
              disabled={mode === 'edit'}
              onChange={(e) => {
                const s = students.find((x) => x.id === e.target.value);
                setV((old) => (s ? withStudent(old, s) : { ...old, studentId: '' }));
              }}
            >
              <option value="">{t('calendar.chooseStudent')}</option>
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {studentFullName(s)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('calendar.subject')} error={errors.subjectId}>
            <Select
              value={v.subjectId}
              onChange={(e) => {
                const r = student?.subjectRates.find((x) => x.subjectId === e.target.value);
                setV((old) => ({
                  ...old,
                  subjectId: e.target.value,
                  ...(r && mode === 'create'
                    ? { durationMinutes: String(r.defaultLessonMinutes) }
                    : {}),
                  ignoreConflicts: false,
                }));
              }}
            >
              {rates.length === 0 && <option value="">–</option>}
              {rates.map((r) => (
                <option key={r.subjectId} value={r.subjectId}>
                  {subjectById.get(r.subjectId)?.name ?? '–'}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-1">
            <Field label={t('calendar.date')} error={errors.date}>
              <Input
                type="date"
                value={v.date}
                onChange={(e) => {
                  const date = e.target.value;
                  setV((old) => ({
                    ...old,
                    date,
                    // pojedynczy dzień serii podąża za datą pierwszych zajęć
                    weekdays: old.weekdays.length <= 1 && date ? [isoWeekday(date)] : old.weekdays,
                    ignoreConflicts: false,
                  }));
                }}
              />
            </Field>
          </div>
          <Field label={t('calendar.startTime')} error={errors.startTime}>
            <Input
              type="time"
              step={300}
              value={v.startTime}
              onChange={(e) => set('startTime', e.target.value)}
            />
          </Field>
          <Field label={t('calendar.duration')} error={errors.durationMinutes}>
            <Input
              inputMode="numeric"
              value={v.durationMinutes}
              onChange={(e) => set('durationMinutes', e.target.value)}
            />
          </Field>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-muted-2">{t('calendar.price')}</span>
            <Button size="sm" variant="ghost" onClick={() => set('manualPrice', !v.manualPrice)}>
              {v.manualPrice ? t('calendar.useRatePrice') : t('calendar.changePrice')}
            </Button>
          </div>
          {v.manualPrice ? (
            <Field
              label={t('calendar.manualPrice')}
              error={errors.price}
              hint={t('calendar.manualPriceHint')}
            >
              <Input
                inputMode="decimal"
                value={v.price}
                onChange={(e) => set('price', e.target.value)}
              />
            </Field>
          ) : (
            <p className="m-0 text-sm tabular" aria-live="polite">
              {rate && ratePrice !== null
                ? t('calendar.priceFromRate', {
                    price: formatPLN(ratePrice),
                    rate: formatPLN(rate.hourlyRateGr),
                    minutes,
                  })
                : '–'}
            </p>
          )}
        </div>

        {mode === 'create' ? (
          <RepeatFields v={v} set={set} errors={errors} />
        ) : (
          lesson?.seriesId && (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1 text-[13px] font-medium text-muted-2">
                {t('calendar.scope')}
              </legend>
              {(['one', 'following'] as const).map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="scope"
                    checked={v.scope === s}
                    onChange={() => set('scope', s)}
                  />
                  {s === 'one' ? t('calendar.scopeOne') : t('calendar.scopeFollowing')}
                </label>
              ))}
            </fieldset>
          )
        )}
      </fieldset>

      <Field label={t('calendar.notes')} error={errors.notes}>
        <Textarea rows={3} value={v.notes} onChange={(e) => set('notes', e.target.value)} />
      </Field>

      {!locked && (
        <PlanPreview check={check} checking={checking} repeat={mode === 'create' && v.repeat} />
      )}
      {conflicts.length > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-danger-fg/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg"
        >
          <strong className="font-semibold">{t('calendar.conflictTitle')}</strong>
          <ul className="m-0 list-disc pl-5">
            {conflicts.slice(0, 5).map((c) => (
              <li key={c.lessonId} className="tabular">
                {names.get(c.studentId) ?? '–'}, {formatDatePL(c.date)} {c.startTime}–{c.endTime}
              </li>
            ))}
          </ul>
          {conflicts.length > 5 && (
            <span>{t('calendar.conflictMore', { count: conflicts.length - 5 })}</span>
          )}
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={v.ignoreConflicts}
              onChange={(e) => set('ignoreConflicts', e.target.checked)}
            />
            {t('calendar.ignoreConflicts')}
          </label>
        </div>
      )}

      <Button type="submit" variant="primary" disabled={saving} className="self-start">
        {saving ? t('calendar.saving') : t('calendar.save')}
      </Button>
    </form>
  );
}

function withStudent(old: LessonFormValues, s: Student): LessonFormValues {
  const r = s.subjectRates.find((x) => x.subjectId === s.defaultSubjectId) ?? s.subjectRates[0];
  return {
    ...old,
    studentId: s.id,
    subjectId: r?.subjectId ?? '',
    durationMinutes: r ? String(r.defaultLessonMinutes) : old.durationMinutes,
    ignoreConflicts: false,
  };
}

function RepeatFields({
  v,
  set,
  errors,
}: {
  v: LessonFormValues;
  set: <K extends keyof LessonFormValues>(key: K, value: LessonFormValues[K]) => void;
  errors: Errors;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={v.repeat}
          onChange={(e) => set('repeat', e.target.checked)}
        />
        {t('calendar.repeat')}
      </label>
      {v.repeat && (
        <>
          <Field label={t('calendar.every')}>
            <Select
              value={v.interval}
              onChange={(e) => set('interval', e.target.value as '1' | '2')}
            >
              <option value="1">{t('calendar.everyWeek')}</option>
              <option value="2">{t('calendar.every2Weeks')}</option>
            </Select>
          </Field>
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-medium text-muted-2">
              {t('calendar.weekdays')}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                const on = v.weekdays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    aria-label={t(`weekdays.${d}`)}
                    onClick={() =>
                      set(
                        'weekdays',
                        on ? v.weekdays.filter((x) => x !== d) : [...v.weekdays, d].sort(),
                      )
                    }
                    className={cn(
                      'min-h-10 min-w-11 rounded-lg border px-2 text-sm font-medium',
                      on
                        ? 'border-accent bg-accent text-accent-fg'
                        : 'border-border bg-surface text-muted-2 hover:bg-surface-2',
                    )}
                  >
                    {t(`weekdaysShort.${d}`)}
                  </button>
                );
              })}
            </div>
            {errors.weekdays && (
              <p className="m-0 text-xs text-danger-fg" role="alert">
                {errors.weekdays}
              </p>
            )}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('calendar.end')}>
              <Select
                value={v.endType}
                onChange={(e) => set('endType', e.target.value as LessonFormValues['endType'])}
              >
                <option value="none">{t('calendar.endNone')}</option>
                <option value="until">{t('calendar.endUntil')}</option>
                <option value="count">{t('calendar.endCount')}</option>
              </Select>
            </Field>
            {v.endType === 'until' && (
              <Field label={t('calendar.until')} error={errors.until}>
                <Input type="date" value={v.until} onChange={(e) => set('until', e.target.value)} />
              </Field>
            )}
            {v.endType === 'count' && (
              <Field label={t('calendar.count')} error={errors.count}>
                <Input
                  inputMode="numeric"
                  value={v.count}
                  onChange={(e) => set('count', e.target.value)}
                />
              </Field>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PlanPreview({
  check,
  checking,
  repeat,
}: {
  check: LessonCheckResult | null;
  checking: boolean;
  repeat: boolean;
}) {
  const { t } = useTranslation();
  if (checking && !check) return <p className="m-0 text-xs text-muted">{t('calendar.checking')}</p>;
  if (!check || !repeat) return null;
  return (
    <p className="m-0 text-xs text-muted" aria-live="polite">
      {t('calendar.planHorizon', { count: check.dates.length })}{' '}
      {check.totalCount !== null && t('calendar.planTotal', { count: check.totalCount })}
    </p>
  );
}
