import { studentInputSchema } from '@panel/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { CalendarService, type LessonDoc } from '../src/calendar/service';
import { HttpError } from '../src/http/errors';
import { setTenantStoreForTests, getCalendarService, getStudentsService } from '../src/services';
import type { StudentsService } from '../src/students/service';
import { MemoryTenantStore } from './memoryTenantStore';

const T = 'tenant-1';
// niedziela 13.12.2026, 11:00 w Warszawie
let now = new Date('2026-12-13T10:00:00Z');
let store: MemoryTenantStore;
let students: StudentsService;
let cal: CalendarService;
let chem: string;
let bio: string;
let ola: string;
let kacper: string;

async function expectHttp(p: Promise<unknown>, code: string, field?: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).code).toBe(code);
  if (field) expect((err as HttpError).fields?.[field]).toBeTruthy();
  return err as HttpError;
}

const base = {
  priceOverrideGr: null,
  notes: null,
  repeat: null,
  ignoreConflicts: false,
};

beforeEach(async () => {
  now = new Date('2026-12-13T10:00:00Z');
  store = new MemoryTenantStore();
  setTenantStoreForTests(store, () => now);
  students = getStudentsService();
  cal = getCalendarService();
  chem = (await students.createSubject(T, { name: 'Chemia', color: '#2563EB' })).id;
  bio = (await students.createSubject(T, { name: 'Biologia', color: '#16A34A' })).id;
  ola = (
    await students.createStudent(
      T,
      studentInputSchema.parse({
        firstName: 'Ola',
        subjectRates: [
          { subjectId: chem, hourlyRateGr: 22000, defaultLessonMinutes: 90 },
          { subjectId: bio, hourlyRateGr: 18000, defaultLessonMinutes: 60 },
        ],
        startDate: '2026-09-01',
      }),
    )
  ).id;
  kacper = (
    await students.createStudent(
      T,
      studentInputSchema.parse({
        firstName: 'Kacper',
        subjectRates: [{ subjectId: chem, hourlyRateGr: 20000, defaultLessonMinutes: 60 }],
        startDate: '2026-09-01',
      }),
    )
  ).id;
});

const single = (over: Record<string, unknown> = {}) => ({
  ...base,
  studentId: ola,
  subjectId: chem,
  date: '2026-12-15',
  startTime: '17:00',
  durationMinutes: 90,
  ...over,
});

describe('pojedyncze zajęcia', () => {
  it('cena ze stawki ucznia dla przedmiotu, czas lokalny i UTC', async () => {
    const { lessons } = await cal.create(T, single());
    expect(lessons[0]).toMatchObject({
      date: '2026-12-15',
      startTime: '17:00',
      endTime: '18:30',
      startsAt: '2026-12-15T16:00:00.000Z',
      endsAt: '2026-12-15T17:30:00.000Z',
      hourlyRateGr: 22000,
      priceGr: 33000,
      priceOverridden: false,
      status: 'planned',
      seriesId: null,
    });
    const bioLesson = await cal.create(
      T,
      single({ subjectId: bio, durationMinutes: 45, date: '2026-12-16' }),
    );
    expect(bioLesson.lessons[0]!.priceGr).toBe(13500);
  });

  it('ręczna cena jako wyjątek (także 0 zł)', async () => {
    const { lessons } = await cal.create(T, single({ priceOverrideGr: 0 }));
    expect(lessons[0]).toMatchObject({ priceGr: 0, priceOverridden: true });
  });

  it('wykrywa konflikt; styk terminów nie jest konfliktem; można świadomie zignorować', async () => {
    await cal.create(T, single());
    const err = await expectHttp(
      cal.create(T, single({ studentId: kacper, startTime: '18:00', durationMinutes: 60 })),
      'SCHEDULE_CONFLICT',
    );
    expect(err.message).toContain('Ola 15.12.2026 17:00–18:30');
    await expect(
      cal.create(T, single({ studentId: kacper, startTime: '18:30', durationMinutes: 60 })),
    ).resolves.toBeTruthy();
    await expect(
      cal.create(
        T,
        single({
          studentId: kacper,
          startTime: '18:00',
          durationMinutes: 30,
          ignoreConflicts: true,
        }),
      ),
    ).resolves.toBeTruthy();
  });

  it('odwołane zajęcia nie blokują terminu', async () => {
    const { lessons } = await cal.create(T, single());
    const l = lessons[0]!;
    await cal.setStatus(T, l.id, {
      version: l._etag!,
      status: 'cancelled',
      billing: { billable: false },
      cancelledBy: 'student',
      statusNote: null,
    });
    await expect(cal.create(T, single({ studentId: kacper }))).resolves.toBeTruthy();
  });

  it('odrzuca przedmiot spoza stawek ucznia, ucznia z archiwum i zajęcia po północy', async () => {
    await expectHttp(
      cal.create(T, single({ studentId: kacper, subjectId: bio })),
      'VALIDATION_ERROR',
      'subjectId',
    );
    await expectHttp(
      cal.create(T, single({ startTime: '23:30', durationMinutes: 60 })),
      'VALIDATION_ERROR',
      'durationMinutes',
    );
    await students.setArchived(T, kacper, true);
    await expectHttp(cal.create(T, single({ studentId: kacper })), 'VALIDATION_ERROR', 'studentId');
  });
});

