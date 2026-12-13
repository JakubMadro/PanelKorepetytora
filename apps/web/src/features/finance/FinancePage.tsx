import type { Charge, Payment, Refund } from '@panel/contracts';
import { addDays, formatDatePL, formatPLN, todayLocal } from '@panel/domain';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useStudents, useSubjects } from '@/features/students/api';
import { cn } from '@/lib/cn';
import { useCharges, useFinanceSummary, usePayments } from './api';
import { FinancePanel, type FinancePanelState } from './FinancePanel';
import { ChargeStatusBadge, ChargeWhat, chargeText, Money, studentName } from './shared';

export const FINANCE_TABS = ['naleznosci', 'platnosci', 'salda'] as const;
export type FinanceTab = (typeof FINANCE_TABS)[number];

/** Pierwszy i ostatni dzień miesiąca „RRRR-MM”. */
export function monthRange(month: string): { from: string; to: string } {
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from, to: addDays(next, -1) };
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + by;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

const MONTHS = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];

export function FinancePage() {
  const { t } = useTranslation();
  const search = useSearch({ from: '/app/finanse' });
  const navigate = useNavigate({ from: '/finanse' });
  const month = search.miesiac ?? todayLocal().slice(0, 7);
  const { from, to } = monthRange(month);
  const tab = search.zakladka;
  const summary = useFinanceSummary(from, to);
  const students = useStudents('all');
  const [panel, setPanel] = useState<FinancePanelState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [y, m] = month.split('-').map(Number) as [number, number];

  const set = (patch: Partial<typeof search>) =>
    void navigate({ search: (s) => ({ ...s, ...patch }) });

  const s = summary.data;
  const debtors = s?.balances.filter((b) => b.debtGr > 0).length ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('finance.title')}</h1>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setPanel({ kind: 'charge', studentId: search.uczen })}>
            {t('finance.addCharge')}
          </Button>
          <Button
            variant="primary"
            onClick={() => setPanel({ kind: 'pay', studentId: search.uczen })}
          >
            <Plus size={16} aria-hidden />
            {t('finance.addPayment')}
          </Button>
        </div>
      </div>
      {notice && <Alert tone="ok">{notice}</Alert>}

      <div className="flex items-center gap-1">
        <Button
          aria-label={t('finance.prevMonth')}
          onClick={() => set({ miesiac: shiftMonth(month, -1) })}
        >
          <ChevronLeft size={16} aria-hidden />
        </Button>
        <span className="min-w-40 text-center text-[15px] font-semibold">
          {MONTHS[m - 1]} {y}
        </span>
        <Button
          aria-label={t('finance.nextMonth')}
          onClick={() => set({ miesiac: shiftMonth(month, 1) })}
        >
          <ChevronRight size={16} aria-hidden />
        </Button>
      </div>

      {summary.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('finance.accrued')} hint={t('finance.accruedHint')} gr={s?.accruedGr} />
        <Stat
          label={t('finance.received')}
          hint={
            s && s.refundedGr > 0
              ? t('finance.receivedRefunds', { amount: formatPLN(s.refundedGr) })
              : t('finance.receivedHint')
          }
          gr={s?.receivedGr}
        />
        <Stat
          label={t('finance.debt')}
          hint={t('finance.debtHint', { count: debtors })}
          gr={s?.debtGr}
          tone={s && s.debtGr > 0 ? 'danger' : undefined}
        />
        <Stat label={t('finance.credit')} hint={t('finance.creditHint')} gr={s?.creditGr} />
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div
          role="tablist"
          aria-label={t('finance.tabs')}
          className="inline-flex self-start rounded-lg border border-border bg-surface-2 p-0.5"
        >
          {FINANCE_TABS.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={v === tab}
              onClick={() => set({ zakladka: v })}
              className={cn(
                'min-h-9 rounded-md px-3 text-[13px] font-medium text-muted-2',
                v === tab && 'bg-surface text-fg shadow-sm',
              )}
            >
              {t(`finance.tab.${v}`)}
            </button>
          ))}
        </div>
        {tab !== 'salda' && (
          <Select
            aria-label={t('finance.studentFilter')}
            className="lg:w-64"
            value={search.uczen ?? ''}
            onChange={(e) => set({ uczen: e.target.value || undefined })}
          >
            <option value="">{t('finance.allStudents')}</option>
            {(students.data ?? []).map((st) => (
              <option key={st.id} value={st.id}>
                {studentName(st)}
              </option>
            ))}
          </Select>
        )}
        {tab === 'naleznosci' && (
          <Select
            aria-label={t('finance.chargeFilter')}
            className="lg:w-64"
            value={search.pokaz}
            onChange={(e) => set({ pokaz: e.target.value as 'otwarte' | 'miesiac' })}
          >
            <option value="otwarte">{t('finance.showOpen')}</option>
            <option value="miesiac">{t('finance.showMonth')}</option>
          </Select>
        )}
      </div>

      {tab === 'naleznosci' && (
        <ChargesTab
          studentId={search.uczen}
          range={search.pokaz === 'miesiac' ? { from, to } : null}
          onPanel={setPanel}
        />
      )}
      {tab === 'platnosci' && (
        <PaymentsTab studentId={search.uczen} from={from} to={to} onPanel={setPanel} />
      )}
      {tab === 'salda' && s && <BalancesTab balances={s.balances} onPanel={setPanel} />}

      <FinancePanel state={panel} onClose={() => setPanel(null)} onDone={setNotice} />
    </div>
  );
}

