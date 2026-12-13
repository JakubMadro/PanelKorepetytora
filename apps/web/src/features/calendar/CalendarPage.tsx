import plLocale from '@fullcalendar/core/locales/pl';
import type { DatesSetArg, EventClickArg, EventDropArg } from '@fullcalendar/core';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import luxonPlugin from '@fullcalendar/luxon3';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import type { EditScope, Lesson } from '@panel/contracts';
import { addDays, DEFAULT_TIME_ZONE, todayLocal, utcToLocal } from '@panel/domain';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SidePanel } from '@/components/ui/dialog';
import { ApiRequestError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useStudents, useSubjects } from '@/features/students/api';
import { useLessons, useUpdateLesson } from './api';
import { LessonDetails } from './LessonDetails';
import { LessonEvent } from './LessonEvent';
import { LessonForm } from './LessonForm';
import { CALENDAR_VIEWS, type CalendarView } from './views';

const FC_VIEW: Record<CalendarView, string> = {
  dzien: 'timeGridDay',
  tydzien: 'timeGridWeek',
  miesiac: 'dayGridMonth',
  lista: 'listWeek',
};
const VIEW_LABEL: Record<CalendarView, string> = {
  dzien: 'day',
  tydzien: 'week',
  miesiac: 'month',
  lista: 'list',
};

/** Godziny pracy z docs/ETAP2 (8–21), rozszerzane, gdy zajęcia wychodzą poza nie. */
export function visibleHours(lessons: Lesson[]): { min: string; max: string } {
  let min = '08:00';
  let max = '21:00';
  for (const l of lessons) {
    if (l.startTime < min) min = `${l.startTime.slice(0, 2)}:00`;
    if (l.endTime > max)
      max = `${String(Math.min(24, Number(l.endTime.slice(0, 2)) + 1)).padStart(2, '0')}:00`;
  }
  return { min, max };
}

type Panel =
  | { kind: 'create'; date: string; startTime: string }
  | { kind: 'details'; id: string }
  | { kind: 'edit'; id: string }
  | null;

interface PendingMove {
  lesson: Lesson;
  date: string;
  startTime: string;
  durationMinutes: number;
  revert: () => void;
  scope: EditScope | null;
  conflict: string | null;
}

