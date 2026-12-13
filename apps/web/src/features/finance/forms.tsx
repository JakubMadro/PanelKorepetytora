import type { AllocationInput, Charge, Payment, PaymentMethod, Subject } from '@panel/contracts';
import { allocateFifo, formatPLN, parsePLN, todayLocal } from '@panel/domain';
import type { TFunction } from 'i18next';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useStudents, useSubjects } from '@/features/students/api';
import { ApiRequestError } from '@/lib/api';
import {
  useCharges,
  useCreateCharge,
  useCreatePayment,
  useCreateRefund,
  useSetAllocations,
  useVoid,
  type VoidKind,
} from './api';
import { chargeText, grToInput, openCharges, PAYMENT_METHODS, studentName } from './shared';

type Errors = Record<string, string | undefined>;

function apiError(err: unknown, setErrors: (e: Errors) => void, fallback: string): string {
  if (err instanceof ApiRequestError) {
    setErrors(err.fields);
    return err.message;
  }
  return fallback;
}

function useSubjectMap() {
  const subjects = useSubjects();
  return useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);
}

function StudentSelect({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (id: string) => void;
  error?: string | undefined;
}) {
  const { t } = useTranslation();
  const students = useStudents('all');
  const options = (students.data ?? []).filter((s) => !s.anonymizedAt);
  return (
    <Field label={t('finance.student')} error={error}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('finance.chooseStudent')}</option>
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {studentName(s)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function MethodSelect({
  value,
  onChange,
}: {
  value: PaymentMethod;
  onChange: (m: PaymentMethod) => void;
}) {
  const { t } = useTranslation();
  return (
    <Field label={t('finance.method')}>
      <Select value={value} onChange={(e) => onChange(e.target.value as PaymentMethod)}>
        {PAYMENT_METHODS.map((m) => (
          <option key={m} value={m}>
            {t(`finance.methods.${m}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

interface AllocRow {
  charge: Charge;
  /** Ile jeszcze można przypisać do tej należności (bez rozliczeń edytowanej płatności). */
  maxGr: number;
}

/** Ręczny wybór zajęć i kwot; zwraca listę rozliczeń albo komunikat błędu. */
function readManual(
  rows: AllocRow[],
  values: Record<string, string>,
  budgetGr: number,
  t: TFunction,
): { allocations: AllocationInput[] } | { error: string } {
  const allocations: AllocationInput[] = [];
  for (const r of rows) {
    const raw = values[r.charge.id]?.trim();
    if (!raw) continue;
    const gr = parsePLN(raw);
    if (gr === null || gr < 0) return { error: t('finance.allocInvalid') };
    if (gr === 0) continue;
    if (gr > r.maxGr) return { error: t('finance.allocTooMuch', { max: formatPLN(r.maxGr) }) };
    allocations.push({ chargeId: r.charge.id, amountGr: gr });
  }
  const sum = allocations.reduce((s, a) => s + a.amountGr, 0);
  if (sum > budgetGr) return { error: t('finance.allocOverBudget', { max: formatPLN(budgetGr) }) };
  return { allocations };
}

function ManualRows({
  rows,
  values,
  onChange,
  subjects,
}: {
  rows: AllocRow[];
  values: Record<string, string>;
  onChange: (id: string, v: string) => void;
  subjects: Map<string, Subject>;
}) {
  const { t } = useTranslation();
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {rows.map((r) => (
        <li key={r.charge.id} className="grid grid-cols-[1fr_110px] items-center gap-2 text-sm">
          <span className="flex flex-col">
            <span>{chargeText(r.charge, subjects.get(r.charge.subjectId ?? ''), t)}</span>
            <span className="text-xs text-muted tabular">
              {t('finance.leftToPay', { amount: formatPLN(r.maxGr) })}
            </span>
          </span>
          <Input
            inputMode="decimal"
            aria-label={t('finance.allocAmount')}
            placeholder="0,00"
            value={values[r.charge.id] ?? ''}
            onChange={(e) => onChange(r.charge.id, e.target.value)}
          />
        </li>
      ))}
    </ul>
  );
}

/** Nowa płatność z podglądem rozliczenia na żywo (docs/ETAP2, 5.4). */
export function PaymentForm({
  studentId: initialStudent = '',
  onDone,
}: {
  studentId?: string;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const subjects = useSubjectMap();
  const create = useCreatePayment();
  const [studentId, setStudentId] = useState(initialStudent);
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState(todayLocal());
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [note, setNote] = useState('');
  const [manual, setManual] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const charges = useCharges({ studentId }, Boolean(studentId));
  const open = openCharges(charges.data);
  const amountGr = parsePLN(amount);
  const validAmount = amountGr !== null && amountGr > 0 ? amountGr : null;
  const fifo = validAmount ? allocateFifo(validAmount, open) : [];
  const fifoBy = new Map(fifo.map((a) => [a.chargeId, a.amountGr]));
  const surplus = validAmount ? validAmount - fifo.reduce((s, a) => s + a.amountGr, 0) : 0;
  const rows: AllocRow[] = open.map((c) => ({ charge: c, maxGr: c.amountGr - c.paidGr }));

  const switchToManual = () => {
    setValues(Object.fromEntries(fifo.map((a) => [a.chargeId, grToInput(a.amountGr)])));
    setManual(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Errors = {};
    if (!studentId) errs.studentId = t('finance.studentRequired');
    if (!validAmount) errs.amountGr = t('finance.amountInvalid');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    let allocations: AllocationInput[] | null = null;
    if (manual) {
      const r = readManual(rows, values, validAmount!, t);
      if ('error' in r) {
        setError(r.error);
        return;
      }
      allocations = r.allocations;
    }
    try {
      await create.mutateAsync({
        studentId,
        amountGr: validAmount!,
        receivedOn,
        method,
        note,
        allocations,
      });
      onDone(t('finance.paymentSaved', { amount: formatPLN(validAmount!) }));
    } catch (err) {
      setError(apiError(err, setErrors, t('errors.generic')));
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
      {error && <Alert tone="danger">{error}</Alert>}
      <StudentSelect
        value={studentId}
        onChange={(id) => {
          setStudentId(id);
          setValues({});
        }}
        error={errors.studentId}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('finance.amount')} error={errors.amountGr}>
          <Input
            inputMode="decimal"
            placeholder="0,00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label={t('finance.receivedOn')} error={errors.receivedOn}>
          <Input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
        </Field>
      </div>
      <MethodSelect value={method} onChange={setMethod} />
      <Field label={t('finance.note')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      {studentId && charges.isSuccess && (
        <section className="flex flex-col gap-2 rounded-lg border border-border bg-surface-2 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold">{t('finance.preview')}</h3>
            {open.length > 0 &&
              (manual ? (
                <button
                  type="button"
                  className="text-xs text-accent-text hover:underline"
                  onClick={() => setManual(false)}
                >
                  {t('finance.backToAuto')}
                </button>
              ) : (
                <button
                  type="button"
                  className="text-xs text-accent-text hover:underline"
                  onClick={switchToManual}
                >
                  {t('finance.chooseManually')}
                </button>
              ))}
          </div>
          {open.length === 0 && (
            <p className="m-0 text-sm text-muted">{t('finance.noOpenCharges')}</p>
          )}
          {manual ? (
            <ManualRows
              rows={rows}
              values={values}
              onChange={(id, v) => setValues((s) => ({ ...s, [id]: v }))}
              subjects={subjects}
            />
          ) : (
            open.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
                {open.map((c) => {
                  const take = fifoBy.get(c.id) ?? 0;
                  const after = c.paidGr + take;
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-2">
                      <span>{chargeText(c, subjects.get(c.subjectId ?? ''), t)}</span>
                      <span className="flex items-center gap-2 tabular">
                        {take > 0 && <span>{formatPLN(take)}</span>}
                        <span
                          className={
                            after >= c.amountGr
                              ? 'text-ok-fg'
                              : after > 0
                                ? 'text-warn-fg'
                                : 'text-muted'
                          }
                        >
                          {after >= c.amountGr
                            ? t('finance.status.paid')
                            : after > 0
                              ? t('finance.status.partial')
                              : t('finance.status.unpaid')}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )
          )}
          {!manual && surplus > 0 && (
            <p className="m-0 text-sm text-accent-text">
              {t('finance.toCredit', { amount: formatPLN(surplus) })}
            </p>
          )}
        </section>
      )}

      <Button type="submit" variant="primary" disabled={create.isPending} className="self-start">
        {create.isPending ? t('calendar.saving') : t('finance.savePayment')}
      </Button>
    </form>
  );
}

/** Zmiana rozliczenia istniejącej płatności (przeniesienie na inne zajęcia lub do przedpłaty). */
export function ReallocateForm({
  payment,
  onDone,
}: {
  payment: Payment;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const subjects = useSubjectMap();
  const save = useSetAllocations();
  const charges = useCharges({ studentId: payment.studentId });
  const own = new Map(payment.allocations.map((a) => [a.chargeId, a.amountGr]));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(payment.allocations.map((a) => [a.chargeId, grToInput(a.amountGr)])),
  );
  const [error, setError] = useState<string | null>(null);
  const budget = payment.amountGr - payment.refundedGr;
  const rows: AllocRow[] = (charges.data ?? [])
    .filter((c) => !c.voidedAt)
    .map((c) => ({ charge: c, maxGr: c.amountGr - c.paidGr + (own.get(c.id) ?? 0) }))
    .filter((r) => r.maxGr > 0)
    .sort((a, b) => a.charge.accrualDate.localeCompare(b.charge.accrualDate));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const r = readManual(rows, values, budget, t);
    if ('error' in r) {
      setError(r.error);
      return;
    }
    try {
      await save.mutateAsync({ payment, allocations: r.allocations });
      onDone(t('finance.allocSaved'));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        {t('finance.reallocInfo', { amount: formatPLN(budget) })}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      {charges.isPending && <p className="m-0 text-sm text-muted">{t('common.loading')}</p>}
      {charges.isSuccess && rows.length === 0 && (
        <p className="m-0 text-sm text-muted">{t('finance.noOpenCharges')}</p>
      )}
      <ManualRows
        rows={rows}
        values={values}
        onChange={(id, v) => setValues((s) => ({ ...s, [id]: v }))}
        subjects={subjects}
      />
      <Button type="submit" variant="primary" disabled={save.isPending} className="self-start">
        {t('finance.saveAlloc')}
      </Button>
    </form>
  );
}

/** Zwrot niewykorzystanej przedpłaty. */
export function RefundForm({
  studentId,
  creditGr,
  onDone,
}: {
  studentId: string;
  creditGr: number;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const create = useCreateRefund();
  const [amount, setAmount] = useState(grToInput(creditGr));
  const [refundedOn, setRefundedOn] = useState(todayLocal());
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const gr = parsePLN(amount);
    if (gr === null || gr <= 0) {
      setErrors({ amountGr: t('finance.amountInvalid') });
      return;
    }
    if (gr > creditGr) {
      setErrors({ amountGr: t('finance.refundTooMuch', { max: formatPLN(creditGr) }) });
      return;
    }
    setErrors({});
    try {
      await create.mutateAsync({ studentId, amountGr: gr, refundedOn, method, note });
      onDone(t('finance.refundSaved', { amount: formatPLN(gr) }));
    } catch (err) {
      setError(apiError(err, setErrors, t('errors.generic')));
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
      <p className="m-0 text-sm text-muted">
        {t('finance.refundInfo', { amount: formatPLN(creditGr) })}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('finance.amount')} error={errors.amountGr}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label={t('finance.refundedOn')} error={errors.refundedOn}>
          <Input type="date" value={refundedOn} onChange={(e) => setRefundedOn(e.target.value)} />
        </Field>
      </div>
      <MethodSelect value={method} onChange={setMethod} />
      <Field label={t('finance.note')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" disabled={create.isPending} className="self-start">
        {t('finance.saveRefund')}
      </Button>
    </form>
  );
}

/** Należność spoza zajęć (np. materiały). */
export function ChargeForm({
  studentId: initialStudent = '',
  onDone,
}: {
  studentId?: string;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const create = useCreateCharge();
  const [studentId, setStudentId] = useState(initialStudent);
  const [amount, setAmount] = useState('');
  const [accrualDate, setAccrualDate] = useState(todayLocal());
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const gr = parsePLN(amount);
    const errs: Errors = {};
    if (!studentId) errs.studentId = t('finance.studentRequired');
    if (gr === null || gr <= 0) errs.amountGr = t('finance.amountInvalid');
    if (!description.trim()) errs.description = t('finance.descriptionRequired');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      await create.mutateAsync({ studentId, amountGr: gr!, accrualDate, description });
      onDone(t('finance.chargeSaved'));
    } catch (err) {
      setError(apiError(err, setErrors, t('errors.generic')));
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
      <p className="m-0 text-sm text-muted">{t('finance.chargeInfo')}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <StudentSelect value={studentId} onChange={setStudentId} error={errors.studentId} />
      <Field label={t('finance.description')} error={errors.description}>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('finance.amount')} error={errors.amountGr}>
          <Input
            inputMode="decimal"
            placeholder="0,00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label={t('finance.accrualDate')} error={errors.accrualDate}>
          <Input type="date" value={accrualDate} onChange={(e) => setAccrualDate(e.target.value)} />
        </Field>
      </div>
      <Button type="submit" variant="primary" disabled={create.isPending} className="self-start">
        {t('finance.saveCharge')}
      </Button>
    </form>
  );
}

/** Unieważnienie (storno): wpis zostaje w historii z powodem. */
export function VoidForm({
  kind,
  item,
  onDone,
}: {
  kind: VoidKind;
  item: { id: string; version: string };
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const run = useVoid();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await run.mutateAsync({ kind, item, reason });
      onDone(t('finance.voided'));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <Alert tone="warn">{t(`finance.voidInfo.${kind}`)}</Alert>
      {error && <Alert tone="danger">{error}</Alert>}
      {kind !== 'refunds' && (
        <Field label={t('finance.voidReason')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      <Button type="submit" variant="danger" disabled={run.isPending} className="self-start">
        {t('finance.voidConfirm')}
      </Button>
    </form>
  );
}