function Stat({
  label,
  hint,
  gr,
  tone,
}: {
  label: string;
  hint: string;
  gr: number | undefined;
  tone?: 'danger' | undefined;
}) {
  return (
    <Card className="gap-1 p-4">
      <span className="text-xs font-medium text-muted-2">{label}</span>
      <span
        className={cn(
          'text-xl font-semibold tabular tracking-tight',
          tone === 'danger' && 'text-danger-fg',
        )}
      >
        {gr === undefined ? '…' : formatPLN(gr)}
      </span>
      <span className="text-xs text-muted">{hint}</span>
    </Card>
  );
}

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

const rowClass =
  'flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border px-4 py-3 last:border-b-0';

function ChargesTab({
  studentId,
  range,
  onPanel,
}: {
  studentId: string | undefined;
  range: { from: string; to: string } | null;
  onPanel: (p: FinancePanelState) => void;
}) {
  const { t } = useTranslation();
  const look = useLookups();
  const charges = useCharges({ studentId, ...(range ?? {}) });
  const list = (charges.data ?? []).filter(
    (c) => range !== null || (!c.voidedAt && c.paidGr < c.amountGr),
  );
  const total = list.filter((c) => !c.voidedAt).reduce((s, c) => s + c.amountGr - c.paidGr, 0);

  if (charges.isError) return <Alert tone="danger">{t('errors.generic')}</Alert>;
  if (charges.isPending) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  if (list.length === 0)
    return (
      <p className="m-0 text-sm text-muted">
        {range ? t('finance.noChargesMonth') : t('finance.noOpen')}
      </p>
    );
  return (
    <>
      <p className="m-0 text-xs text-muted">
        {t('finance.chargesCount', { count: list.length })}
        {total > 0 && ` · ${t('finance.toPay', { amount: formatPLN(total) })}`}
      </p>
      <Card className="gap-0 p-0">
        {list.map((c) => (
          <ChargeRow key={c.id} charge={c} look={look} onPanel={onPanel} />
        ))}
      </Card>
    </>
  );
}

