import { studentFullName, type Student } from '@panel/contracts';
import { formatDatePL, formatPLN, lessonPrice } from '@panel/domain';
import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { SidePanel } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useCharges, usePayments } from '@/features/finance/api';
import { FinancePanel, type FinancePanelState } from '@/features/finance/FinancePanel';
import { ApiRequestError } from '@/lib/api';
import { useAnonymize, useSetArchived, useStudent, useSubjects } from './api';
import { StudentForm } from './StudentForm';
import { StatusBadge } from './StudentsPage';
import { SubjectChip } from './SubjectChip';

export function StudentPage() {
  const { t } = useTranslation();
  const { id } = useParams({ from: '/app/uczniowie/$id' });
  const student = useStudent(id);
  const subjects = useSubjects();
  const setArchived = useSetArchived();
  const [editing, setEditing] = useState(false);
  const [anonymizing, setAnonymizing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<FinancePanelState>(null);
  const subjectById = useMemo(
    () => new Map((subjects.data ?? []).map((s) => [s.id, s])),
    [subjects.data],
  );

  const back = (
    <Link
      to="/uczniowie"
      search={{ widok: 'active' }}
      className="inline-flex items-center gap-1.5 self-start text-sm text-muted-2 hover:text-fg"
    >
      <ArrowLeft size={16} aria-hidden />
      {t('students.back')}
    </Link>
  );

  if (student.isPending) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  if (student.isError) {
    const notFound = student.error instanceof ApiRequestError && student.error.status === 404;
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Alert tone="danger">{notFound ? t('students.notFound') : t('errors.generic')}</Alert>
      </div>
    );
  }

  const s = student.data;
  const locked = s.anonymizedAt !== null;
  const toggleArchive = async () => {
    setError(null);
    setNotice(null);
    try {
      await setArchived.mutateAsync({ id: s.id, archived: s.archivedAt === null });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 text-2xl font-semibold tracking-tight">{studentFullName(s)}</h1>
            <StatusBadge student={s} />
          </div>
          <p className="m-0 text-sm text-muted">
            {t('students.since', { date: formatDatePL(s.startDate) })}
          </p>
        </div>
        {!locked && (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setEditing(true)}>
              {t('students.edit')}
            </Button>
            <Button disabled={setArchived.isPending} onClick={() => void toggleArchive()}>
              {s.archivedAt ? t('students.restore') : t('students.archive')}
            </Button>
          </div>
        )}
      </div>

      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {locked ? (
        <Alert tone="info">{t('students.anonymizedInfo')}</Alert>
      ) : (
        s.archivedAt && <Alert tone="info">{t('students.archivedInfo')}</Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <BalanceCard studentId={s.id} locked={locked} onPanel={setPanel} />

        <Card>
          <CardTitle>{t('students.rates')}</CardTitle>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {s.subjectRates.map((r) => (
              <li key={r.subjectId} className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SubjectChip subject={subjectById.get(r.subjectId)} />
                  {s.subjectRates.length > 1 && r.subjectId === s.defaultSubjectId && (
                    <Badge tone="accent">{t('students.defaultBadge')}</Badge>
                  )}
                </div>
                <div className="flex flex-col items-end text-sm tabular">
                  <span className="font-medium">
                    {formatPLN(r.hourlyRateGr)}
                    {t('students.perHour')}
                  </span>
                  <span className="text-xs text-muted">
                    {t('students.pricePreview', {
                      minutes: r.defaultLessonMinutes,
                      price: formatPLN(lessonPrice(r.hourlyRateGr, r.defaultLessonMinutes)),
                    })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardTitle>{t('students.contact')}</CardTitle>
          {s.phone || s.email ? (
            <div className="flex flex-col gap-2 text-sm">
              {s.phone && (
                <a
                  href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-2 tabular hover:underline"
                >
                  <Phone size={16} aria-hidden className="text-muted" />
                  {s.phone}
                </a>
              )}
              {s.email && (
                <a
                  href={`mailto:${s.email}`}
                  className="inline-flex items-center gap-2 hover:underline"
                >
                  <Mail size={16} aria-hidden className="text-muted" />
                  {s.email}
                </a>
              )}
            </div>
          ) : (
            <p className="m-0 text-sm text-muted">{t('students.noContact')}</p>
          )}
          <CardTitle className="mt-1">{t('students.slots')}</CardTitle>
          {s.preferredSlots.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {s.preferredSlots.map((p, i) => (
                <li key={i}>
                  <Badge>
                    {t(`weekdaysShort.${p.weekday}`)} {p.from}–{p.to}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted">{t('students.noSlots')}</p>
          )}
        </Card>

        <Card>
          <CardTitle>{t('students.notes')}</CardTitle>
          <p className="m-0 whitespace-pre-wrap text-sm">
            {s.notes ?? <span className="text-muted">{t('students.noNotes')}</span>}
          </p>
        </Card>

        <Card>
          <CardTitle>{t('students.rateHistory')}</CardTitle>
          <p className="m-0 text-xs text-muted">{t('students.rateHistoryInfo')}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {[...s.rateHistory].reverse().map((h, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <SubjectChip subject={subjectById.get(h.subjectId)} />
                <span className="tabular">
                  {formatPLN(h.hourlyRateGr)}
                  {t('students.perHour')}
                  <span className="ml-2 text-xs text-muted">
                    {t('students.validFrom')} {formatDatePL(h.validFrom)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {!locked && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-2">{t('students.more')}</summary>
          <div className="mt-3">
            <Button variant="danger" onClick={() => setAnonymizing(true)}>
              {t('students.anonymize')}
            </Button>
          </div>
        </details>
      )}

      <FinancePanel state={panel} onClose={() => setPanel(null)} onDone={setNotice} />
      <SidePanel open={editing} onOpenChange={setEditing} title={t('students.edit')} wide>
        <StudentForm
          student={s}
          onDone={() => {
            setEditing(false);
            setNotice(t('students.saved'));
          }}
        />
      </SidePanel>
      <SidePanel
        open={anonymizing}
        onOpenChange={setAnonymizing}
        title={t('students.anonymizeTitle')}
      >
        <AnonymizeForm student={s} onDone={() => setAnonymizing(false)} />
      </SidePanel>
    </div>
  );
}

/** Zaległość i przedpłata ucznia (stan na dziś) z szybką płatnością. */
function BalanceCard({
  studentId,
  locked,
  onPanel,
}: {
  studentId: string;
  locked: boolean;
  onPanel: (p: FinancePanelState) => void;
}) {
  const { t } = useTranslation();
  const charges = useCharges({ studentId });
  const payments = usePayments({ studentId });
  const debt = (charges.data ?? [])
    .filter((c) => !c.voidedAt)
    .reduce((sum, c) => sum + c.amountGr - c.paidGr, 0);
  const credit = (payments.data?.payments ?? []).reduce((sum, p) => sum + p.unallocatedGr, 0);
  const ready = charges.isSuccess && payments.isSuccess;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{t('finance.balance')}</CardTitle>
        <Link
          to="/finanse"
          search={{ zakladka: 'naleznosci', pokaz: 'otwarte', uczen: studentId }}
          className="text-xs text-accent-text hover:underline"
        >
          {t('finance.seeInFinance')}
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col">
          <span className="text-xs text-muted">{t('finance.balanceDebt')}</span>
          <span className={`text-lg font-semibold tabular ${debt > 0 ? 'text-danger-fg' : ''}`}>
            {ready ? formatPLN(debt) : '…'}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-xs text-muted">{t('finance.balanceCredit')}</span>
          <span className="text-lg font-semibold tabular">{ready ? formatPLN(credit) : '…'}</span>
        </div>
      </div>
      {!locked && (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => onPanel({ kind: 'pay', studentId })}>
            {t('finance.addPayment')}
          </Button>
          {credit > 0 && (
            <Button onClick={() => onPanel({ kind: 'refund', studentId, creditGr: credit })}>
              {t('finance.refundAction')}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function AnonymizeForm({ student, onDone }: { student: Student; onDone: () => void }) {
  const { t } = useTranslation();
  const anonymize = useAnonymize();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const matches =
    value.trim().toLocaleLowerCase('pl') === student.firstName.trim().toLocaleLowerCase('pl');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await anonymize.mutateAsync({ id: student.id, confirmFirstName: value });
      onDone();
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? (err.fields.confirmFirstName ?? err.message)
          : t('errors.generic'),
      );
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <Alert tone="warn">{t('students.anonymizeInfo')}</Alert>
      <Field label={t('students.anonymizeConfirm', { name: student.firstName })} error={error}>
        <Input autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Button
        type="submit"
        variant="danger"
        disabled={!matches || anonymize.isPending}
        className="self-start"
      >
        {t('students.anonymizeSubmit')}
      </Button>
    </form>
  );
}
