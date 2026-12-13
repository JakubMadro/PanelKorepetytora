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
type Doc = { id: string; [k: string]: unknown };
const body = (res: { jsonBody?: unknown }) => res.jsonBody as Body;

let auth: AuthService;
let store: MemoryTenantStore;
let marek: string;
let ewa: string;
let kuba: string;

async function sessionFor(login: string, role: 'admin' | 'owner') {
  await auth.createUser({ login, displayName: login, role, temporaryPassword: TEMP });
  const first = cookieOf(await call('auth-login', { body: { login, password: TEMP } }));
  return cookieOf(
    await call('auth-change-password', {
      cookie: first,
      body: { currentPassword: TEMP, newPassword: PASS },
    }),
  );
}

async function tenantOf(login: string) {
  return (await auth.authStore().getUser(login))!.tenantId!;
}

const docsOf = async (login: string) => store.listAll(await tenantOf(login));

beforeEach(async () => {
  setConfigForTests({
    cosmosEndpoint: 'x',
    cosmosKey: 'x',
    cosmosDatabase: 'x',
    appOrigins: [ORIGIN],
    cookieSameSite: 'Strict',
  });
  auth = new AuthService({ store: new MemoryAuthStore(), sleep: async () => {} });
  setAuthServiceForTests(auth);
  store = new MemoryTenantStore();
  setTenantStoreForTests(store, () => new Date('2026-12-13T10:00:00Z'));
  kuba = await sessionFor('kuba', 'admin');
  marek = await sessionFor('marek', 'owner');
  ewa = await sessionFor('ewa', 'owner');
});

async function addRealStudent(cookie: string, subjectId?: string) {
  const sid =
    subjectId ??
    ((
      body(await call('subjects-create', { cookie, body: { name: 'Fizyka', color: '#7C3AED' } }))
        .subject as Doc
    ).id as string);
  const st = await call('students-create', {
    cookie,
    body: {
      firstName: 'Ania',
      lastName: 'Prawdziwa',
      subjectRates: [{ subjectId: sid, hourlyRateGr: 15000, defaultLessonMinutes: 60 }],
      startDate: '2026-12-01',
    },
  });
  const studentId = (body(st).student as Doc).id;
  await call('lessons-create', {
    cookie,
    body: {
      studentId,
      subjectId: sid,
      date: '2026-12-16',
      startTime: '10:00',
      durationMinutes: 60,
    },
  });
  return studentId;
}

describe('eksport danych', () => {
  it('pełna kopia bez pól technicznych i bez danych innego korepetytora', async () => {
    const empty = body(await call('data-export', { cookie: marek }));
    expect(empty).toMatchObject({ app: 'panel-korepetytora', formatVersion: 1, students: [] });

    await addRealStudent(marek);
    await call('calendar-feed-generate', { cookie: marek });
    const exp = body(await call('data-export', { cookie: marek }));
    expect(exp.students).toHaveLength(1);
    expect(exp.subjects).toHaveLength(1);
    expect(exp.lessons).toHaveLength(1);
    const text = JSON.stringify(exp);
    for (const field of ['tenantId', '_etag', '"version"', 'tokenHash']) {
      expect(text).not.toContain(field);
    }
    expect(body(await call('data-export', { cookie: ewa })).students).toEqual([]);
    expect((await call('data-export', { cookie: kuba })).status).toBe(403);
  });
});

describe('dane demonstracyjne', () => {
  it('wczytanie do pustego konta daje spójne finanse; usunięcie zostawia prawdziwe dane', async () => {
    expect(body(await call('demo-status', { cookie: marek })).status).toEqual({
      hasDemo: false,
      canLoad: true,
    });
    const load = await call('demo-load', { cookie: marek });
    expect(load.status).toBe(201);
    expect(body(load).status).toEqual({ hasDemo: true, canLoad: false });

    const exp = body(await call('data-export', { cookie: marek }));
    expect(exp.students).toHaveLength(5);
    expect(exp.subjects).toHaveLength(3);
    const lessons = exp.lessons as Doc[];
    const statuses = new Set(lessons.map((l) => l.status));
    expect([...statuses].sort()).toEqual(['cancelled', 'completed', 'no_show', 'planned']);
    expect((exp.payments as Doc[]).length).toBeGreaterThan(5);
    expect(body(await call('finance-consistency', { cookie: marek })).ok).toBe(true);

    const summary = body(
      await call('finance-summary', {
        cookie: marek,
        query: { from: '2026-10-01', to: '2026-12-31' },
      }),
    );
    const balances = summary.balances as { studentId: string; debtGr: number; creditGr: number }[];
    const name = (id: string) => (exp.students as Doc[]).find((s) => s.id === id)!.firstName;
    expect(balances.find((b) => name(b.studentId) === 'Kacper')!.debtGr).toBeGreaterThan(0);
    expect(balances.find((b) => name(b.studentId) === 'Ola')!.creditGr).toBeGreaterThan(0);
    // wszystkie dokumenty oznaczone jako demo
    expect((await docsOf('marek')).every((d) => (d as unknown as Doc).demo === true)).toBe(true);

    // drugi raz nie wolno (konto nie jest puste)
    expect((await call('demo-load', { cookie: marek })).status).toBe(409);

    // prawdziwy uczeń korzysta z przedmiotu demo „Chemia”
    const chem = (exp.subjects as Doc[]).find((s) => s.name === 'Chemia')!.id as string;
    const realId = await addRealStudent(marek, chem);

    const removed = await call('demo-remove', { cookie: marek });
    expect(body(removed).status).toEqual({ hasDemo: false, canLoad: false });
    const after = body(await call('data-export', { cookie: marek }));
    expect((after.students as Doc[]).map((s) => s.id)).toEqual([realId]);
    expect((after.subjects as Doc[]).map((s) => s.name)).toEqual(['Chemia']);
    expect(after.lessons).toHaveLength(1);
    expect(after.payments).toEqual([]);
    expect((await docsOf('marek')).some((d) => (d as unknown as Doc).demo)).toBe(false);
  });

  it('nie wczytuje danych demo do konta z danymi', async () => {
    await addRealStudent(marek);
    const res = await call('demo-load', { cookie: marek });
    expect(res.status).toBe(409);
    expect(body(await call('demo-status', { cookie: marek })).status).toEqual({
      hasDemo: false,
      canLoad: false,
    });
  });
});