function ChargeRow({
  charge: c,
  look,
  onPanel,
}: {
  charge: Charge;
  look: ReturnType<typeof useLookups>;
  onPanel: (p: FinancePanelState) => void;
}) {
  const { t } = useTranslation();
  const open = !c.voidedAt && c.paidGr < c.amountGr;
  return (
    <div className={cn(rowClass, c.voidedAt && 'opacity-60')}>
      <span className="w-24 text-sm tabular">{formatDatePL(c.accrualDate)}</span>
      <Link
        to="/uczniowie/$id"
        params={{ id: c.studentId }}
        className="min-w-36 text-sm font-medium hover:underline"
      >
        {studentName(look.student.get(c.studentId))}
      </Link>
      <span className="flex-1 text-sm">
        <ChargeWhat charge={c} subject={look.subject.get(c.subjectId ?? '')} />
      </span>
      <span className="flex flex-col items-end text-sm">
        <Money gr={c.amountGr} className="font-medium" />
        {c.status === 'partial' && !c.voidedAt && (
          <span className="text-xs text-muted tabular">
            {t('finance.paidOf', { amount: formatPLN(c.paidGr) })}
          </span>
        )}
      </span>
      <ChargeStatusBadge charge={c} />
      <span className="flex gap-2">
        {open && (
          <Button onClick={() => onPanel({ kind: 'pay', studentId: c.studentId })}>
            {t('finance.pay')}
          </Button>
        )}
        {c.source === 'manual' && !c.voidedAt && (
          <Button
            variant="ghost"
            onClick={() => onPanel({ kind: 'void', voidKind: 'charges', item: c })}
          >
            {t('finance.void')}
          </Button>
        )}
      </span>
    </div>
  );
}

type Entry = { kind: 'payment'; p: Payment } | { kind: 'refund'; r: Refund };

function PaymentsTab({
  studentId,
  from,
  to,
  onPanel,
}: {
  studentId: string | undefined;
  from: string;
  to: string;
  onPanel: (p: FinancePanelState) => void;
}) {
  const { t } = useTranslation();
  const look = useLookups();
  const data = usePayments({ studentId, from, to });
  // Opisy rozliczeń: należności uczniów, których płatności są na liście.
  const charges = useCharges({ studentId });
  const chargeById = useMemo(
    () => new Map((charges.data ?? []).map((c) => [c.id, c])),
    [charges.data],
  );
  if (data.isError) return <Alert tone="danger">{t('errors.generic')}</Alert>;
  if (data.isPending) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const entries: Entry[] = [
    ...data.data.payments.map((p) => ({ kind: 'payment' as const, p })),
    ...data.data.refunds.map((r) => ({ kind: 'refund' as const, r })),
  ].sort((a, b) => {
    const da = a.kind === 'payment' ? a.p.receivedOn : a.r.refundedOn;
    const db = b.kind === 'payment' ? b.p.receivedOn : b.r.refundedOn;
    return db.localeCompare(da);
  });
  if (entries.length === 0)
    return <p className="m-0 text-sm text-muted">{t('finance.noPayments')}</p>;

  return (
    <Card className="gap-0 p-0">
      {entries.map((e) =>
        e.kind === 'payment' ? (
          <div key={e.p.id} className={cn(rowClass, e.p.voidedAt && 'opacity-60')}>
            <span className="w-24 text-sm tabular">{formatDatePL(e.p.receivedOn)}</span>
            <span className="min-w-36 text-sm font-medium">
              {studentName(look.student.get(e.p.studentId))}
            </span>
            <span className="flex flex-1 flex-col gap-0.5 text-xs text-muted">
              <span>
                {t(`finance.methods.${e.p.method}`)}
                {e.p.note && ` · ${e.p.note}`}
              </span>
              {e.p.allocations.map((a) => {
                const c = chargeById.get(a.chargeId);
                return (
                  <span key={a.chargeId} className="tabular">
                    {chargeText(c, look.subject.get(c?.subjectId ?? ''), t)}:{' '}
                    {formatPLN(a.amountGr)}
                  </span>
                );
              })}
              {e.p.unallocatedGr > 0 && (
                <span className="text-accent-text tabular">
                  {t('finance.inCredit', { amount: formatPLN(e.p.unallocatedGr) })}
                </span>
              )}
              {e.p.refundedGr > 0 && (
                <span className="tabular">
                  {t('finance.refundedPart', { amount: formatPLN(e.p.refundedGr) })}
                </span>
              )}
              {e.p.voidedAt && (
                <span>
                  {t('finance.voidedOn', { date: formatDatePL(e.p.voidedAt.slice(0, 10)) })}
                  {e.p.voidReason && `: ${e.p.voidReason}`}
                </span>
              )}
            </span>
            <Money gr={e.p.amountGr} className="text-sm font-medium text-ok-fg" />
            {e.p.voidedAt ? (
              <Badge>{t('finance.status.voided')}</Badge>
            ) : (
              <span className="flex gap-2">
                <Button onClick={() => onPanel({ kind: 'realloc', payment: e.p })}>
                  {t('finance.changeAlloc')}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => onPanel({ kind: 'void', voidKind: 'payments', item: e.p })}
                >
                  {t('finance.void')}
                </Button>
              </span>
            )}
          </div>
        ) : (
          <div key={e.r.id} className={cn(rowClass, e.r.voidedAt && 'opacity-60')}>
            <span className="w-24 text-sm tabular">{formatDatePL(e.r.refundedOn)}</span>
            <span className="min-w-36 text-sm font-medium">
              {studentName(look.student.get(e.r.studentId))}
            </span>
            <span className="flex flex-1 flex-col text-xs text-muted">
              <span>
                {t('finance.refund')} · {t(`finance.methods.${e.r.method}`)}
                {e.r.note && ` · ${e.r.note}`}
              </span>
            </span>
            <Money gr={-e.r.amountGr} className="text-sm font-medium" />
            {e.r.voidedAt ? (
              <Badge>{t('finance.status.voided')}</Badge>
            ) : (
              <Button
                variant="ghost"
                onClick={() => onPanel({ kind: 'void', voidKind: 'refunds', item: e.r })}
              >
                {t('finance.void')}
              </Button>
            )}
          </div>
        ),
      )}
    </Card>
  );
}