const weekly = (over: Record<string, unknown> = {}) =>
  single({
    repeat: { interval: 1, weekdays: [2], end: { type: 'none' } },
    ...over,
  });

describe('zajęcia cykliczne', () => {
  it('seria bez końca: 12 tygodni od razu, dalej dogenerowanie przy odczycie, bez duplikatów', async () => {
    const { lessons, series } = await cal.create(T, weekly());
    // 12 tygodni od pierwszych zajęć
    expect(lessons).toHaveLength(13);
    expect(lessons.at(-1)!.date).toBe('2027-03-09');
    expect(series!.generatedUntil).toBe('2027-03-09');

    const far = await Promise.all([
      cal.listLessons(T, '2027-04-01', '2027-04-30'),
      cal.listLessons(T, '2027-04-01', '2027-04-30'),
    ]);
    expect(far[0].map((l) => l.date)).toEqual([
      '2027-04-06',
      '2027-04-13',
      '2027-04-20',
      '2027-04-27',
    ]);
    const all = await store.list<LessonDoc>(T, 'lesson');
    expect(new Set(all.map((l) => l.date)).size).toBe(all.length);
  });

  it('godzina lokalna stała po zmianie czasu na letni', async () => {
    const { lessons } = await cal.create(T, weekly({ date: '2027-03-23' }));
    expect(lessons[0]!.startsAt).toBe('2027-03-23T16:00:00.000Z');
    expect(lessons[1]!.startsAt).toBe('2027-03-30T15:00:00.000Z');
    expect(lessons[1]!.startTime).toBe('17:00');
  });

  it('seria z liczbą zajęć i co 2 tygodnie', async () => {
    const { lessons } = await cal.create(
      T,
      weekly({ repeat: { interval: 2, weekdays: [2, 4], end: { type: 'count', count: 5 } } }),
    );
    expect(lessons.map((l) => l.date)).toEqual([
      '2026-12-15',
      '2026-12-17',
      '2026-12-29',
      '2026-12-31',
      '2027-01-12',
    ]);
    await cal.listLessons(T, '2027-01-01', '2027-02-28');
    expect(await store.list(T, 'lesson')).toHaveLength(5);
  });

  it('konflikty w całym horyzoncie serii; sprawdzenie podaje liczbę i daty', async () => {
    await cal.create(
      T,
      single({ studentId: kacper, date: '2026-12-29', startTime: '17:30', durationMinutes: 60 }),
    );
    await expectHttp(cal.create(T, weekly()), 'SCHEDULE_CONFLICT');
    const check = await cal.check(T, {
      ...weekly({
        repeat: { interval: 1, weekdays: [2], end: { type: 'until', until: '2027-01-12' } },
      }),
      lessonId: null,
      scope: 'one',
    } as never);
    expect(check).toMatchObject({ priceGr: 33000, totalCount: 5 });
    expect(check.conflicts).toHaveLength(1);
    expect(check.conflicts[0]).toMatchObject({ date: '2026-12-29', studentId: kacper });
  });

  it('edycja „tylko te” odłącza wystąpienie; „te i następne” zmienia resztę', async () => {
    const { lessons } = await cal.create(T, weekly());
    const [, second, third] = lessons;
    const moved = await cal.update(T, second!.id, {
      ...single({ date: '2026-12-23', startTime: '16:00' }),
      version: second!._etag!,
      scope: 'one',
    } as never);
    expect(moved).toMatchObject({
      date: '2026-12-23',
      detached: true,
      seriesId: lessons[0]!.seriesId,
    });

    const changed = await cal.update(T, third!.id, {
      ...single({ date: '2026-12-29', startTime: '18:00', durationMinutes: 60 }),
      version: third!._etag!,
      scope: 'following',
    } as never);
    expect(changed).toMatchObject({ date: '2026-12-29', startTime: '18:00', priceGr: 22000 });
    expect(changed.seriesId).not.toBe(lessons[0]!.seriesId);

    const list = await cal.listLessons(T, '2026-12-14', '2027-01-10');
    expect(list.map((l) => `${l.date} ${l.startTime}`)).toEqual([
      '2026-12-15 17:00',
      '2026-12-23 16:00',
      '2026-12-29 18:00',
      '2027-01-05 18:00',
    ]);
    const old = await cal.getSeries(T, lessons[0]!.seriesId!);
    expect(old.until).toBe('2026-12-28');
    // przedłużenie horyzontu nie wskrzesza starych terminów
    await cal.listLessons(T, '2027-05-01', '2027-05-31');
    const may = await cal.listLessons(T, '2027-05-01', '2027-05-31');
    expect(may.every((l) => l.startTime === '18:00')).toBe(true);
  });

  it('„te i następne” w serii z liczbą zajęć zachowuje łączną liczbę', async () => {
    const { lessons } = await cal.create(
      T,
      weekly({ repeat: { interval: 1, weekdays: [2], end: { type: 'count', count: 4 } } }),
    );
    await cal.update(T, lessons[2]!.id, {
      ...single({ date: '2026-12-31', startTime: '10:00' }),
      version: lessons[2]!._etag!,
      scope: 'following',
    } as never);
    const all = await cal.listLessons(T, '2026-12-01', '2027-02-28');
    expect(all.map((l) => l.date)).toEqual([
      '2026-12-15',
      '2026-12-22',
      '2026-12-31',
      '2027-01-07',
    ]);
  });

  it('usuwanie: pojedyncze nie wraca, „te i następne” kończy serię', async () => {
    const { lessons } = await cal.create(T, weekly());
    await cal.remove(T, lessons[1]!.id, lessons[1]!._etag!, 'one');
    const r = await cal.remove(T, lessons[3]!.id, lessons[3]!._etag!, 'following');
    expect(r.deleted).toBe(10);
    await cal.listLessons(T, '2027-06-01', '2027-06-30');
    const all = await cal.listLessons(T, '2026-12-01', '2027-01-31');
    expect(all.map((l) => l.date)).toEqual(['2026-12-15', '2026-12-29']);
    expect(await cal.listLessons(T, '2027-06-01', '2027-06-30')).toEqual([]);
  });

  it('archiwizacja ucznia zatrzymuje dogenerowanie serii', async () => {
    await cal.create(T, weekly());
    await students.setArchived(T, ola, true);
    expect(await cal.listLessons(T, '2027-05-01', '2027-05-31')).toEqual([]);
  });
});

