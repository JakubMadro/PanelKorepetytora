import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { setConfigForTests } from '../src/config';
import { setAuthServiceForTests, setTenantStoreForTests } from '../src/services';
import { call, cookieOf, ORIGIN } from './http';
import { MemoryAuthStore } from './memoryAuthStore';
import { MemoryTenantStore } from './memoryTenantStore';

const TEMP = 'Bardzo-dlugie-haslo-42';
const PASS = 'Docelowe-haslo-2026!';
type Body = Record<string, unknown>;
const body = (res: { jsonBody?: unknown }) => res.jsonBody as Body;

async function sessionFor(service: AuthService, login: string, role: 'admin' | 'owner') {
  await service.createUser({ login, displayName: login, role, temporaryPassword: TEMP });
  const first = cookieOf(await call('auth-login', { body: { login, password: TEMP } }));
  return cookieOf(
    await call('auth-change-password', {
      cookie: first,
      body: { currentPassword: TEMP, newPassword: PASS },
    }),
  );
}

let marek: string;
let ewa: string;
let kuba: string;
let studentId: string;
let subjectId: string;

beforeEach(async () => {
  setConfigForTests({
    cosmosEndpoint: 'x',
    cosmosKey: 'x',
    cosmosDatabase: 'x',
    appOrigins: [ORIGIN],
    cookieSameSite: 'Strict',
  });
  const auth = new AuthService({ store: new MemoryAuthStore(), sleep: async () => {} });
  setAuthServiceForTests(auth);
  setTenantStoreForTests(new MemoryTenantStore(), () => new Date('2026-12-13T10:00:00Z'));
  kuba = await sessionFor(auth, 'kuba', 'admin');
  marek = await sessionFor(auth, 'marek', 'owner');
  ewa = await sessionFor(auth, 'ewa', 'owner');
  const subj = await call('subjects-create', {
    cookie: marek,
    body: { name: 'Chemia', color: '#2563EB' },
  });
  subjectId = (body(subj).subject as { id: string }).id;
  const st = await call('students-create', {
    cookie: marek,
    body: {
      firstName: 'Ola',
      subjectRates: [{ subjectId, hourlyRateGr: 22000, defaultLessonMinutes: 90 }],
      startDate: '2026-09-01',
    },
  });
  studentId = (body(st).student as { id: string }).id;
});

const lesson = () => ({
  studentId,
  subjectId,
  date: '2026-12-15',
  startTime: '17:00',
  durationMinutes: 90,
});

describe('trasy kalendarza', () => {
  it('sprawdzenie, utworzenie serii, lista zakresu, status i usunięcie', async () => {
    const check = await call('lessons-check', {
      cookie: marek,
      body: {
        ...lesson(),
        repeat: { interval: 1, weekdays: [2], end: { type: 'count', count: 3 } },
      },
    });
    expect(check.status).toBe(200);
    expect(body(check)).toMatchObject({ priceGr: 33000, totalCount: 3, conflicts: [] });

    const created = await call('lessons-create', {
      cookie: marek,
      body: {
        ...lesson(),
        repeat: { interval: 1, weekdays: [2], end: { type: 'count', count: 3 } },
      },
    });
    expect(created.status).toBe(201);
    const lessons = body(created).lessons as { id: string; version: string; tenantId?: string }[];
    expect(lessons).toHaveLength(3);
    expect(lessons[0]!.tenantId).toBeUndefined();
    expect((body(created).series as { rrule: string }).rrule).toBe(
      'FREQ=WEEKLY;INTERVAL=1;BYDAY=TU;WKST=MO;COUNT=3',
    );

    const list = await call('lessons-list', {
      cookie: marek,
      query: { from: '2026-12-01', to: '2026-12-31' },
    });
    expect((body(list).lessons as unknown[]).length).toBe(3);

    const conflict = await call('lessons-create', { cookie: marek, body: lesson() });
    expect(conflict.status).toBe(409);
    expect(body(conflict).error).toMatchObject({ code: 'SCHEDULE_CONFLICT' });

    const cancel = await call('lessons-status', {
      cookie: marek,
      params: { id: lessons[0]!.id },
      body: { version: lessons[0]!.version, status: 'cancelled' },
    });
    expect(cancel.status).toBe(400);
    expect(body(cancel).error).toMatchObject({ fields: { billing: expect.any(String) } });

    const del = await call('lessons-delete', {
      cookie: marek,
      params: { id: lessons[1]!.id },
      body: { version: lessons[1]!.version, scope: 'following' },
    });
    expect(body(del)).toEqual({ deleted: 2 });
  });

  it('izolacja korepetytorów i brak dostępu administratora', async () => {
    const created = await call('lessons-create', { cookie: marek, body: lesson() });
    const id = (body(created).lessons as { id: string; version: string }[])[0]!;
    const range = { from: '2026-12-01', to: '2026-12-31' };
    expect(body(await call('lessons-list', { cookie: ewa, query: range }))).toEqual({
      lessons: [],
    });
    expect(
      (
        await call('lessons-delete', {
          cookie: ewa,
          params: { id: id.id },
          body: { version: id.version },
        })
      ).status,
    ).toBe(404);
    expect((await call('lessons-create', { cookie: ewa, body: lesson() })).status).toBe(400);
    expect((await call('lessons-list', { cookie: kuba, query: range })).status).toBe(403);
  });

  it('waliduje zakres dat i CSRF', async () => {
    expect(
      (
        await call('lessons-list', {
          cookie: marek,
          query: { from: '2026-12-01', to: '2027-06-01' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call('lessons-list', {
          cookie: marek,
          query: { from: '2026-12-10', to: '2026-12-01' },
        })
      ).status,
    ).toBe(400);
    expect(
      (await call('lessons-create', { cookie: marek, body: lesson(), origin: 'https://zly.pl' }))
        .status,
    ).toBe(403);
  });
});