function BalancesTab({
  balances,
  onPanel,
}: {
  balances: {
    studentId: string;
    debtGr: number;
    creditGr: number;
    unpaidCount: number;
    oldestUnpaid: string | null;
  }[];
  onPanel: (p: FinancePanelState) => void;
}) {
  const { t } = useTranslation();
  const look = useLookups();
  if (balances.length === 0)
    return <p className="m-0 text-sm text-muted">{t('finance.allSettled')}</p>;
  return (
    <Card className="gap-0 p-0">
      {balances.map((b) => (
        <div key={b.studentId} className={rowClass}>
          <Link
            to="/uczniowie/$id"
            params={{ id: b.studentId }}
            className="min-w-40 flex-1 text-sm font-medium hover:underline"
          >
            {studentName(look.student.get(b.studentId))}
          </Link>
          {b.debtGr > 0 && (
            <span className="flex flex-col text-sm">
              <span className="font-medium text-danger-fg tabular">
                {t('finance.owes', { amount: formatPLN(b.debtGr) })}
              </span>
              <span className="text-xs text-muted">
                {t('finance.unpaidLessons', { count: b.unpaidCount })}
                {b.oldestUnpaid &&
                  ` · ${t('finance.since', { date: formatDatePL(b.oldestUnpaid) })}`}
              </span>
            </span>
          )}
          {b.creditGr > 0 && (
            <span className="text-sm font-medium text-accent-text tabular">
              {t('finance.hasCredit', { amount: formatPLN(b.creditGr) })}
            </span>
          )}
          <span className="flex gap-2">
            {b.debtGr > 0 && (
              <Button onClick={() => onPanel({ kind: 'pay', studentId: b.studentId })}>
                {t('finance.pay')}
              </Button>
            )}
            {b.creditGr > 0 && (
              <Button
                variant="ghost"
                onClick={() =>
                  onPanel({ kind: 'refund', studentId: b.studentId, creditGr: b.creditGr })
                }
              >
                {t('finance.refundAction')}
              </Button>
            )}
          </span>
        </div>
      ))}
    </Card>
  );
}
