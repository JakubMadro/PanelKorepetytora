import type { Charge, PaymentMethod, Student, Subject } from '@panel/contracts';
import { studentFullName } from '@panel/contracts';
import { byAccrual, formatDatePL, formatPLN } from '@panel/domain';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { SubjectChip } from '@/features/students/SubjectChip';

export const PAYMENT_METHODS: PaymentMethod[] = ['transfer', 'cash', 'blik', 'other'];

export function ChargeStatusBadge({ charge }: { charge: Charge }) {
  const { t } = useTranslation();
  if (charge.voidedAt) return <Badge>{t('finance.status.voided')}</Badge>;
  const tone = charge.status === 'paid' ? 'ok' : charge.status === 'partial' ? 'warn' : 'danger';
  return <Badge tone={tone}>{t(`finance.status.${charge.status}`)}</Badge>;
}

/** Za co jest należność: przedmiot zajęć i rodzaj albo opis należności ręcznej. */
export function ChargeWhat({ charge, subject }: { charge: Charge; subject: Subject | undefined }) {
  const { t } = useTranslation();
  if (charge.source === 'manual') return <span>{charge.description}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <SubjectChip subject={subject} />
      {charge.source !== 'lesson_completed' && (
        <span className="text-xs text-muted">{t(`finance.source.${charge.source}`)}</span>
      )}
    </span>
  );
}

/** Krótki opis tekstowy należności (np. w rozbiciu płatności). */
export function chargeText(
  charge: Charge | undefined,
  subject: Subject | undefined,
  t: (k: string) => string,
): string {
  if (!charge) return '–';
  const what =
    charge.source === 'manual'
      ? (charge.description ?? '')
      : `${subject?.name ?? t('finance.lesson')}${
          charge.source === 'lesson_completed' ? '' : ` (${t(`finance.source.${charge.source}`)})`
        }`;
  return `${formatDatePL(charge.accrualDate)} · ${what}`;
}

export const openCharges = (charges: Charge[] | undefined) =>
  (charges ?? []).filter((c) => !c.voidedAt && c.paidGr < c.amountGr).sort(byAccrual);

export const studentName = (s: Student | undefined) => (s ? studentFullName(s) : '–');

export function Money({ gr, className }: { gr: number; className?: string }) {
  return <span className={`tabular whitespace-nowrap ${className ?? ''}`}>{formatPLN(gr)}</span>;
}

/** Kwota w groszach jako tekst do pola (np. 150,5 zł → „150,50”). */
export const grToInput = (gr: number) => (gr / 100).toFixed(2).replace('.', ',');
