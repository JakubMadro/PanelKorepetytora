import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { MAX_FAILED_PER_IP } from '../src/auth/throttle';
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
let subjectId: string;
let studentId: string;

const ics = (token: string, headers?: Record<string, string>) =>
  call('calendar-ics', { params: { file: `${token}.ics` }, origin: null, headers });

async function generate(cookie = marek) {
  const res = await call('calendar-feed-generate', { cookie });
  expect(res.status).toBe(201);
  return body(res) as { token: string; status: { version: string; active: boolean } };
}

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
      lastName: 'Kowalska',
      subjectRates: [{ subjectId, hourlyRateGr: 22000, defaultLessonMinutes: 90 }],
      startDate: '2026-09-01',
    },
  });
  studentId = (body(st).student as { id: string }).id;
});

async function addLessons() {
  const created = await call('lessons-create', {
    cookie: marek,
    body: {
      studentId,
      subjectId,
      date: '2026-12-15',
      startTime: '17:00',
      durationMinutes: 90,
      notes: 'Powtórka: mol',
      repeat: { interval: 1, weekdays: [2], end: { type: 'count', count: 2 } },
    },
  });
  expect(created.status).toBe(201);
  return body(created).lessons as { id: string; version: string }[];
}

describe('kalendarz dla iPhone’a (.ics)', () => {
  it('nowy adres zwraca plik z zajęciami, prywatnie (imię i inicjał), w strefie Warszawy', async () => {
    const lessons = await addLessons();
    await call('lessons-status', {
      cookie: marek,
      params: { id: lessons[1]!.id },
      body: { version: lessons[1]!.version, status: 'cancelled', billing: { billable: false } },
    });
    const empty = await call('calendar-feed-status', { cookie: marek });
    expect(body(empty).status).toMatchObject({ active: false, createdAt: null });

    const { token, status } = await generate();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(status).toMatchObject({ active: true, fullName: false, notes: false });

    const res = await ics(token);
    expect(res.status).toBe(200);
    expect(res.headers).toMatchObject({ 'Content-Type': 'text/calendar; charset=utf-8' });
    const text = res.body as string;
    expect(text).toContain('BEGIN:VCALENDAR');
    expect(text).toContain('DTSTART;TZID=Europe/Warsaw:20261215T170000');
    expect(text).toContain('DTEND;TZID=Europe/Warsaw:20261215T183000');
    expect(text).toContain('SUMMARY:Chemia: Ola K.');
    expect(text).not.toContain('Kowalska');
    expect(text).not.toContain('Powtórka');
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(text).toContain('STATUS:CANCELLED');

    // ten sam kalendarz -> 304 dla If-None-Match
    const etag = (res.headers as Record<string, string>).ETag!;
    expect((await ics(token, { 'if-none-match': etag })).status).toBe(304);
  });

  it('opcje: pełne imię i nazwisko oraz notatki', async () => {
    await addLessons();
    const { token, status } = await generate();
    const opt = await call('calendar-feed-options', {
      cookie: marek,
      body: { version: status.version, fullName: true, notes: true },
    });
    expect(opt.status).toBe(200);
    const text = (await ics(token)).body as string;
    expect(text).toContain('SUMMARY:Chemia: Ola Kowalska');
    expect(text).toContain('Powtórka: mol');
    // nieaktualna wersja -> konflikt
    const stale = await call('calendar-feed-options', {
      cookie: marek,
      body: { version: status.version, fullName: false, notes: false },
    });
    expect(stale.status).toBe(409);
  });

  it('nowy adres unieważnia stary, wyłączenie unieważnia każdy', async () => {
    const first = await generate();
    const second = await generate();
    expect(second.token).not.toBe(first.token);
    expect((await ics(first.token)).status).toBe(404);
    expect((await ics(second.token)).status).toBe(200);

    const off = await call('calendar-feed-disable', { cookie: marek });
    expect(body(off).status).toMatchObject({ active: false });
    expect((await ics(second.token)).status).toBe(404);
  });

  it('wyłączone konto nie udostępnia kalendarza; najemcy są rozdzieleni', async () => {
    await addLessons();
    const m = await generate();
    const e = await generate(ewa);
    expect((await ics(e.token)).body as string).not.toContain('VEVENT');
    expect(body(await call('calendar-feed-status', { cookie: ewa })).status).toMatchObject({
      active: true,
    });

    const dis = await call('admin-users-status', {
      cookie: kuba,
      params: { login: 'marek' },
      body: { status: 'disabled' },
    });
    expect(dis.status).toBe(200);
    expect((await ics(m.token)).status).toBe(404);
  });

  it('administrator nie ma dostępu do ustawień kalendarza', async () => {
    expect((await call('calendar-feed-status', { cookie: kuba })).status).toBe(403);
    expect((await call('calendar-feed-generate', { cookie: kuba })).status).toBe(403);
  });

  it('błędne tokeny blokują adres IP po serii prób', async () => {
    const { token } = await generate();
    expect((await ics('zly')).status).toBe(404);
    for (let i = 1; i < MAX_FAILED_PER_IP; i++) await ics('A'.repeat(43));
    const blocked = await ics(token);
    expect(blocked.status).toBe(429);
  });
});
