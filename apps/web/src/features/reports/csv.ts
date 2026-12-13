import type { TFunction } from 'i18next';
import { grToZl, toCsv, type ReportView } from '@panel/domain';

/** Plik CSV z danymi widocznymi w raporcie (miesiące, przedmioty, uczniowie). */
export function reportCsv(
  r: ReportView,
  names: {
    subject: (id: string | null) => string;
    student: (id: string) => string;
    month: (m: number) => string;
  },
  t: TFunction,
): string {
  const measure = t(`reports.measures.${r.measure}`);
  const hours = (min: number) => Math.round((min / 60) * 100) / 100;
  return toCsv([
    [t('reports.csv.title', { year: r.year, measure })],
    ...(r.month ? [[t('reports.csv.month', { month: names.month(r.month) })]] : []),
    [],
    [
      t('charts.month'),
      `${measure} ${r.year} (zł)`,
      `${measure} ${r.year - 1} (zł)`,
      t('reports.hours'),
    ],
    ...r.months.map((m) => [
      names.month(m.month),
      grToZl(m.amountGr),
      grToZl(m.prevAmountGr),
      hours(m.minutes),
    ]),
    [],
    [
      t('reports.subject'),
      `${t('reports.measures.accrued')} (zł)`,
      t('reports.hours'),
      t('reports.share'),
    ],
    ...r.bySubject.map((s) => [
      names.subject(s.subjectId),
      grToZl(s.amountGr),
      hours(s.minutes),
      Math.round(s.share * 1000) / 10,
    ]),
    [],
    [t('reports.student'), `${measure} (zł)`, t('reports.hours')],
    ...r.byStudent.map((s) => [names.student(s.studentId), grToZl(s.amountGr), hours(s.minutes)]),
  ]);
}

export function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
