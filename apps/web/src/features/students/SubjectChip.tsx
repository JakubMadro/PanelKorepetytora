import type { Subject } from '@panel/contracts';
import { formatPLN } from '@panel/domain';
import { useTranslation } from 'react-i18next';

/** Przedmiot z kolorem (kolor jest tylko dodatkiem, nazwa zawsze widoczna). */
export function SubjectChip({
  subject,
  rateGr,
}: {
  subject: Subject | undefined;
  rateGr?: number;
}) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-xs">
      <span
        aria-hidden
        className="size-2 rounded-full"
        style={{ backgroundColor: subject?.color ?? 'var(--color-muted)' }}
      />
      <span>{subject?.name ?? '–'}</span>
      {rateGr !== undefined && (
        <span className="text-muted tabular">
          {formatPLN(rateGr)}
          {t('students.perHour')}
        </span>
      )}
    </span>
  );
}
