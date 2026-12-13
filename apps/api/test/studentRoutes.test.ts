import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { setConfigForTests } from '../src/config';
import { setAuthServiceForTests, setTenantStoreForTests } from '../src/services';
import { call, cookieOf, ORIGIN } from './http';
import { MemoryAuthStore } from './memoryAuthStore';
import { MemoryTenantStore } from './memoryTenantStore';

const TEMP = 'Bardzo-dlugie-haslo-42';
const PASS = 'Docelowe-haslo-2026!';

interface Body {
  [k: string]: unknown;
}
const body = (res: { jsonBody?: unknown }) => res.jsonBody as Body;

async function sessionFor(service: AuthService, login: string, role: 'admin' | 'owner') {
  await service.createUser({ login, displayName: login, role, temporaryPassword: TEMP });
  const first = cookieOf(await call('auth-login', { body: { login, password: TEMP } }));
  const res = await call('auth-change-password', {
    cookie: first,
    body: { currentPassword: TEMP, newPassword: PASS },
  });
  return cookieOf(res);
}

let marek: string;
let ewa: string;
let kuba: string;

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
  setTenantStoreForTests(new MemoryTenantStore());
  kuba = await sessionFor(auth, 'kuba', 'admin');
  marek = await sessionFor(auth, 'marek', 'owner');
  ewa = await sessionFor(auth, 'ewa', 'owner');
});

async function addSubject(cookie: string, name = 'Biologia') {
  const res = await call('subjects-create', { cookie, body: { name, color: '#16A34A' } });
  expect(res.status).toBe(201);
  return (body(res).subject as { id: string }).id;
}

const studentBody = (subjectId: string) => ({
  firstName: 'Ola',
  lastName: 'Kowalska',
  subjectRates: [{ subjectId, hourlyRateGr: 18000, defaultLessonMinutes: 60 }],
  startDate: '2026-09-01',
});

describe('trasy uczniów i przedmiotów', () => {
  it('pełny cykl: przedmiot, uczeń, edycja z wersją, archiwizacja', async () => {
    const bio = await addSubject(marek);
    const created = await call('students-create', { cookie: marek, body: studentBody(bio) });
    expect(created.status).toBe(201);
    const s = body(created).student as { id: string; version: string; tenantId?: string };
    expect(s.tenantId).toBeUndefined();

    const list = await call('students-list', { cookie: marek });
    expect((body(list).students as unknown[]).length).toBe(1);

    const upd = await call('students-update', {
      cookie: marek,
      params: { id: s.id },
      body: { version: s.version, student: { ...studentBody(bio), firstName: 'Aleksandra' } },
    });
    expect(upd.status).toBe(200);
    const stale = await call('students-update', {
      cookie: marek,
      params: { id: s.id },
      body: { version: s.version, student: studentBody(bio) },
    });
    expect(stale.status).toBe(409);

    expect((await call('students-archive', { cookie: marek, params: { id: s.id } })).status).toBe(
      200,
    );
    const archived = await call('students-list', { cookie: marek, query: { view: 'archived' } });
    expect((body(archived).students as unknown[]).length).toBe(1);
  });

  it('korepetytor nie widzi uczniów innego korepetytora', async () => {
    const bio = await addSubject(marek);
    const created = await call('students-create', { cookie: marek, body: studentBody(bio) });
    const id = (body(created).student as { id: string }).id;
    expect((await call('students-get', { cookie: ewa, params: { id } })).status).toBe(404);
    expect(body(await call('students-list', { cookie: ewa, query: { view: 'all' } }))).toEqual({
      students: [],
    });
    // przedmiot Marka nie jest przedmiotem Ewy
    const res = await call('students-create', { cookie: ewa, body: studentBody(bio) });
    expect(res.status).toBe(400);
  });

  it('administrator nie ma dostępu do danych korepetytora', async () => {
    expect((await call('students-list', { cookie: kuba })).status).toBe(403);
    expect((await call('subjects-list', { cookie: kuba })).status).toBe(403);
  });

  it('wymaga sesji, poprawnego Origin i poprawnych danych', async () => {
    expect((await call('students-list')).status).toBe(401);
    const bio = await addSubject(marek);
    expect(
      (
        await call('students-create', {
          cookie: marek,
          body: studentBody(bio),
          origin: 'https://x.pl',
        })
      ).status,
    ).toBe(403);
    const bad = await call('students-create', {
      cookie: marek,
      body: { ...studentBody(bio), subjectRates: [] },
    });
    expect(bad.status).toBe(400);
    expect(body(bad).error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect((await call('students-get', { cookie: marek, params: { id: 'nie-uuid' } })).status).toBe(
      400,
    );
    expect(
      (await call('students-list', { cookie: marek, query: { view: 'wszyscy' } })).status,
    ).toBe(400);
  });

  it('anonimizacja przez API', async () => {
    const bio = await addSubject(marek);
    const created = await call('students-create', { cookie: marek, body: studentBody(bio) });
    const id = (body(created).student as { id: string }).id;
    const res = await call('students-anonymize', {
      cookie: marek,
      params: { id },
      body: { confirmFirstName: 'Ola' },
    });
    expect(res.status).toBe(200);
    expect(body(res).student).toMatchObject({ firstName: 'Uczeń usunięty', email: null });
  });
});