describe('statusy', () => {
  it('przyszłych zajęć nie da się oznaczyć jako przeprowadzone; po terminie tak', async () => {
    const { lessons } = await cal.create(T, single());
    const l = lessons[0]!;
    const req = {
      version: l._etag!,
      status: 'completed' as const,
      billing: null,
      cancelledBy: null,
      statusNote: null,
    };
    await expectHttp(cal.setStatus(T, l.id, req), 'BAD_REQUEST');
    now = new Date('2026-12-15T18:00:00Z');
    const done = await cal.setStatus(T, l.id, req);
    expect(done).toMatchObject({ status: 'completed', billing: null });
    await expectHttp(cal.setStatus(T, l.id, req), 'CONFLICT');
  });

  it('niezrealizowane z decyzją o płatności; powrót do zaplanowanych czyści decyzję', async () => {
    const { lessons } = await cal.create(T, single());
    now = new Date('2026-12-16T08:00:00Z');
    const ns = await cal.setStatus(T, lessons[0]!.id, {
      version: lessons[0]!._etag!,
      status: 'no_show',
      billing: { billable: true, amountGr: 16500 },
      cancelledBy: 'student',
      statusNote: 'Nie przyszła',
    });
    expect(ns).toMatchObject({ billing: { billable: true, amountGr: 16500 }, cancelledBy: null });
    const back = await cal.setStatus(T, ns.id, {
      version: ns._etag!,
      status: 'planned',
      billing: { billable: false },
      cancelledBy: null,
      statusNote: 'x',
    });
    expect(back).toMatchObject({ status: 'planned', billing: null, statusNote: null });
  });

  it('w odbytych zajęciach można zmienić notatki, ale nie termin', async () => {
    const { lessons } = await cal.create(T, single());
    now = new Date('2026-12-16T08:00:00Z');
    const done = await cal.setStatus(T, lessons[0]!.id, {
      version: lessons[0]!._etag!,
      status: 'completed',
      billing: null,
      cancelledBy: null,
      statusNote: null,
    });
    await expectHttp(
      cal.update(T, done.id, {
        ...single({ startTime: '16:00' }),
        version: done._etag!,
        scope: 'one',
      } as never),
      'BAD_REQUEST',
    );
    const noted = await cal.update(T, done.id, {
      ...single({ notes: 'Stechiometria' }),
      version: done._etag!,
      scope: 'one',
    } as never);
    expect(noted).toMatchObject({ notes: 'Stechiometria', status: 'completed' });
  });
});

