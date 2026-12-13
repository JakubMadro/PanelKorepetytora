import { HttpRequest, InvocationContext } from '@azure/functions';
import { beforeEach, describe, expect, it } from 'vitest';
import { setConfigForTests } from '../src/config';
import { AuthService } from '../src/auth/service';
import { adminRoutes } from '../src/functions/admin';
import { authRoutes } from '../src/functions/auth';
import { handleRequest, type RouteOptions } from '../src/http/route';
import { setAuthServiceForTests } from '../src/services';
import { MemoryAuthStore } from './memoryAuthStore';

const ORIGIN = 'https://panel.example.pl';
const PASS = 'Bardzo-dlugie-haslo-42';
const all = [...authRoutes, ...adminRoutes];
const route = (name: string) => all.find((r) => r.name === name) as RouteOptions;
const log = new InvocationContext({ functionName: 'test' });

function request(
  r: RouteOptions,
  opts: {
    body?: unknown;
    cookie?: string;
    origin?: string | null;
    params?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    'user-agent': 'vitest',
    'x-forwarded-for': '1.2.3.4:5555',
  };
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  if (body) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(Buffer.byteLength(body));
  }
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  const path = r.route.replace('{login}', opts.params?.login ?? '');
  return new HttpRequest({
    method: r.methods[0]!,
    url: `${ORIGIN}/api/${path}`,
    headers,
    params: opts.params ?? {},
    ...(body ? { body: { string: body } } : {}),
  });
}

async function call(name: string, opts: Parameters<typeof request>[1] = {}) {
  const r = route(name);
  return handleRequest(r, request(r, opts), log);
}

let service: AuthService;

beforeEach(async () => {
  setConfigForTests({
    cosmosEndpoint: 'x',
    cosmosKey: 'x',
    cosmosDatabase: 'x',
    appOrigins: [ORIGIN],
    cookieSameSite: 'Strict',
  });
  service = new AuthService({ store: new MemoryAuthStore(), sleep: async () => {} });
  setAuthServiceForTests(service);
  await service.createUser({
    login: 'kuba',
    displayName: 'Kuba',
    role: 'admin',
    temporaryPassword: PASS,
  });
});

async function loginCookie(login = 'kuba', password = PASS) {
  const res = await call('auth-login', { body: { login, password } });
  expect(res.status).toBe(200);
  const c = res.cookies![0]!;
  return `${c.name}=${c.value}`;
}

describe('trasy logowania', () => {
  it('ustawia bezpieczne ciasteczko sesji', async () => {
    const res = await call('auth-login', { body: { login: 'kuba', password: PASS } });
    const c = res.cookies![0]!;
    expect(c.name).toBe('__Host-session');
    expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    expect(c.domain).toBeUndefined();
    expect((res.jsonBody as { user: Record<string, unknown> }).user.passwordHash).toBeUndefined();
    expect(res.headers).toMatchObject({ 'Cache-Control': 'no-store' });
  });

  it('odrzuca żądania zmieniające dane bez poprawnego Origin (CSRF)', async () => {
    expect(
      (await call('auth-login', { body: { login: 'kuba', password: PASS }, origin: null })).status,
    ).toBe(403);
    expect(
      (
        await call('auth-login', {
          body: { login: 'kuba', password: PASS },
          origin: 'https://zly.pl',
        })
      ).status,
    ).toBe(403);
  });

  it('waliduje dane wejściowe', async () => {
    const res = await call('auth-login', { body: { login: '', password: '' } });
    expect(res.status).toBe(400);
    expect((res.jsonBody as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
  });

  it('bez sesji zwraca 401', async () => {
    expect((await call('auth-me')).status).toBe(401);
    expect(
      (await call('auth-me', { cookie: '__Host-session=abcdefghijklmnopqrstuvwxyz123456' })).status,
    ).toBe(401);
  });

  it('przed zmianą hasła pozwala tylko na /me, zmianę hasła i wylogowanie', async () => {
    const cookie = await loginCookie();
    expect((await call('auth-me', { cookie })).status).toBe(200);
    const blocked = await call('admin-users-list', { cookie });
    expect(blocked.status).toBe(403);
    expect((blocked.jsonBody as { error: { code: string } }).error.code).toBe(
      'PASSWORD_CHANGE_REQUIRED',
    );

    const changed = await call('auth-change-password', {
      cookie,
      body: { currentPassword: PASS, newPassword: 'Moje-nowe-haslo-2026' },
    });
    expect(changed.status).toBe(204);
    const fresh = changed.cookies![0]!;
    const freshCookie = `${fresh.name}=${fresh.value}`;
    expect((await call('admin-users-list', { cookie: freshCookie })).status).toBe(200);
    // stara sesja przestała działać
    expect((await call('auth-me', { cookie })).status).toBe(401);
  });

  it('administrator zakłada konto korepetytora, korepetytor nie ma dostępu do administracji', async () => {
    let cookie = await loginCookie();
    const ch = await call('auth-change-password', {
      cookie,
      body: { currentPassword: PASS, newPassword: 'Moje-nowe-haslo-2026' },
    });
    cookie = `${ch.cookies![0]!.name}=${ch.cookies![0]!.value}`;

    const created = await call('admin-users-create', {
      cookie,
      body: { login: 'Marek', displayName: 'Marek Nowak', role: 'owner', temporaryPassword: PASS },
    });
    expect(created.status).toBe(201);
    expect((created.jsonBody as { user: { login: string } }).user.login).toBe('marek');

    let owner = await loginCookie('marek');
    const ch2 = await call('auth-change-password', {
      cookie: owner,
      body: { currentPassword: PASS, newPassword: 'Haslo-korepetytora-1' },
    });
    owner = `${ch2.cookies![0]!.name}=${ch2.cookies![0]!.value}`;
    expect((await call('admin-users-list', { cookie: owner })).status).toBe(403);
  });

  it('wylogowanie czyści ciasteczko przez maxAge 0', async () => {
    const cookie = await loginCookie();
    const res = await call('auth-logout', { cookie });
    expect(res.status).toBe(204);
    expect(res.cookies![0]).toMatchObject({ value: '', maxAge: 0 });
    expect((await call('auth-me', { cookie })).status).toBe(401);
  });
});
