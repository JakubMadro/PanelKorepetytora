import { subjectInputSchema, type Subject } from '@panel/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiRequestError } from '@/lib/api';
import { useCreateSubject, useSubjects, useUpdateSubject } from '@/features/students/api';
import { nextSubjectColor } from '@/features/students/SubjectQuickAdd';

function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiRequestError) return Object.values(err.fields)[0] ?? err.message;
  return fallback;
}

export function SubjectsSection() {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const create = useCreateSubject();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const list = subjects.data ?? [];
  const effectiveColor = color ?? nextSubjectColor(list);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = subjectInputSchema.safeParse({ name, color: effectiveColor });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    try {
      await create.mutateAsync(parsed.data);
      setName('');
      setColor(null);
      setError(undefined);
    } catch (err) {
      setError(errorText(err, t('errors.generic')));
    }
  };

  return (
    <Card>
      <CardTitle>{t('settings.subjects')}</CardTitle>
      <p className="m-0 max-w-2xl text-sm text-muted">{t('settings.subjectsInfo')}</p>
      {subjects.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      {subjects.isSuccess && list.length === 0 && (
        <p className="m-0 text-sm text-muted">{t('settings.noSubjects')}</p>
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {list.map((s) => (
          <SubjectRow key={s.id} subject={s} />
        ))}
      </ul>
      <form onSubmit={(e) => void add(e)} noValidate className="flex flex-wrap items-start gap-2">
        <div className="w-14">
          <Field label={t('settings.subjectColor')}>
            <input
              type="color"
              value={effectiveColor}
              onChange={(e) => setColor(e.target.value.toUpperCase())}
              className="h-10 w-full cursor-pointer rounded-lg border border-border bg-surface p-1"
            />
          </Field>
        </div>
        <div className="min-w-48 flex-1 sm:max-w-xs">
          <Field label={t('settings.subjectName')} error={error}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Button type="submit" variant="primary" className="mt-[26px]" disabled={create.isPending}>
          {t('settings.addSubject')}
        </Button>
      </form>
    </Card>
  );
}

function SubjectRow({ subject }: { subject: Subject }) {
  const { t } = useTranslation();
  const update = useUpdateSubject();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(subject.name);
  const [color, setColor] = useState(subject.color);
  const [error, setError] = useState<string | undefined>();

  const save = async (changes: Partial<Subject>) => {
    try {
      await update.mutateAsync({ ...subject, ...changes });
      setEditing(false);
      setError(undefined);
    } catch (err) {
      setError(errorText(err, t('errors.generic')));
    }
  };

  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0">
      {editing ? (
        <form
          noValidate
          className="flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = subjectInputSchema.safeParse({ name, color });
            if (!parsed.success) setError(parsed.error.issues[0]?.message);
            else void save(parsed.data);
          }}
        >
          <div className="w-14">
            <Field label={t('settings.subjectColor')}>
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="h-10 w-full cursor-pointer rounded-lg border border-border bg-surface p-1"
              />
            </Field>
          </div>
          <div className="min-w-48 flex-1 sm:max-w-xs">
            <Field label={t('settings.subjectName')} error={error}>
              <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </Field>
          </div>
          <div className="mt-[26px] flex gap-2">
            <Button type="submit" variant="primary" disabled={update.isPending}>
              {t('settings.save')}
            </Button>
            <Button
              onClick={() => {
                setEditing(false);
                setName(subject.name);
                setColor(subject.color);
                setError(undefined);
              }}
            >
              {t('settings.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              role="img"
              aria-label={t('settings.colorOf', { name: subject.name })}
              className="size-4 rounded-full"
              style={{ backgroundColor: subject.color }}
            />
            <span className={subject.archived ? 'text-muted' : 'font-medium'}>{subject.name}</span>
            {subject.archived && <Badge>{t('settings.archived')}</Badge>}
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                setName(subject.name);
                setColor(subject.color);
                setEditing(true);
              }}
            >
              {t('settings.edit')}
            </Button>
            <Button
              size="sm"
              disabled={update.isPending}
              onClick={() => void save({ archived: !subject.archived })}
            >
              {subject.archived ? t('settings.restore') : t('settings.archive')}
            </Button>
          </div>
        </div>
      )}
      {!editing && error && (
        <p className="m-0 text-xs text-danger-fg" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
