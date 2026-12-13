import { zodResolver } from '@hookform/resolvers/zod';
import type { Student, StudentInput, Subject } from '@panel/contracts';
import { formatPLN, lessonPrice, parsePLN } from '@panel/domain';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useFieldArray, useForm, useWatch, type Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { applyApiErrors } from '@/lib/forms';
import { useCreateStudent, useSubjects, useUpdateStudent } from './api';
import { studentFormSchema, toFormValues, type StudentFormValues } from './form';
import { SubjectQuickAdd } from './SubjectQuickAdd';

const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'];

export function StudentForm({
  student,
  onDone,
}: {
  student?: Student;
  onDone: (student: Student) => void;
}) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const create = useCreateStudent();
  const update = useUpdateStudent();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<StudentFormValues, unknown, StudentInput>({
    resolver: zodResolver(studentFormSchema),
    defaultValues: toFormValues(student),
  });
  const rates = useFieldArray({ control: form.control, name: 'subjectRates' });
  const slots = useFieldArray({ control: form.control, name: 'preferredSlots' });
  const chosen = useWatch({ control: form.control, name: 'subjectRates' });
  const e = form.formState.errors;
  const all = subjects.data ?? [];
  const byId = new Map(all.map((s) => [s.id, s]));

  const onSubmit = form.handleSubmit(async (input) => {
    setError(null);
    try {
      const saved = student
        ? await update.mutateAsync({ id: student.id, version: student.version, input })
        : await create.mutateAsync(input);
      onDone(saved);
    } catch (err) {
      setError(applyApiErrors(err, form.setError, t('errors.generic')));
    }
  });

  // Nowy przedmiot wybieramy dopiero, gdy jego opcja jest już na liście; inaczej pole wyboru
  // zostaje puste (wyścig między zapisem przedmiotu a odświeżeniem listy).
  const [pendingSubject, setPendingSubject] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingSubject || !subjects.data?.some((x) => x.id === pendingSubject)) return;
    const emptyRow = form.getValues('subjectRates').findIndex((r) => !r.subjectId);
    if (emptyRow >= 0) {
      form.setValue(`subjectRates.${emptyRow}.subjectId`, pendingSubject, { shouldValidate: true });
    } else {
      rates.append({ subjectId: pendingSubject, hourlyRateGr: '', defaultLessonMinutes: '60' });
    }
    setPendingSubject(null);
  }, [pendingSubject, subjects.data, form, rates]);
  const addSubjectToForm = (subject: Subject) => setPendingSubject(subject.id);

  const ratesError = e.subjectRates?.message ?? e.subjectRates?.root?.message;
  const saving = create.isPending || update.isPending;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {error && <Alert tone="danger">{error}</Alert>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('students.firstName')} error={e.firstName?.message}>
          <Input autoComplete="off" {...form.register('firstName')} />
        </Field>
        <Field label={t('students.lastName')} error={e.lastName?.message}>
          <Input autoComplete="off" {...form.register('lastName')} />
        </Field>
        <Field label={t('students.phone')} error={e.phone?.message}>
          <Input type="tel" inputMode="tel" autoComplete="off" {...form.register('phone')} />
        </Field>
        <Field label={t('students.email')} error={e.email?.message}>
          <Input type="email" autoComplete="off" spellCheck={false} {...form.register('email')} />
        </Field>
      </div>

      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 text-[15px] font-semibold">{t('students.rates')}</legend>
        <p className="m-0 text-xs text-muted">{t('students.ratesHint')}</p>
        {all.length === 0 && subjects.isSuccess && (
          <Alert tone="info">{t('students.noSubjectsYet')}</Alert>
        )}
        {rates.fields.map((field, i) => {
          const re = e.subjectRates?.[i];
          return (
            <div
              key={field.id}
              className="grid grid-cols-[1fr_1fr_auto] items-start gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
            >
              <div className="col-span-3 sm:col-span-1">
                <Field label={t('students.subject')} error={re?.subjectId?.message}>
                  <Select {...form.register(`subjectRates.${i}.subjectId`)}>
                    <option value="">{t('students.chooseSubject')}</option>
                    {all
                      .filter((s) => !s.archived || s.id === chosen[i]?.subjectId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </Select>
                </Field>
              </div>
              <Field label={t('students.hourlyRate')} error={re?.hourlyRateGr?.message}>
                <Input inputMode="decimal" {...form.register(`subjectRates.${i}.hourlyRateGr`)} />
              </Field>
              <Field label={t('students.lessonMinutes')} error={re?.defaultLessonMinutes?.message}>
                <Input
                  inputMode="numeric"
                  {...form.register(`subjectRates.${i}.defaultLessonMinutes`)}
                />
              </Field>
              <Button
                variant="ghost"
                className="mt-[26px] size-10 px-0"
                aria-label={t('students.removeRate', { n: i + 1 })}
                disabled={rates.fields.length === 1}
                onClick={() => rates.remove(i)}
              >
                <Trash2 size={16} aria-hidden />
              </Button>
              <PricePreview control={form.control} index={i} />
            </div>
          );
        })}
        {ratesError && (
          <p className="m-0 text-xs text-danger-fg" role="alert">
            {ratesError}
          </p>
        )}
        <Button
          className="self-start"
          onClick={() =>
            rates.append({ subjectId: '', hourlyRateGr: '', defaultLessonMinutes: '60' })
          }
        >
          <Plus size={16} aria-hidden />
          {t('students.addRate')}
        </Button>
        <SubjectQuickAdd onCreated={addSubjectToForm} />
        {chosen.filter((r) => r.subjectId).length > 1 && (
          <Field label={t('students.defaultSubject')} error={e.defaultSubjectId?.message}>
            <Select {...form.register('defaultSubjectId')}>
              <option value="">{t('students.defaultSubjectAuto')}</option>
              {chosen
                .filter((r) => r.subjectId)
                .map((r) => (
                  <option key={r.subjectId} value={r.subjectId}>
                    {byId.get(r.subjectId)?.name ?? r.subjectId}
                  </option>
                ))}
            </Select>
          </Field>
        )}
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-1 text-[15px] font-semibold">{t('students.slots')}</legend>
        <p className="m-0 text-xs text-muted">{t('students.slotsHint')}</p>
        {slots.fields.map((field, i) => {
          const se = e.preferredSlots?.[i];
          return (
            <div
              key={field.id}
              className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-start"
            >
              <div className="col-span-3 sm:col-span-1">
                <Field label={t('students.weekday')} error={se?.weekday?.message}>
                  <Select {...form.register(`preferredSlots.${i}.weekday`)}>
                    {WEEKDAYS.map((d) => (
                      <option key={d} value={d}>
                        {t(`weekdays.${d}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label={t('students.from')} error={se?.from?.message}>
                <Input type="time" step={900} {...form.register(`preferredSlots.${i}.from`)} />
              </Field>
              <Field label={t('students.to')} error={se?.to?.message}>
                <Input type="time" step={900} {...form.register(`preferredSlots.${i}.to`)} />
              </Field>
              <Button
                variant="ghost"
                className="mt-[26px] size-10 px-0"
                aria-label={t('students.removeSlot', { n: i + 1 })}
                onClick={() => slots.remove(i)}
              >
                <Trash2 size={16} aria-hidden />
              </Button>
            </div>
          );
        })}
        <Button
          className="self-start"
          onClick={() => slots.append({ weekday: '1', from: '16:00', to: '17:00' })}
        >
          <Plus size={16} aria-hidden />
          {t('students.addSlot')}
        </Button>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('students.startDate')} error={e.startDate?.message}>
          <Input type="date" {...form.register('startDate')} />
        </Field>
        <Field label={t('students.status')} error={e.status?.message}>
          <Select {...form.register('status')}>
            <option value="active">{t('students.statuses.active')}</option>
            <option value="inactive">{t('students.statuses.inactive')}</option>
          </Select>
        </Field>
      </div>
      <Field label={t('students.notes')} error={e.notes?.message} hint={t('students.notesHint')}>
        <Textarea rows={4} {...form.register('notes')} />
      </Field>

      <Button type="submit" variant="primary" disabled={saving} className="self-start">
        {saving ? t('students.saving') : t('students.save')}
      </Button>
    </form>
  );
}

/** Podgląd ceny zajęć dla domyślnego czasu: cena zawsze wynika ze stawki. */
function PricePreview({
  control,
  index,
}: {
  control: Control<StudentFormValues, unknown, StudentInput>;
  index: number;
}) {
  const { t } = useTranslation();
  const row = useWatch({ control, name: `subjectRates.${index}` });
  const rate = parsePLN(row?.hourlyRateGr ?? '');
  const minutes = Number(row?.defaultLessonMinutes);
  if (!rate || rate <= 0 || !Number.isInteger(minutes) || minutes <= 0) return null;
  return (
    <p className="col-span-full m-0 text-xs text-muted tabular">
      {t('students.pricePreview', { minutes, price: formatPLN(lessonPrice(rate, minutes)) })}
    </p>
  );
}