describe('powiązania z uczniem', () => {
  it('zmiana stawki przelicza zaplanowane zajęcia od dziś, odbyte i z ręczną ceną zostają', async () => {
    const past = await cal.create(T, single({ date: '2026-12-10' }));
    const { lessons } = await cal.create(T, weekly());
    await cal.create(T, single({ date: '2026-12-19', priceOverrideGr: 10000 }));
    const s = await students.getStudent(T, ola);
    await students.updateStudent(
      T,
      ola,
      s._etag!,
      studentInputSchema.parse({
        firstName: 'Ola',
        subjectRates: [
          { subjectId: chem, hourlyRateGr: 24000, defaultLessonMinutes: 90 },
          { subjectId: bio, hourlyRateGr: 18000, defaultLessonMinutes: 60 },
        ],
        startDate: '2026-09-01',
      }),
    );
    expect((await cal.getLesson(T, lessons[0]!.id)).priceGr).toBe(36000);
    expect((await cal.getLesson(T, past.lessons[0]!.id)).priceGr).toBe(33000);
    const all = await cal.listLessons(T, '2026-12-19', '2026-12-19');
    expect(all[0]!.priceGr).toBe(10000);
    // nowe wystąpienia serii z nową stawką
    const later = await cal.listLessons(T, '2027-05-01', '2027-05-31');
    expect(later[0]!.priceGr).toBe(36000);
  });

  it('anonimizacja ucznia czyści notatki zajęć', async () => {
    await cal.create(T, weekly({ notes: 'Mama: 600 100 200' }));
    await students.anonymize(T, ola, 'Ola');
    const all = await cal.listLessons(T, '2026-12-01', '2027-01-31');
    expect(all.every((l) => l.notes === null)).toBe(true);
  });
});
