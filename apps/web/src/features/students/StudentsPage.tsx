import { studentFullName, type Student } from '@panel/contracts';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SidePanel } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { useStudents, useSubjects, type StudentView } from './api';
import { StudentForm } from './StudentForm';
import { SubjectChip } from './SubjectChip';

export const STUDENT_VIEWS: StudentView[] = ['active', 'inactive', 'archived', 'all'];

/** Dopasowanie bez wielkości liter i polskich znaków („zosia” znajdzie „Zośka”). */
export function normalize(text: string): string {
  return text
    .toLocaleLowerCase('pl')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/ł/g, 'l');
}

export function matchesSearch(s: Student, query: string): boolean {
  const q = normalize(query.trim());
  if (!q) return true;
  const digits = query.replace(/\D/g, '');
  const haystack = normalize([studentFullName(s), s.email ?? ''].join(' '));
  return (
    q.split(/\s+/).every((part) => haystack.includes(part)) ||
    (digits.length >= 3 && (s.phone ?? '').replace(/\D/g, '').includes(digits))
  );
}

export function StatusBadge({ student }: { student: Student }) {
  const { t } = useTranslation();
  if (student.anonymizedAt) return <Badge>{t('students.statuses.anonymized')}</Badge>;
  if (student.archivedAt) return <Badge>{t('students.statuses.archived')}</Badge>;
  return student.status === 'active' ? (
    <Badge tone="ok">{t('students.statuses.active')}</Badge>
  ) : (
    <Badge tone="warn">{t('students.statuses.inactive')}</Badge>
  );
}

export function StudentsPage() {
  const { t } = useTranslation();
  const search = useSearch({ from: '/app/uczniowie' });
  const navigate = useNavigate({ from: '/uczniowie' });
  const view = search.widok;
  const students = useStudents(view);
  const subjects = useSubjects();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const subjectById = useMemo(
    () => new Map((subjects.data ?? []).map((s) => [s.id, s])),
    [subjects.data],
  );
  const visible = (students.data ?? []).filter(
    (s) =>
      matchesSearch(s, query) &&
      (!search.przedmiot || s.subjectRates.some((r) => r.subjectId === search.przedmiot)),
  );
  const isEmpty = students.isSuccess && students.data.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('students.title')}</h1>
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden />
          {t('students.add')}
        </Button>
      </div>
      {notice && <Alert tone="ok">{notice}</Alert>}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-80">
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label={t('students.search')}
            placeholder={t('students.searchPlaceholder')}
            className="pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div
          role="group"
          aria-label={t('students.viewLabel')}
          className="inline-flex self-start rounded-lg border border-border bg-surface-2 p-0.5"
        >
          {STUDENT_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === view}
              onClick={() => void navigate({ search: (s) => ({ ...s, widok: v }) })}
              className={cn(
                'min-h-9 rounded-md px-3 text-[13px] font-medium text-muted-2',
                v === view && 'bg-surface text-fg shadow-sm',
              )}
            >
              {t(`students.views.${v}`)}
            </button>
          ))}
        </div>
        {(subjects.data?.length ?? 0) > 1 && (
          <Select
            aria-label={t('students.subjectFilter')}
            className="lg:w-56"
            value={search.przedmiot ?? ''}
            onChange={(e) =>
              void navigate({
                search: (s) => ({ ...s, przedmiot: e.target.value || undefined }),
              })
            }
          >
            <option value="">{t('students.allSubjects')}</option>
            {subjects.data!.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      {students.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      {students.isPending && <p className="text-sm text-muted">{t('common.loading')}</p>}
      {isEmpty && view === 'active' && !search.przedmiot ? (
        <Card className="items-start">
          <p className="m-0 text-sm">{t('students.emptyFirst')}</p>
          <Button variant="primary" onClick={() => setAdding(true)}>
            {t('students.add')}
          </Button>
          <p className="m-0 text-sm text-muted">
            {t('students.demoHint')}{' '}
            <Link to="/ustawienia" className="text-accent-text">
              {t('students.demoLink')}
            </Link>
          </p>
        </Card>
      ) : (
        students.isSuccess &&
        (visible.length === 0 ? (
          <p className="m-0 text-sm text-muted">{t('students.emptyFilter')}</p>
        ) : (
          <>
            <p className="m-0 text-xs text-muted">
              {t('students.count', { count: visible.length })}
            </p>
            {/* Telefon: karty */}
            <ul className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
              {visible.map((s) => (
                <li key={s.id}>
                  <Link
                    to="/uczniowie/$id"
                    params={{ id: s.id }}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{studentFullName(s)}</span>
                      <StatusBadge student={s} />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {s.subjectRates.map((r) => (
                        <SubjectChip
                          key={r.subjectId}
                          subject={subjectById.get(r.subjectId)}
                          rateGr={r.hourlyRateGr}
                        />
                      ))}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Desktop: tabela */}
            <Card className="hidden p-0 md:flex">
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    {['colStudent', 'colSubjects', 'colContact', 'colStatus'].map((c) => (
                      <th
                        key={c}
                        scope="col"
                        className="border-b border-border bg-surface-2 px-4 py-2.5 font-medium first:rounded-tl-xl last:rounded-tr-xl"
                      >
                        {t(`students.${c}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id} className="hover:bg-surface-2">
                      <th scope="row" className="border-b border-border px-4 py-3 text-left">
                        <Link
                          to="/uczniowie/$id"
                          params={{ id: s.id }}
                          className="font-medium hover:underline"
                        >
                          {studentFullName(s)}
                        </Link>
                      </th>
                      <td className="border-b border-border px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {s.subjectRates.map((r) => (
                            <SubjectChip
                              key={r.subjectId}
                              subject={subjectById.get(r.subjectId)}
                              rateGr={r.hourlyRateGr}
                            />
                          ))}
                        </div>
                      </td>
                      <td className="border-b border-border px-4 py-3 text-muted-2">
                        <div className="flex flex-col">
                          {s.phone && <span className="tabular">{s.phone}</span>}
                          {s.email && <span className="text-xs">{s.email}</span>}
                          {!s.phone && !s.email && '–'}
                        </div>
                      </td>
                      <td className="border-b border-border px-4 py-3">
                        <StatusBadge student={s} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        ))
      )}

      <SidePanel open={adding} onOpenChange={setAdding} title={t('students.add')} wide>
        <StudentForm
          onDone={(s) => {
            setAdding(false);
            setNotice(t('students.created', { name: studentFullName(s) }));
          }}
        />
      </SidePanel>
    </div>
  );
}