export function CalendarPage() {
  const { t } = useTranslation();
  const search = useSearch({ from: '/app/kalendarz' });
  const navigate = useNavigate({ from: '/kalendarz' });
  const isPhone = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
  const view: CalendarView = search.widok ?? (isPhone ? 'lista' : 'tydzien');
  const date = search.data ?? todayLocal();
  const ref = useRef<FullCalendar>(null);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [title, setTitle] = useState('');
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [move, setMove] = useState<PendingMove | null>(null);

  const lessons = useLessons(range?.from ?? null, range?.to ?? null);
  const students = useStudents('all');
  const subjects = useSubjects();
  const update = useUpdateLesson();
  const studentById = useMemo(
    () => new Map((students.data ?? []).map((s) => [s.id, s])),
    [students.data],
  );
  const subjectById = useMemo(
    () => new Map((subjects.data ?? []).map((s) => [s.id, s])),
    [subjects.data],
  );
  const lessonById = useMemo(
    () => new Map((lessons.data ?? []).map((l) => [l.id, l])),
    [lessons.data],
  );
  const hours = visibleHours(lessons.data ?? []);

  // Adres URL steruje kalendarzem (zakładki, przycisk Wstecz).
  useEffect(() => {
    const api = ref.current?.getApi();
    if (!api) return;
    if (api.view.type !== FC_VIEW[view]) api.changeView(FC_VIEW[view], date);
    else api.gotoDate(date);
  }, [view, date]);

  const go = (next: { widok?: CalendarView; data?: string }) =>
    void navigate({
      search: (s) => ({ ...s, widok: next.widok ?? view, data: next.data ?? date }),
    });

  const step = (dir: 1 | -1) => {
    const days = view === 'dzien' ? 1 : view === 'miesiac' ? 0 : 7;
    if (days) go({ data: addDays(date, dir * days) });
    else {
      const [y, m] = date.split('-').map(Number) as [number, number];
      const d = new Date(Date.UTC(y, m - 1 + dir, 1));
      go({ data: d.toISOString().slice(0, 10) });
    }
  };

  const onDatesSet = (arg: DatesSetArg) => {
    setTitle(arg.view.title);
    const from = utcToLocal(arg.start).date;
    const to = addDays(utcToLocal(arg.end).date, -1);
    setRange((r) => (r?.from === from && r.to === to ? r : { from, to }));
  };

  const onDateClick = (arg: DateClickArg) => {
    const local = utcToLocal(arg.date);
    setPanel({
      kind: 'create',
      date: local.date,
      startTime: arg.allDay ? '16:00' : local.time,
    });
  };

  const onEventClick = (arg: EventClickArg) => {
    arg.jsEvent.preventDefault();
    setPanel({ kind: 'details', id: arg.event.id });
  };

  const startMove = (arg: EventDropArg | EventResizeDoneArg) => {
    const lesson = lessonById.get(arg.event.id);
    if (!lesson || !arg.event.start || !arg.event.end) return arg.revert();
    const start = utcToLocal(arg.event.start);
    const minutes = Math.round((arg.event.end.getTime() - arg.event.start.getTime()) / 60_000);
    const pending: PendingMove = {
      lesson,
      date: start.date,
      startTime: start.time,
      durationMinutes: minutes,
      revert: arg.revert,
      scope: lesson.seriesId ? null : 'one',
      conflict: null,
    };
    if (pending.scope) void saveMove(pending, false);
    else setMove(pending);
  };

  const saveMove = async (pending: PendingMove, ignoreConflicts: boolean) => {
    const l = pending.lesson;
    try {
      await update.mutateAsync({
        id: l.id,
        req: {
          version: l.version,
          scope: pending.scope ?? 'one',
          subjectId: l.subjectId,
          date: pending.date,
          startTime: pending.startTime,
          durationMinutes: pending.durationMinutes,
          priceOverrideGr: l.priceOverridden ? l.priceGr : null,
          notes: l.notes,
          ignoreConflicts,
        },
      });
      setMove(null);
      setNotice(t('calendar.saved'));
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'SCHEDULE_CONFLICT') {
        setMove({ ...pending, conflict: err.message });
        return;
      }
      pending.revert();
      setMove(null);
      setNotice(null);
      setError(err instanceof ApiRequestError ? err.message : t('errors.generic'));
    }
  };
  const [error, setError] = useState<string | null>(null);

  const cancelMove = () => {
    move?.revert();
    setMove(null);
  };

  const openLesson = panel && panel.kind !== 'create' ? lessonById.get(panel.id) : undefined;
  const done = (message: string) => {
    setPanel(null);
    setError(null);
    setNotice(message);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('calendar.title')}</h1>
        <Button
          variant="primary"
          onClick={() =>
            setPanel({
              kind: 'create',
              date: date < todayLocal() ? todayLocal() : date,
              startTime: '16:00',
            })
          }
        >
          <Plus size={16} aria-hidden />
          {t('calendar.add')}
        </Button>
      </div>
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {lessons.isError && <Alert tone="danger">{t('errors.generic')}</Alert>}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => go({ data: todayLocal() })}>{t('calendar.today')}</Button>
        <Button
          variant="ghost"
          className="size-10 px-0"
          aria-label={t('calendar.prev')}
          onClick={() => step(-1)}
        >
          <ChevronLeft size={18} aria-hidden />
        </Button>
        <Button
          variant="ghost"
          className="size-10 px-0"
          aria-label={t('calendar.next')}
          onClick={() => step(1)}
        >
          <ChevronRight size={18} aria-hidden />
        </Button>
        <h2
          className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold capitalize"
          aria-live="polite"
        >
          {title}
        </h2>
        <div
          role="group"
          aria-label={t('calendar.viewLabel')}
          className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5"
        >
          {CALENDAR_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === view}
              onClick={() => go({ widok: v })}
              className={cn(
                'min-h-9 rounded-md px-3 text-[13px] font-medium text-muted-2',
                v === view && 'bg-surface text-fg shadow-sm',
              )}
            >
              {t(`calendar.views.${VIEW_LABEL[v]}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface p-2 md:p-3">
        <FullCalendar
          ref={ref}
          plugins={[luxonPlugin, timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin]}
          timeZone={DEFAULT_TIME_ZONE}
          locale={plLocale}
          initialView={FC_VIEW[view]}
          initialDate={date}
          headerToolbar={false}
          height="auto"
          firstDay={1}
          allDaySlot={false}
          nowIndicator
          slotMinTime={hours.min}
          slotMaxTime={hours.max}
          slotDuration="00:30:00"
          snapDuration="00:15:00"
          scrollTime="15:00:00"
          eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
          slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
          dayMaxEvents={4}
          noEventsText={t('calendar.empty')}
          datesSet={onDatesSet}
          dateClick={onDateClick}
          eventClick={onEventClick}
          eventDrop={startMove}
          eventResize={startMove}
          events={(lessons.data ?? []).map((l) => ({
            id: l.id,
            start: l.startsAt,
            end: l.endsAt,
            title: studentById.get(l.studentId)?.firstName ?? '',
            classNames: ['lesson'],
            editable: l.status === 'planned' && !isPhone,
            // kolor kropki w widoku listy; kafelki rysuje LessonEvent
            borderColor: subjectById.get(l.subjectId)?.color,
          }))}
          eventContent={(arg) => {
            const l = lessonById.get(arg.event.id);
            if (!l) return null;
            const compact = arg.view.type.startsWith('list')
              ? 'list'
              : arg.view.type === 'dayGridMonth' || l.durationMinutes < 45;
            return (
              <LessonEvent
                lesson={l}
                student={studentById.get(l.studentId)}
                subject={subjectById.get(l.subjectId)}
                compact={compact}
              />
            );
          }}
        />
      </div>

      <SidePanel
        open={panel !== null}
        onOpenChange={(o) => !o && setPanel(null)}
        wide={panel?.kind !== 'details'}
        title={
          panel?.kind === 'create'
            ? t('calendar.addTitle')
            : panel?.kind === 'edit'
              ? t('calendar.editTitle')
              : t('calendar.detailsTitle')
        }
      >
        {panel?.kind === 'create' && (
          <LessonForm
            initial={{ date: panel.date, startTime: panel.startTime }}
            students={students.data ?? []}
            subjects={subjects.data ?? []}
            onDone={done}
          />
        )}
        {panel?.kind === 'edit' && openLesson && (
          <LessonForm
            lesson={openLesson}
            students={students.data ?? []}
            subjects={subjects.data ?? []}
            onDone={done}
          />
        )}
        {panel?.kind === 'details' && openLesson && (
          <LessonDetails
            lesson={openLesson}
            student={studentById.get(openLesson.studentId)}
            subject={subjectById.get(openLesson.subjectId)}
            now={new Date()}
            onEdit={() => setPanel({ kind: 'edit', id: openLesson.id })}
            onDone={done}
          />
        )}
      </SidePanel>

      <SidePanel
        open={move !== null}
        onOpenChange={(o) => !o && cancelMove()}
        title={move?.conflict ? t('calendar.moveConflictTitle') : t('calendar.moveScopeTitle')}
      >
        {move && !move.conflict && (
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              onClick={() => void saveMove({ ...move, scope: 'one' }, false)}
            >
              {t('calendar.scopeOne')}
            </Button>
            <Button onClick={() => void saveMove({ ...move, scope: 'following' }, false)}>
              {t('calendar.scopeFollowing')}
            </Button>
            <Button variant="ghost" onClick={cancelMove}>
              {t('calendar.cancel')}
            </Button>
          </div>
        )}
        {move?.conflict && (
          <div className="flex flex-col gap-3">
            <Alert tone="danger">{move.conflict}</Alert>
            <Button variant="primary" onClick={() => void saveMove(move, true)}>
              {t('calendar.ignoreConflicts')}
            </Button>
            <Button onClick={cancelMove}>{t('calendar.cancel')}</Button>
          </div>
        )}
      </SidePanel>
    </div>
  );
}
