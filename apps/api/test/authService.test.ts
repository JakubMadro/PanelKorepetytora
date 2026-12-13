import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { HttpError } from '../src/http/errors';
import { hashToken, SESSION_IDLE_SECONDS } from '../src/auth/tokens';
import { MemoryAuthStore } from './memoryAuthStore';

const PASS = 'Bardzo-dlugie-haslo-42';
const meta = { ip: '10.0.0.1', userAgent: 'vitest' };

function setup() {
  const store = new MemoryAuthStore();
  let now = new Date('2026-12-13T10:00:00Z');
  const service = new AuthService({ store, now: () => now, sleep: async () => {} });
  return {
    store,
    service,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
  };
}

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof HttpError && e.code === code);
}

describe('AuthService', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(async () => {
    t = setup();
    await t.service.createUser({
      login: 'marek',
      displayName: 'Marek',
      role: 'owner',
      temporaryPassword: PASS,
    });
  });

  it('nowe konto korepetytora dostaje najemcę i wymaga zmiany hasła', async () => {
    const u = await t.store.getUser('marek');
    expect(u?.tenantId).toBeTruthy();
    expect(u?.mustChangePassword).toBe(true);
    expect(u?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(u?.passwordHash).not.toContain(PASS);
  });

  it('konto administratora nie ma najemcy', async () => {
    const admin = await t.service.createUser({
      login: 'kuba',
      displayName: 'Kuba',
      role: 'admin',
      temporaryPassword: PASS,
    });
    expect(admin.tenantId).toBeNull();
  });

  it('loguje poprawnym hasłem i tworzy sesję tylko z hashem tokenu', async () => {
    const { token } = await t.service.login(' Marek ', PASS, meta);
    expect(token.length).toBeGreaterThan(40);
    const session = await t.store.getSession(hashToken(token));
    expect(session?.login).toBe('marek');
    expect(JSON.stringify([...t.store.docs.values()])).not.toContain(token);
    const ctx = await t.service.authenticate(token);
    expect(ctx?.user.login).toBe('marek');
  });

  it('jednakowy błąd dla złego hasła i nieistniejącego konta', async () => {
    await expectCode(t.service.login('marek', 'zle-haslo-zle-haslo', meta), 'INVALID_CREDENTIALS');
    await expectCode(t.service.login('nieznany', PASS, meta), 'INVALID_CREDENTIALS');
  });

  it('blokuje konto po 5 nieudanych próbach na 15 minut', async () => {
    for (let i = 0; i < 4; i++) {
      await expectCode(t.service.login('marek', 'zle-haslo-' + i, meta), 'INVALID_CREDENTIALS');
    }
    await expectCode(t.service.login('marek', 'zle-haslo-5', meta), 'TOO_MANY_ATTEMPTS');
    // nawet poprawne hasło nie działa w czasie blokady
    await expectCode(t.service.login('marek', PASS, meta), 'TOO_MANY_ATTEMPTS');
    t.advance(15 * 60_000 + 1);
    await expect(t.service.login('marek', PASS, { ...meta, ip: '10.0.0.2' })).resolves.toBeTruthy();
  });

  it('blokuje adres IP po 20 nieudanych próbach', async () => {
    for (let i = 0; i < 20; i++) {
      await expectCode(t.service.login(`ktos${i}`, 'cokolwiek-1234', meta), 'INVALID_CREDENTIALS');
    }
    await expectCode(t.service.login('marek', PASS, meta), 'TOO_MANY_ATTEMPTS');
    await expect(t.service.login('marek', PASS, { ...meta, ip: '10.0.0.9' })).resolves.toBeTruthy();
  });

  it('wyłączone konto nie może się zalogować, a jego sesje przestają działać', async () => {
    const admin = await t.service.createUser({
      login: 'kuba',
      displayName: 'Kuba',
      role: 'admin',
      temporaryPassword: PASS,
    });
    const { token } = await t.service.login('marek', PASS, meta);
    await t.service.setStatus(admin, 'marek', 'disabled');
    expect(await t.service.authenticate(token)).toBeNull();
    await expectCode(t.service.login('marek', PASS, meta), 'INVALID_CREDENTIALS');
  });

  it('sesja wygasa po 30 dniach bezczynności i jest przedłużana przy użyciu', async () => {
    const { token } = await t.service.login('marek', PASS, meta);
    t.advance(29 * 24 * 3600_000);
    expect(await t.service.authenticate(token)).not.toBeNull();
    t.advance(29 * 24 * 3600_000);
    expect(await t.service.authenticate(token)).not.toBeNull();
    t.advance(SESSION_IDLE_SECONDS * 1000);
    expect(await t.service.authenticate(token)).toBeNull();
  });

  it('sesja wygasa bezwzględnie po 90 dniach mimo używania', async () => {
    const { token } = await t.service.login('marek', PASS, meta);
    for (let d = 0; d < 89; d += 10) {
      t.advance(10 * 24 * 3600_000);
      if (d + 10 < 90) expect(await t.service.authenticate(token)).not.toBeNull();
    }
    t.advance(2 * 24 * 3600_000);
    expect(await t.service.authenticate(token)).toBeNull();
  });

  it('zmiana hasła unieważnia inne sesje i wydaje nowy token', async () => {
    const a = await t.service.login('marek', PASS, meta);
    const b = await t.service.login('marek', PASS, meta);
    const ctx = (await t.service.authenticate(a.token))!;
    t.advance(1000);
    const fresh = await t.service.changePassword(ctx, PASS, 'Nowe-bezpieczne-haslo-7');
    expect(await t.service.authenticate(a.token)).toBeNull();
    expect(await t.service.authenticate(b.token)).toBeNull();
    const now = await t.service.authenticate(fresh);
    expect(now?.user.mustChangePassword).toBe(false);
    await expectCode(t.service.login('marek', PASS, meta), 'INVALID_CREDENTIALS');
  });

  it('odrzuca słabe hasła', async () => {
    await expectCode(
      t.service.createUser({
        login: 'ola',
        displayName: 'Ola',
        role: 'owner',
        temporaryPassword: 'qwerty123456',
      }),
      'VALIDATION_ERROR',
    );
    await expectCode(
      t.service.createUser({
        login: 'olaola',
        displayName: 'Ola',
        role: 'owner',
        temporaryPassword: 'olaola-haslo-123',
      }),
      'VALIDATION_ERROR',
    );
  });

  it('nie pozwala założyć dwóch kont z tym samym loginem', async () => {
    await expectCode(
      t.service.createUser({
        login: 'marek',
        displayName: 'X',
        role: 'owner',
        temporaryPassword: PASS,
      }),
      'CONFLICT',
    );
  });

  it('reset hasła przez administratora wylogowuje i wymusza zmianę', async () => {
    const { token } = await t.service.login('marek', PASS, meta);
    t.advance(1000);
    await t.service.resetPassword('marek', 'Tymczasowe-haslo-99');
    expect(await t.service.authenticate(token)).toBeNull();
    const again = await t.service.login('marek', 'Tymczasowe-haslo-99', meta);
    expect(again.user.mustChangePassword).toBe(true);
  });

  it('wylogowanie z innych urządzeń', async () => {
    const a = await t.service.login('marek', PASS, meta);
    const b = await t.service.login('marek', PASS, meta);
    const ctx = (await t.service.authenticate(a.token))!;
    expect((await t.service.listSessions(ctx)).length).toBe(2);
    expect(await t.service.revokeOtherSessions(ctx)).toBe(1);
    expect(await t.service.authenticate(b.token)).toBeNull();
    expect(await t.service.authenticate(a.token)).not.toBeNull();
  });
});
