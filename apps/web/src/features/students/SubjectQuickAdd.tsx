import { SUBJECT_COLORS, subjectInputSchema, type Subject } from '@panel/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiRequestError } from '@/lib/api';
import { useCreateSubject, useSubjects } from './api';

/** Następny kolor z palety, którego jeszcze nie używa żaden przedmiot. */
export function nextSubjectColor(subjects: Subject[]): string {
  const used = new Set(subjects.map((s) => s.color.toUpperCase()));
  return (
    SUBJECT_COLORS.find((c) => !used.has(c)) ??
    SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]!
  );
}

/** Szybkie dodanie przedmiotu bez wychodzenia z formularza (pełna edycja w Ustawieniach). */
export function SubjectQuickAdd({ onCreated }: { onCreated: (subject: Subject) => void }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const create = useCreateSubject();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();

  const submit = async () => {
    const parsed = subjectInputSchema.safeParse({
      name,
      color: nextSubjectColor(subjects.data ?? []),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    try {
      const subject = await create.mutateAsync(parsed.data);
      setName('');
      setError(undefined);
      onCreated(subject);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? (err.fields.name ?? err.message) : t('errors.generic'),
      );
    }
  };

  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <Field label={t('students.newSubject')} error={error}>
          <Input
            value={name}
            placeholder={t('students.newSubjectPlaceholder')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // Enter dodaje przedmiot, a nie wysyła całego formularza ucznia.
              if (e.key === 'Enter') {
                e.preventDefault();
                void submit();
              }
            }}
          />
        </Field>
      </div>
      <Button className="mt-[26px]" disabled={create.isPending} onClick={() => void submit()}>
        {t('students.createSubject')}
      </Button>
    </div>
  );
}
