import { studentFullName, type DataExport } from '@panel/contracts';
import { formatDatePL, formatPLN, grToZl, toCsv } from '@panel/domain';
import type { TFunction } from 'i18next';

export type CsvKind = 'students' | 'lessons' | 'payments' | 'charges';
export const CSV_KINDS: CsvKind[] = ['students', 'lessons', 'payments', 'charges'];

const FILE: Record<CsvKind, string> = {
  students: 'uczniowie',
  lessons: 'zajecia',
  payments: 'platnosci',
  charges: 'naleznosci',
};

export const csvFileName = (kind: CsvKind, today: string) => `${FILE[kind]}-${today}.csv`;

const date = (iso: string | null) => (iso ? formatDatePL(iso.slice(0, 10)) : '');

/** Pliki CSV z pełnej kopii (do Excela: średnik, przecinek dziesiętny, daty DD.MM.RRRR). */
export function exportCsv(data: DataExport, kind: CsvKind, t: TFunction): string {
  const studentById = new Map(data.students.map((s) => [s.id, s]));
  const subject = new Map(data.subjects.map((s) => [s.id, s.name]));
  const who = (id: string) => {
    const s = studentById.get(id);
    return s ? studentFullName(s) : '';
  };
  const c = (key: string) => t(`dataExport.columns.${key}`);

  switch (kind) {
    case 'students':
      return toCsv([
        ['firstName', 'lastName', 'phone', 'email', 'rates', 'startDate', 'status', 'notes'].map(c),
        ...data.students.map((s) => [
          s.firstName,
          s.lastName,
          s.phone,
          s.email,
          s.subjectRates
            .map((r) => `${subject.get(r.subjectId) ?? ''} ${formatPLN(r.hourlyRateGr)}/h`)
            .join(', '),
          date(s.startDate),
          t(
            `students.statuses.${s.anonymizedAt ? 'anonymized' : s.archivedAt ? 'archived' : s.status}`,
          ),
          s.notes,
        ]),
      ]);
    case 'lessons':
      return toCsv([
        [
          'date',
          'from',
          'to',
          'student',
          'subject',
          'minutes',
          'priceZl',
          'status',
          'statusNote',
          'notes',
        ].map(c),
        ...data.lessons.map((l) => [
          date(l.date),
          l.startTime,
          l.endTime,
          who(l.studentId),
          subject.get(l.subjectId) ?? '',
          l.durationMinutes,
          grToZl(l.priceGr),
          t(`calendar.statuses.${l.status}`),
          l.statusNote,
          l.notes,
        ]),
      ]);
    case 'payments':
      return toCsv([
        [
          'receivedOn',
          'student',
          'amountZl',
          'method',
          'allocatedZl',
          'prepaidZl',
          'refundedZl',
          'note',
          'voidedAt',
        ].map(c),
        ...data.payments.map((p) => [
          date(p.receivedOn),
          who(p.studentId),
          grToZl(p.amountGr),
          t(`finance.methods.${p.method}`),
          grToZl(p.allocations.reduce((s, a) => s + a.amountGr, 0)),
          grToZl(p.unallocatedGr),
          grToZl(p.refundedGr),
          p.note,
          date(p.voidedAt),
        ]),
      ]);
    case 'charges':
      return toCsv([
        [
          'accrualDate',
          'student',
          'subject',
          'source',
          'amountZl',
          'paidZl',
          'status',
          'voidedAt',
        ].map(c),
        ...data.charges.map((ch) => [
          date(ch.accrualDate),
          who(ch.studentId),
          ch.subjectId ? (subject.get(ch.subjectId) ?? '') : '',
          ch.description ?? t(`finance.source.${ch.source}`),
          grToZl(ch.amountGr),
          grToZl(ch.voidedAt ? 0 : ch.paidGr),
          ch.voidedAt ? t('finance.status.voided') : t(`finance.status.${ch.status}`),
          date(ch.voidedAt),
        ]),
      ]);
  }
}
