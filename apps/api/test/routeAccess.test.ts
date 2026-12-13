import { beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { setConfigForTests } from '../src/config';
import { allRoutes } from '../src/routes';
import { setAuthServiceForTests, setTenantStoreForTests } from '../src/services';
import { call, cookieOf, ORIGIN } from './http';
import { MemoryAuthStore } from './memoryAuthStore';
import { MemoryTenantStore } from './memoryTenantStore';

/**
 * Kontrola wszystkich tras naraz: nowa trasa bez właściwego poziomu dostępu albo bez ochrony
 * CSRF nie przejdzie CI. Publiczne mogą być tylko logowanie, health i plik kalendarza.
 */
const TEMP = 'Bardzo-dlugie-haslo-42';
const PASS = 'Docelowe-haslo-2026!';
const PARAMS = { id: '0190f0a0-0000-7000-8000-000000000000', login: 'nikt', file: 'x.ics' };
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let owner: string;
let admin: string;

beforeAll(async () => {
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
  const session = async (login: string, role: 'admin' | 'owner') => {
    await auth.createUser({ login, displayName: login, role, temporaryPassword: TEMP });
    const first = cookieOf(await call('auth-login', { body: { login, password: TEMP } }));
    return cookieOf(
      await call('auth-change-password', {
        cookie: first,
        body: { currentPassword: TEMP, newPassword: PASS },
      }),
    );
  };
  owner = await session('marek', 'owner');
  admin = await session('kuba', 'admin');
});

describe('dostęp do wszystkich tras', () => {
  it('publiczne są tylko logowanie, health i kalendarz .ics', () => {
    expect(
      allRoutes
        .filter((r) => r.access === 'public')
        .map((r) => r.name)
        .sort(),
    ).toEqual(['auth-login', 'calendar-ics', 'health']);
  });

  it('żadna trasa nie zaczyna się od zarezerwowanego przez Azure Functions „admin”', () => {
    // host Functions zostawia /admin dla siebie: taka funkcja nie rejestruje się na Azure (404),
    // choć lokalnie i w testach działa
    expect(allRoutes.filter((r) => /^admin(\/|$)/i.test(r.route)).map((r) => r.name)).toEqual([]);
  });

  it('health pokazuje tylko kształt nagłówków IP, bez samych adresów', async () => {
    const res = await call('health', {
      headers: {
        'x-forwarded-for': '198.51.100.7, 203.0.113.9:443',
        'x-azure-clientip': '203.0.113.9',
      },
    });
    expect(res.jsonBody).toEqual({
      status: 'ok',
      ip: { 'x-azure-clientip': ['public'], 'x-forwarded-for': ['test', 'public'] },
    });
    expect(JSON.stringify(res.jsonBody)).not.toContain('203.0.113');
  });

  const guarded = allRoutes.filter((r) => r.access !== 'public');

  it.each(guarded.map((r) => [r.name]))('%s: bez sesji 401', async (name) => {
    expect((await call(name, { params: PARAMS, body: {} })).status).toBe(401);
  });

  it.each(allRoutes.filter((r) => r.access === 'owner').map((r) => [r.name]))(
    '%s: administrator dostaje 403',
    async (name) => {
      expect((await call(name, { cookie: admin, params: PARAMS, body: {} })).status).toBe(403);
    },
  );

  it.each(allRoutes.filter((r) => r.access === 'admin').map((r) => [r.name]))(
    '%s: korepetytor dostaje 403',
    async (name) => {
      expect((await call(name, { cookie: owner, params: PARAMS, body: {} })).status).toBe(403);
    },
  );

  it.each(allRoutes.filter((r) => r.methods.some((m) => UNSAFE.has(m))).map((r) => [r.name]))(
    '%s: obcy Origin dostaje 403 (CSRF)',
    async (name) => {
      const cookie = allRoutes.find((r) => r.name === name)!.access === 'admin' ? admin : owner;
      const res = await call(name, { cookie, params: PARAMS, body: {}, origin: 'https://zly.pl' });
      expect(res.status).toBe(403);
      const noOrigin = await call(name, { cookie, params: PARAMS, body: {}, origin: null });
      expect(noOrigin.status).toBe(403);
    },
  );
});