describe('usuwanie', () => {
  it('korepetytor usuwa wszystkie swoje dane po podaniu hasła', async () => {
    await call('demo-load', { cookie: marek });
    await addRealStudent(ewa);
    const feed = body(await call('calendar-feed-generate', { cookie: marek })).token as string;

    const noConfirm = await call('data-wipe', {
      cookie: marek,
      body: { password: PASS, confirm: 'tak' },
    });
    expect(noConfirm.status).toBe(400);
    const badPass = await call('data-wipe', {
      cookie: marek,
      body: { password: 'zle-haslo', confirm: 'USUŃ' },
    });
    expect(badPass.status).toBe(400);
    expect(body(badPass).error).toMatchObject({ fields: { password: expect.any(String) } });
    expect((await docsOf('marek')).length).toBeGreaterThan(0);

    const ok = await call('data-wipe', {
      cookie: marek,
      body: { password: PASS, confirm: 'USUŃ' },
    });
    expect(ok.status).toBe(200);
    expect(await docsOf('marek')).toEqual([]);
    expect(
      (await call('calendar-ics', { params: { file: `${feed}.ics` }, origin: null })).status,
    ).toBe(404);
    // konto działa dalej, dane drugiego korepetytora nietknięte
    expect(body(await call('demo-status', { cookie: marek })).status).toMatchObject({
      canLoad: true,
    });
    expect((await docsOf('ewa')).length).toBeGreaterThan(0);
  });

  it('administrator usuwa wyłączone konto razem z danymi', async () => {
    await addRealStudent(marek);
    const tenant = await tenantOf('marek');
    const del = (confirmLogin: string, cookie = kuba, login = 'marek') =>
      call('admin-users-delete', { cookie, params: { login }, body: { confirmLogin } });

    expect((await del('marek')).status).toBe(400); // konto aktywne
    await call('admin-users-status', {
      cookie: kuba,
      params: { login: 'marek' },
      body: { status: 'disabled' },
    });
    expect((await del('marek', marek)).status).toBe(401); // wyłączone konto traci sesję
    expect((await del('marek', ewa)).status).toBe(403);
    expect((await del('kuba', kuba, 'kuba')).status).toBe(400);
    expect((await del('zly-login')).status).toBe(400);

    expect((await del('marek')).status).toBe(200);
    expect(await store.listAll(tenant)).toEqual([]);
    expect(await auth.authStore().getUser('marek')).toBeNull();
    expect(await auth.authStore().listSessions('marek')).toEqual([]);
    expect((await call('auth-login', { body: { login: 'marek', password: PASS } })).status).toBe(
      401,
    );
    expect((await del('marek')).status).toBe(404);
  });
});

describe('limit prób hasła w zalogowanej sesji', () => {
  it('po 5 błędnych hasłach przy usuwaniu danych i zmianie hasła blokuje kolejne próby', async () => {
    await addRealStudent(marek);
    const wipe = (password: string) =>
      call('data-wipe', { cookie: marek, body: { password, confirm: 'USUŃ' } });
    for (let i = 0; i < 3; i++) expect((await wipe('zle-haslo')).status).toBe(400);
    const change = (currentPassword: string) =>
      call('auth-change-password', {
        cookie: marek,
        body: { currentPassword, newPassword: 'Calkiem-nowe-haslo-2026' },
      });
    for (let i = 0; i < 2; i++) expect((await change('zle-haslo')).status).toBe(400);
    // limit wspólny dla konta: nawet poprawne hasło jest teraz odrzucane
    expect((await wipe(PASS)).status).toBe(429);
    expect((await change(PASS)).status).toBe(429);
    expect((await docsOf('marek')).length).toBeGreaterThan(0);
    // inne konto nie jest objęte blokadą
    expect(
      (await call('data-wipe', { cookie: ewa, body: { password: PASS, confirm: 'USUŃ' } })).status,
    ).toBe(200);
  });
});
