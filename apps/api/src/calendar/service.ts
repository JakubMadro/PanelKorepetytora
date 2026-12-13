import type {
  Billing,
  EditScope,
  Lesson,
  LessonCheckResult,
  LessonStatus,
  Repeat,
  ScheduleConflict,
  Series,
} from '@panel/contracts';
import {
  addDays,
  isoWeekday,
  lessonPrice,
  localToUtc,
  newId,
  occurrencesBetween,
  overlaps,
  todayLocal,
  toRRule,
  utcToLocal,
  formatDatePL,
  type WeeklyRule,
} from '@panel/domain';
import { ConflictError } from '../data/authTypes';
import { MAX_BATCH_OPS, type BatchOp, type TenantDoc, type TenantStore } from '../data/tenantStore';
import { HttpError, notFound } from '../http/errors';
import type { FinanceService } from '../finance/service';
import type { StudentDoc, StudentsService } from '../students/service';

export interface LessonDoc extends TenantDoc, Omit<Lesson, 'version'> {
  type: 'lesson';
  /** Data wystąpienia w serii (klucz idempotencji razem z seriesId). */
  occurrenceDate: string | null;
}

export interface SeriesDoc extends TenantDoc, Omit<Series, 'rrule'> {
  type: 'series';
  /** Stawka z chwili ostatniej zmiany (gdy przedmiot zniknie z listy ucznia). */
  hourlyRateGr: number;
  notes: string | null;
}

export interface LessonFields {
  subjectId: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  priceOverrideGr: number | null;
  notes: string | null;
}

export interface CalendarDeps {
  store: TenantStore;
  students: StudentsService;
  now?: () => Date;
  /** Na ile tygodni do przodu zapisujemy wystąpienia serii (docs/ETAP1, 7.1). */
  horizonWeeks?: number;
}

/** Najdalej, dokąd dogenerowujemy serie na żądanie (ochrona przed ogromnymi zapisami). */
const MAX_GENERATE_DAYS = 2 * 366;
const BUSY: LessonStatus[] = ['planned', 'completed'];

const conflictError = () =>
  new HttpError('CONFLICT', 'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.');

function version(doc: TenantDoc): string {
  if (!doc._etag) throw new Error('Dokument bez ETag');
  return doc._etag;
}

export function toLesson(d: LessonDoc): Lesson {
  return {
    id: d.id,
    studentId: d.studentId,
    subjectId: d.subjectId,
    seriesId: d.seriesId,
    date: d.date,
    startTime: d.startTime,
    endTime: d.endTime,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    durationMinutes: d.durationMinutes,
    hourlyRateGr: d.hourlyRateGr,
    priceGr: d.priceGr,
    priceOverridden: d.priceOverridden,
    status: d.status,
    billing: d.billing,
    cancelledBy: d.cancelledBy,
    statusNote: d.statusNote,
    detached: d.detached,
    notes: d.notes,
    chargeId: d.chargeId ?? null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    version: version(d),
  };
}

export function seriesRule(
  s: Pick<SeriesDoc, 'interval' | 'weekdays' | 'startDate' | 'until' | 'count'>,
): WeeklyRule {
  return {
    interval: s.interval,
    weekdays: s.weekdays,
    startDate: s.startDate,
    until: s.until,
    count: s.count,
  };
}

export function toSeries(d: SeriesDoc): Series {
  return {
    id: d.id,
    studentId: d.studentId,
    subjectId: d.subjectId,
    interval: d.interval,
    weekdays: d.weekdays,
    startDate: d.startDate,
    until: d.until,
    count: d.count,
    rrule: toRRule(seriesRule(d)),
    startTime: d.startTime,
    durationMinutes: d.durationMinutes,
    priceOverrideGr: d.priceOverrideGr,
    generatedUntil: d.generatedUntil,
  };
}

