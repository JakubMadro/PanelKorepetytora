import { studentFullName, type Lesson, type Student, type Subject } from '@panel/contracts';
import { formatPLN } from '@panel/domain';
import { Check, Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/** Kafelek zajęć: kolor przedmiotu, status zawsze także słowem/ikoną, nie tylko kolorem. */
export function LessonEvent({
  lesson,
  student,
  subject,
  compact,
}: {
  lesson: Lesson;
  student: Student | undefined;
  subject: Subject | undefined;
  compact: boolean | 'list';
}) {
  const { t } = useTranslation();
  const color = subject?.color ?? '#71717a';
  const cancelled = lesson.status === 'cancelled';
  const name = student ? studentFullName(student) : '–';
  if (compact === 'list') {
    // Widok listy sam pokazuje godzinę i kolor; tu tylko kto, co i status/cena.
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
        {lesson.seriesId && <Repeat size={12} aria-hidden className="text-muted" />}
        <span className={cn('font-semibold', cancelled && 'line-through')}>{name}</span>
        <span className="text-muted-2">{subject?.name}</span>
        <span className="text-muted tabular">
          {lesson.status === 'planned'
            ? formatPLN(lesson.priceGr)
            : t(`calendar.statuses.${lesson.status}`)}
        </span>
      </div>
    );
  }
  return (
    <div
      className={cn(
        'flex h-full w-full min-w-0 flex-col overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-[12px] leading-tight',
        // status widać po obramowaniu, przekreśleniu i opisie; bez przygaszania (kontrast tekstu)
        cancelled && 'border border-dashed border-muted',
        lesson.status === 'no_show' && 'border border-dotted border-muted',
      )}
      style={{
        borderLeftColor: color,
        borderLeftStyle: 'solid',
        background: `color-mix(in srgb, ${color} ${cancelled ? 6 : 14}%, var(--surface))`,
      }}
      title={`${name} · ${subject?.name ?? ''} · ${lesson.startTime}–${lesson.endTime} · ${t(`calendar.statuses.${lesson.status}`)}`}
    >
      <div className="flex min-w-0 items-center gap-1">
        {lesson.status === 'completed' && <Check size={12} aria-hidden className="shrink-0" />}
        {lesson.seriesId && <Repeat size={11} aria-hidden className="shrink-0 text-muted" />}
        <span className={cn('truncate font-semibold', cancelled && 'line-through')}>{name}</span>
      </div>
      {!compact && (
        <span className="truncate text-muted-2 tabular">
          {lesson.startTime}–{lesson.endTime} · {subject?.name}
        </span>
      )}
      {!compact && lesson.status !== 'planned' && (
        <span className="truncate text-[11px] text-muted-2">
          {t(`calendar.statuses.${lesson.status}`)}
        </span>
      )}
      {!compact && lesson.status === 'planned' && (
        <span className="truncate text-[11px] text-muted-2 tabular">
          {formatPLN(lesson.priceGr)}
        </span>
      )}
    </div>
  );
}