/** Termin zajęć w czasie lokalnym i UTC. Zajęcia muszą skończyć się tego samego dnia. */
export function timing(date: string, startTime: string, durationMinutes: number) {
  const start = localToUtc(date, startTime);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const local = utcToLocal(end);
  if (local.date !== date) {
    throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
      durationMinutes: 'Zajęcia muszą skończyć się tego samego dnia.',
    });
  }
  return {
    date,
    startTime,
    endTime: local.time,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    durationMinutes,
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Zamiana dnia tygodnia przy przesunięciu „tych i następnych” zajęć na inny dzień. */
export function shiftWeekdays(weekdays: number[], fromDate: string, toDate: string): number[] {
  const from = isoWeekday(fromDate);
  const to = isoWeekday(toDate);
  if (from === to) return weekdays;
  return [...new Set(weekdays.map((d) => (d === from ? to : d)))].sort();
}

export class CalendarService {
  private readonly store: TenantStore;
  private readonly students: StudentsService;
  private readonly now: () => Date;
  private readonly horizonDays: number;
  /** Rozliczenia: zmiana statusu tworzy albo unieważnia należność w tej samej transakcji. */
  finance: FinanceService | null = null;

  constructor(deps: CalendarDeps) {
    this.store = deps.store;
    this.students = deps.students;
    this.now = deps.now ?? (() => new Date());
    this.horizonDays = (deps.horizonWeeks ?? 12) * 7;
  }

  private today() {
    return todayLocal(this.now());
  }

  // --- Uczeń, stawka, cena ---

  /** Uczeń musi być aktywny (nie w archiwum), a przedmiot na jego liście i niezarchiwizowany. */
  private async rateFor(tenantId: string, studentId: string, subjectId: string, current?: string) {
    let student: StudentDoc;
    try {
      student = await this.students.getStudent(tenantId, studentId);
    } catch {
      throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
        studentId: 'Wybierz ucznia z listy.',
      });
    }
    if (student.archivedAt) {
      throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
        studentId: 'Uczeń jest w archiwum. Przywróć go, żeby planować zajęcia.',
      });
    }
    const rate = student.subjectRates.find((r) => r.subjectId === subjectId);
    const subjects = await this.students.listSubjects(tenantId);
    const subject = subjects.find((s) => s.id === subjectId);
    if (!rate || !subject || (subject.archived && subjectId !== current)) {
      throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
        subjectId: 'Ten uczeń nie ma stawki dla wybranego przedmiotu. Dodaj ją w profilu ucznia.',
      });
    }
    return { student, hourlyRateGr: rate.hourlyRateGr };
  }

  private price(hourlyRateGr: number, minutes: number, override: number | null) {
    return override ?? lessonPrice(hourlyRateGr, minutes);
  }

  // --- Serie: dogenerowanie wystąpień ---

  private lastDate(series: SeriesDoc): string | null {
    if (series.count != null) {
      return occurrencesBetween(seriesRule(series), series.startDate, '9999-12-31').at(-1) ?? null;
    }
    return series.until;
  }

  private newLessonDoc(
    tenantId: string,
    fields: LessonFields & { studentId: string; hourlyRateGr: number },
    extra: { seriesId: string | null; occurrenceDate: string | null },
  ): LessonDoc {
    const now = this.now().toISOString();
    return {
      id: newId(),
      tenantId,
      type: 'lesson',
      studentId: fields.studentId,
      subjectId: fields.subjectId,
      seriesId: extra.seriesId,
      occurrenceDate: extra.occurrenceDate,
      ...timing(fields.date, fields.startTime, fields.durationMinutes),
      hourlyRateGr: fields.hourlyRateGr,
      priceGr: this.price(fields.hourlyRateGr, fields.durationMinutes, fields.priceOverrideGr),
      priceOverridden: fields.priceOverrideGr !== null,
      status: 'planned',
      billing: null,
      cancelledBy: null,
      statusNote: null,
      detached: false,
      notes: fields.notes,
      chargeId: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  /** Wystąpienia serii w przedziale, z pominięciem dat, które już mają zajęcia tej serii. */
  private async seriesLessons(tenantId: string, series: SeriesDoc, from: string, to: string) {
    if (from > to) return [];
    const existing = await this.store.list<LessonDoc>(tenantId, 'lesson', [
      { field: 'seriesId', op: '=', value: series.id },
      { field: 'date', op: '>=', value: from },
    ]);
    const taken = new Set(existing.map((l) => l.occurrenceDate));
    let rate = series.hourlyRateGr;
    try {
      const student = await this.students.getStudent(tenantId, series.studentId);
      if (student.archivedAt) return []; // archiwum zatrzymuje nowe zajęcia z serii
      rate =
        student.subjectRates.find((r) => r.subjectId === series.subjectId)?.hourlyRateGr ?? rate;
    } catch {
      return [];
    }
    return occurrencesBetween(seriesRule(series), from, to)
      .filter((date) => !taken.has(date))
      .map((date) =>
        this.newLessonDoc(
          tenantId,
          {
            studentId: series.studentId,
            subjectId: series.subjectId,
            date,
            startTime: series.startTime,
            durationMinutes: series.durationMinutes,
            priceOverrideGr: series.priceOverrideGr,
            notes: series.notes,
            hourlyRateGr: rate,
          },
          { seriesId: series.id, occurrenceDate: date },
        ),
      );
  }

  /**
   * Leniwe przedłużanie horyzontu (SWA Free nie ma timerów): przed odczytem zakresu dopisujemy
   * brakujące wystąpienia serii. Zapis serii z kontrolą ETag w tej samej transakcji co zajęcia
   * sprawia, że dwa równoległe żądania nie utworzą duplikatów.
   */
  async ensureGenerated(tenantId: string, upTo: string): Promise<void> {
    const target = [upTo, addDays(this.today(), this.horizonDays)].sort()[1]!;
    const cap = addDays(this.today(), MAX_GENERATE_DAYS);
    const until = target > cap ? cap : target;
    const pending = await this.store.list<SeriesDoc>(tenantId, 'series', [
      { field: 'generatedUntil', op: '<', value: until },
    ]);
    for (const s of pending) await this.extendSeries(tenantId, s, until);
  }

  private async extendSeries(tenantId: string, initial: SeriesDoc, until: string) {
    let series: SeriesDoc | null = initial;
    for (let attempt = 0; series && attempt < 20; attempt++) {
      const last = this.lastDate(series);
      const end = last && last < until ? last : until;
      if (series.generatedUntil >= end) {
        if (series.generatedUntil < until && last && last <= series.generatedUntil) {
          // seria zakończona: oznaczamy, żeby nie sprawdzać jej przy każdym odczycie
          await this.tryBatch(tenantId, [
            {
              kind: 'replace',
              doc: this.strip({ ...series, generatedUntil: until }),
              etag: version(series),
            },
          ]);
        }
        return;
      }
      const lessons = await this.seriesLessons(
        tenantId,
        series,
        addDays(series.generatedUntil, 1),
        end,
      );
      const part = lessons.slice(0, MAX_BATCH_OPS - 1);
      const reached = part.length < lessons.length ? part.at(-1)!.date : end;
      await this.tryBatch(tenantId, [
        {
          kind: 'replace',
          doc: this.strip({
            ...series,
            generatedUntil: reached,
            updatedAt: this.now().toISOString(),
          }),
          etag: version(series),
        },
        ...part.map((doc): BatchOp => ({ kind: 'create', doc })),
      ]);
      series = await this.store.get<SeriesDoc>(tenantId, 'series', series.id);
    }
  }

  /** Transakcja, w której konflikt oznacza, że ktoś inny zrobił to samo (bezpieczne pominięcie). */
  private async tryBatch(tenantId: string, ops: BatchOp[]) {
    try {
      await this.store.batch(tenantId, ops);
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
    }
  }

  private strip<T extends TenantDoc>(doc: T): T {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(doc)) if (!k.startsWith('_')) out[k] = v;
    return out as T;
  }

  /** Transakcje w porcjach po 100 operacji; konflikt wersji → komunikat dla użytkownika. */
  private async commit(tenantId: string, ops: BatchOp[]) {
    try {
      for (const part of chunk(ops, MAX_BATCH_OPS)) await this.store.batch(tenantId, part);
    } catch (err) {
      if (err instanceof ConflictError) throw conflictError();
      throw err;
    }
  }

  // --- Odczyt ---

  async listLessons(
    tenantId: string,
    from: string,
    to: string,
    studentId?: string,
  ): Promise<LessonDoc[]> {
    await this.ensureGenerated(tenantId, to);
    const lessons = await this.store.list<LessonDoc>(tenantId, 'lesson', [
      { field: 'date', op: '>=', value: from },
      { field: 'date', op: '<=', value: to },
      ...(studentId ? [{ field: 'studentId', op: '=' as const, value: studentId }] : []),
    ]);
    return lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async getLesson(tenantId: string, id: string): Promise<LessonDoc> {
    const lesson = await this.store.get<LessonDoc>(tenantId, 'lesson', id);
    if (!lesson) throw notFound('Zajęcia');
    return lesson;
  }

  async getSeries(tenantId: string, id: string): Promise<SeriesDoc> {
    const series = await this.store.get<SeriesDoc>(tenantId, 'series', id);
    if (!series) throw notFound('Seria zajęć');
    return series;
  }

  // --- Konflikty ---

  private async conflicts(
    tenantId: string,
    slots: { date: string; startsAt: string; endsAt: string }[],
    ignore: (l: LessonDoc) => boolean,
  ): Promise<ScheduleConflict[]> {
    if (slots.length === 0) return [];
    const dates = slots.map((s) => s.date).sort();
    const existing = (await this.listLessons(tenantId, dates[0]!, dates.at(-1)!)).filter(
      (l) => BUSY.includes(l.status) && !ignore(l),
    );
    const byDate = new Map<string, LessonDoc[]>();
    for (const l of existing) byDate.set(l.date, [...(byDate.get(l.date) ?? []), l]);
    const found = new Map<string, ScheduleConflict>();
    for (const slot of slots) {
      for (const l of byDate.get(slot.date) ?? []) {
        if (overlaps(slot.startsAt, slot.endsAt, l.startsAt, l.endsAt)) {
          found.set(l.id, {
            lessonId: l.id,
            studentId: l.studentId,
            date: l.date,
            startTime: l.startTime,
            endTime: l.endTime,
          });
        }
      }
    }
    return [...found.values()].sort((a, b) =>
      `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`),
    );
  }

  private async describeConflicts(tenantId: string, conflicts: ScheduleConflict[]) {
    const students = await this.students.listStudents(tenantId, 'all');
    const names = new Map(students.map((s) => [s.id, [s.firstName, s.lastName].join(' ').trim()]));
    const list = conflicts
      .slice(0, 5)
      .map(
        (c) =>
          `${names.get(c.studentId) ?? 'uczeń'} ${formatDatePL(c.date)} ${c.startTime}–${c.endTime}`,
      )
      .join(', ');
    const more = conflicts.length > 5 ? ` i ${conflicts.length - 5} innych` : '';
    return new HttpError('SCHEDULE_CONFLICT', `Termin koliduje z zajęciami: ${list}${more}.`);
  }

  // --- Plan zajęć (pojedyncze albo seria) ---

  private ruleFrom(
    date: string,
    repeat: Repeat,
  ): WeeklyRule & { until: string | null; count: number | null } {
    return {
      interval: repeat.interval,
      weekdays: repeat.weekdays,
      startDate: date,
      until: repeat.end.type === 'until' ? repeat.end.until : null,
      count: repeat.end.type === 'count' ? repeat.end.count : null,
    };
  }

  private planDates(date: string, repeat: Repeat | null) {
    if (!repeat) return { dates: [date], totalCount: 1, generatedUntil: date };
    const rule = this.ruleFrom(date, repeat);
    const horizon = addDays(this.today() > date ? this.today() : date, this.horizonDays);
    const dates = occurrencesBetween(rule, date, horizon);
    const totalCount =
      rule.count ?? (rule.until ? occurrencesBetween(rule, date, rule.until).length : null);
    if (totalCount === 0 || dates.length === 0) {
      throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
        'repeat.weekdays': 'W wybranym okresie nie wypadają żadne zajęcia.',
      });
    }
    return { dates, totalCount, generatedUntil: horizon };
  }

  async check(
    tenantId: string,
    req: LessonFields & {
      studentId: string;
      repeat: Repeat | null;
      lessonId: string | null;
      scope: EditScope;
    },
  ): Promise<LessonCheckResult> {
    const editing = req.lessonId ? await this.getLesson(tenantId, req.lessonId) : null;
    const { hourlyRateGr } = await this.rateFor(
      tenantId,
      req.studentId,
      req.subjectId,
      editing?.subjectId,
    );
    let plan: { dates: string[]; totalCount: number | null };
    if (editing?.seriesId && req.scope === 'following') {
      const series = await this.getSeries(tenantId, editing.seriesId);
      plan = this.planDates(req.date, this.followingRepeat(series, editing, req.date));
    } else {
      plan = this.planDates(req.date, editing ? null : req.repeat);
    }
    const slots = plan.dates.map((d) => timing(d, req.startTime, req.durationMinutes));
    const conflicts = await this.conflicts(tenantId, slots, (l) =>
      this.isReplaced(l, editing, req.scope),
    );
    return {
      hourlyRateGr,
      priceGr: this.price(hourlyRateGr, req.durationMinutes, req.priceOverrideGr),
      dates: plan.dates,
      totalCount: plan.totalCount,
      conflicts,
    };
  }

  /** Zajęcia, które edycja i tak zastąpi, nie są dla niej konfliktem. */
  private isReplaced(l: LessonDoc, editing: LessonDoc | null, scope: EditScope) {
    if (!editing) return false;
    if (l.id === editing.id) return true;
    return (
      scope === 'following' &&
      editing.seriesId !== null &&
      l.seriesId === editing.seriesId &&
      l.date >= editing.date &&
      l.status === 'planned'
    );
  }

  async create(
    tenantId: string,
    req: LessonFields & { studentId: string; repeat: Repeat | null; ignoreConflicts: boolean },
  ): Promise<{ lessons: LessonDoc[]; series: SeriesDoc | null }> {
    const { hourlyRateGr } = await this.rateFor(tenantId, req.studentId, req.subjectId);
    const plan = this.planDates(req.date, req.repeat);
    const now = this.now().toISOString();
    const series: SeriesDoc | null = req.repeat
      ? {
          id: newId(),
          tenantId,
          type: 'series',
          studentId: req.studentId,
          subjectId: req.subjectId,
          ...this.ruleFrom(req.date, req.repeat),
          startTime: req.startTime,
          durationMinutes: req.durationMinutes,
          priceOverrideGr: req.priceOverrideGr,
          hourlyRateGr,
          notes: req.notes,
          generatedUntil: plan.generatedUntil,
          createdAt: now,
          updatedAt: now,
        }
      : null;
    const lessons = plan.dates.map((date) =>
      this.newLessonDoc(
        tenantId,
        { ...req, date, hourlyRateGr },
        { seriesId: series?.id ?? null, occurrenceDate: series ? date : null },
      ),
    );
    if (!req.ignoreConflicts) {
      const conflicts = await this.conflicts(tenantId, lessons, () => false);
      if (conflicts.length) throw await this.describeConflicts(tenantId, conflicts);
    }
    // Seria i jej zajęcia w jednej transakcji (12 tygodni to najwyżej 84 zajęcia).
    await this.commit(tenantId, [
      ...(series ? [{ kind: 'create', doc: series } as BatchOp] : []),
      ...lessons.map((doc): BatchOp => ({ kind: 'create', doc })),
    ]);
    const saved = series
      ? await this.store.list<LessonDoc>(tenantId, 'lesson', [
          { field: 'seriesId', op: '=', value: series.id },
        ])
      : [await this.getLesson(tenantId, lessons[0]!.id)];
    return {
      lessons: saved.sort((a, b) => a.date.localeCompare(b.date)),
      series: series ? await this.getSeries(tenantId, series.id) : null,
    };
  }

  // --- Edycja ---

  /** Reguła dla „tych i następnych”: od nowej daty, z pozostałą liczbą zajęć, jeśli seria ją ma. */
  private followingRepeat(series: SeriesDoc, lesson: LessonDoc, newDate: string): Repeat {
    const weekdays = shiftWeekdays(series.weekdays, lesson.occurrenceDate ?? lesson.date, newDate);
    if (series.count != null) {
      const before = occurrencesBetween(
        seriesRule(series),
        series.startDate,
        addDays(lesson.occurrenceDate ?? lesson.date, -1),
      ).length;
      return {
        interval: series.interval,
        weekdays,
        end: { type: 'count', count: Math.max(1, series.count - before) },
      };
    }
    return {
      interval: series.interval,
      weekdays,
      end: series.until ? { type: 'until', until: series.until } : { type: 'none' },
    };
  }

  private assertVersion(doc: TenantDoc, expected: string) {
    if (doc._etag !== expected) throw conflictError();
  }

  async update(
    tenantId: string,
    id: string,
    req: LessonFields & { version: string; scope: EditScope; ignoreConflicts: boolean },
  ): Promise<LessonDoc> {
    const lesson = await this.getLesson(tenantId, id);
    this.assertVersion(lesson, req.version);
    const onlyNotes =
      lesson.subjectId === req.subjectId &&
      lesson.date === req.date &&
      lesson.startTime === req.startTime &&
      lesson.durationMinutes === req.durationMinutes &&
      (lesson.priceOverridden ? lesson.priceGr : null) === req.priceOverrideGr;
    if (lesson.status !== 'planned' && !onlyNotes) {
      throw new HttpError(
        'BAD_REQUEST',
        'Termin i cenę można zmienić tylko w zaplanowanych zajęciach. Najpierw przywróć status „Zaplanowane”.',
      );
    }
    if (req.scope === 'following' && lesson.seriesId && lesson.status === 'planned') {
      return this.updateFollowing(tenantId, lesson, req);
    }
    const { hourlyRateGr } =
      req.subjectId === lesson.subjectId
        ? { hourlyRateGr: lesson.hourlyRateGr }
        : await this.rateFor(tenantId, lesson.studentId, req.subjectId, lesson.subjectId);
    const updated: LessonDoc = {
      ...lesson,
      subjectId: req.subjectId,
      ...timing(req.date, req.startTime, req.durationMinutes),
      hourlyRateGr,
      priceGr: this.price(hourlyRateGr, req.durationMinutes, req.priceOverrideGr),
      priceOverridden: req.priceOverrideGr !== null,
      detached: lesson.seriesId !== null && (lesson.detached || !onlyNotes),
      notes: req.notes,
      updatedAt: this.now().toISOString(),
    };
    if (!req.ignoreConflicts && !onlyNotes) {
      const conflicts = await this.conflicts(tenantId, [updated], (l) => l.id === lesson.id);
      if (conflicts.length) throw await this.describeConflicts(tenantId, conflicts);
    }
    await this.commit(tenantId, [{ kind: 'replace', doc: this.strip(updated), etag: req.version }]);
    return this.getLesson(tenantId, id);
  }

  /**
   * „Te i następne”: stara seria kończy się dzień przed tymi zajęciami, powstaje nowa z nowymi
   * ustawieniami. Zaplanowane wystąpienia od tej daty są zastępowane; zajęcia z innym statusem
   * zostają bez zmian (docs/ETAP1, 7.3).
   */
  private async updateFollowing(
    tenantId: string,
    lesson: LessonDoc,
    req: LessonFields & { ignoreConflicts: boolean },
  ): Promise<LessonDoc> {
    const initial = await this.getSeries(tenantId, lesson.seriesId!);
    const { hourlyRateGr } = await this.rateFor(
      tenantId,
      lesson.studentId,
      req.subjectId,
      initial.subjectId,
    );
    const repeat = this.followingRepeat(initial, lesson, req.date);
    const plan = this.planDates(req.date, repeat);
    const now = this.now().toISOString();
    const next: SeriesDoc = {
      ...this.strip(initial),
      id: newId(),
      subjectId: req.subjectId,
      ...this.ruleFrom(req.date, repeat),
      startTime: req.startTime,
      durationMinutes: req.durationMinutes,
      priceOverrideGr: req.priceOverrideGr,
      hourlyRateGr,
      notes: req.notes,
      generatedUntil: plan.generatedUntil,
      createdAt: now,
      updatedAt: now,
    };
    const fromDate = lesson.occurrenceDate ?? lesson.date;
    // Najpierw dogenerowujemy starą serię w całym zakresie nowej, żeby nic z niej nie zostało.
    await this.ensureGenerated(tenantId, plan.dates.at(-1)!);
    const series = await this.getSeries(tenantId, initial.id);
    const replaced = (
      await this.store.list<LessonDoc>(tenantId, 'lesson', [
        { field: 'seriesId', op: '=', value: series.id },
        { field: 'date', op: '>=', value: lesson.date < fromDate ? lesson.date : fromDate },
      ])
    ).filter((l) => l.status === 'planned' && (l.id === lesson.id || !l.detached));
    const created = plan.dates.map((date) =>
      this.newLessonDoc(
        tenantId,
        { ...req, studentId: lesson.studentId, date, hourlyRateGr },
        { seriesId: next.id, occurrenceDate: date },
      ),
    );
    if (!req.ignoreConflicts) {
      const ids = new Set(replaced.map((l) => l.id));
      const conflicts = await this.conflicts(tenantId, created, (l) => ids.has(l.id));
      if (conflicts.length) throw await this.describeConflicts(tenantId, conflicts);
    }
    await this.commit(tenantId, [
      {
        kind: 'replace',
        doc: this.strip({ ...series, ...this.endBefore(series, fromDate), updatedAt: now }),
        etag: version(series),
      },
      ...replaced.map((l): BatchOp => ({ kind: 'delete', id: l.id, etag: version(l) })),
    ]);
    await this.commit(tenantId, [
      { kind: 'create', doc: next },
      ...created.map((doc): BatchOp => ({ kind: 'create', doc })),
    ]);
    const first = created.find((l) => l.date === req.date) ?? created[0]!;
    return this.getLesson(tenantId, first.id);
  }

  /** Koniec serii dzień przed podaną datą (liczba zajęć zamieniana na datę końcową). */
  private endBefore(series: SeriesDoc, date: string) {
    const until = addDays(date, -1);
    return {
      until: series.until && series.until < until ? series.until : until,
      count: null,
      generatedUntil: series.generatedUntil > until ? series.generatedUntil : until,
    };
  }

  async remove(tenantId: string, id: string, expectedVersion: string, scope: EditScope) {
    const lesson = await this.getLesson(tenantId, id);
    this.assertVersion(lesson, expectedVersion);
    if (lesson.status !== 'planned') {
      throw new HttpError(
        'BAD_REQUEST',
        'Usunąć można tylko zaplanowane zajęcia. Odbyte lub odwołane zostają w historii.',
      );
    }
    if (scope === 'one' || !lesson.seriesId) {
      await this.commit(tenantId, [{ kind: 'delete', id, etag: expectedVersion }]);
      return { deleted: 1 };
    }
    const series = await this.getSeries(tenantId, lesson.seriesId);
    const fromDate = lesson.occurrenceDate ?? lesson.date;
    const toDelete = (
      await this.store.list<LessonDoc>(tenantId, 'lesson', [
        { field: 'seriesId', op: '=', value: series.id },
        { field: 'date', op: '>=', value: lesson.date < fromDate ? lesson.date : fromDate },
      ])
    ).filter((l) => l.status === 'planned');
    await this.commit(tenantId, [
      {
        kind: 'replace',
        doc: this.strip({
          ...series,
          ...this.endBefore(series, fromDate),
          updatedAt: this.now().toISOString(),
        }),
        etag: version(series),
      },
      ...toDelete.map((l): BatchOp => ({ kind: 'delete', id: l.id, etag: version(l) })),
    ]);
    return { deleted: toDelete.length };
  }

  // --- Status ---

  async setStatus(
    tenantId: string,
    id: string,
    req: {
      version: string;
      status: LessonStatus;
      billing: Billing | null;
      cancelledBy: 'student' | 'tutor' | null;
      statusNote: string | null;
    },
  ): Promise<LessonDoc> {
    const lesson = await this.getLesson(tenantId, id);
    this.assertVersion(lesson, req.version);
    const started = lesson.startsAt <= this.now().toISOString();
    if ((req.status === 'completed' || req.status === 'no_show') && !started) {
      throw new HttpError(
        'BAD_REQUEST',
        'Tych zajęć jeszcze nie było. Jako przeprowadzone lub niezrealizowane można oznaczyć tylko zajęcia, które już się zaczęły.',
      );
    }
    const decides = req.status === 'cancelled' || req.status === 'no_show';
    const updated: LessonDoc = {
      ...lesson,
      status: req.status,
      billing: decides ? req.billing : null,
      cancelledBy: req.status === 'cancelled' ? req.cancelledBy : null,
      statusNote: req.status === 'planned' ? null : req.statusNote,
      // zmiana statusu wystąpienia serii nie odłącza go (seria i tak nie zmienia przeszłych zajęć)
      updatedAt: this.now().toISOString(),
    };
    const ops: BatchOp[] = [];
    if (this.finance) {
      // docs/ETAP1, 6.2: stara należność unieważniona (wpłaty wracają do przedpłaty),
      // nowa powstaje tylko dla zajęć płatnych i od razu korzysta z przedpłaty.
      const ledger = await this.finance.ledger(tenantId, lesson.studentId);
      const amountGr =
        req.status === 'completed'
          ? lesson.priceGr
          : decides && req.billing?.billable
            ? req.billing.amountGr
            : 0;
      const source =
        req.status === 'completed'
          ? 'lesson_completed'
          : req.status === 'cancelled'
            ? 'lesson_cancelled'
            : 'lesson_no_show';
      const current = lesson.chargeId ? ledger.charges.get(lesson.chargeId) : undefined;
      const unchanged =
        current && !current.voidedAt && current.amountGr === amountGr && current.source === source;
      // ta sama kwota i rodzaj (np. poprawka notatki): należność i jej rozliczenia zostają
      if (!unchanged) {
        if (lesson.chargeId) ledger.voidCharge(lesson.chargeId, 'Zmiana statusu zajęć');
        const charge =
          amountGr > 0
            ? ledger.addCharge({
                lessonId: lesson.id,
                subjectId: lesson.subjectId,
                source,
                description: null,
                amountGr,
                accrualDate: lesson.date,
              })
            : null;
        updated.chargeId = charge?.id ?? null;
      }
      ops.push(...ledger.ops());
    }
    ops.unshift({ kind: 'replace', doc: this.strip(updated), etag: req.version });
    if (this.finance) await this.finance.commit(tenantId, ops);
    else await this.commit(tenantId, ops);
    return this.getLesson(tenantId, id);
  }

  // --- Reakcje na zmiany ucznia ---

  /**
   * Cena zawsze wynika ze stawki: po zmianie stawki przeliczamy zaplanowane zajęcia od dziś
   * (bez ręcznie ustawionej ceny). Zajęcia odbyte zachowują swoją cenę.
   */
  async repriceForStudent(tenantId: string, student: StudentDoc, subjectIds: string[]) {
    if (subjectIds.length === 0) return;
    const today = this.today();
    const now = this.now().toISOString();
    const ops: BatchOp[] = [];
    const lessons = await this.store.list<LessonDoc>(tenantId, 'lesson', [
      { field: 'studentId', op: '=', value: student.id },
      { field: 'date', op: '>=', value: today },
    ]);
    for (const l of lessons) {
      const rate = student.subjectRates.find((r) => r.subjectId === l.subjectId);
      if (l.status !== 'planned' || !rate || !subjectIds.includes(l.subjectId)) continue;
      ops.push({
        kind: 'replace',
        etag: version(l),
        doc: this.strip({
          ...l,
          hourlyRateGr: rate.hourlyRateGr,
          priceGr: l.priceOverridden
            ? l.priceGr
            : lessonPrice(rate.hourlyRateGr, l.durationMinutes),
          updatedAt: now,
        }),
      });
    }
    const series = await this.store.list<SeriesDoc>(tenantId, 'series', [
      { field: 'studentId', op: '=', value: student.id },
    ]);
    for (const s of series) {
      const rate = student.subjectRates.find((r) => r.subjectId === s.subjectId);
      if (!rate || !subjectIds.includes(s.subjectId)) continue;
      ops.push({
        kind: 'replace',
        etag: version(s),
        doc: this.strip({ ...s, hourlyRateGr: rate.hourlyRateGr, updatedAt: now }),
      });
    }
    await this.commit(tenantId, ops);
  }

  /** RODO: notatki przy zajęciach i seriach mogą zawierać dane osobowe, więc je czyścimy. */
  async clearNotesForStudent(tenantId: string, studentId: string) {
    const now = this.now().toISOString();
    const ops: BatchOp[] = [];
    for (const type of ['lesson', 'series'] as const) {
      const docs = await this.store.list<LessonDoc | SeriesDoc>(tenantId, type, [
        { field: 'studentId', op: '=', value: studentId },
      ]);
      for (const d of docs) {
        if (!d.notes && !('statusNote' in d && d.statusNote)) continue;
        ops.push({
          kind: 'replace',
          etag: version(d),
          doc: this.strip({
            ...d,
            notes: null,
            ...('statusNote' in d ? { statusNote: null } : {}),
            updatedAt: now,
          }),
        });
      }
    }
    await this.commit(tenantId, ops);
  }
}
