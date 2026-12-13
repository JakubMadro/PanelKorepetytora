import type { PublicUser, Role, SessionInfo, UserStatus } from '@panel/contracts';
import { newId } from '@panel/domain';
import {
  AlreadyExistsError,
  sessionPk,
  userPk,
  type AuthStore,
  type SessionRecord,
  type UserRecord,
} from '../data/authTypes';
import { HttpError, notFound } from '../http/errors';
import { burnVerification, checkPasswordPolicy, hashPassword, verifyPassword } from './password';
import {
  failureDelayMs,
  failuresInWindow,
  isIpBlocked,
  LOCK_MINUTES,
  MAX_FAILED_CONFIRMS,
  MAX_FAILED_LOGINS,
  registerIpFailure,
} from './throttle';
import {
  hashToken,
  newSessionToken,
  SESSION_ABSOLUTE_SECONDS,
  SESSION_IDLE_SECONDS,
  SESSION_TOUCH_INTERVAL_MS,
} from './tokens';

export interface AuthContext {
  user: UserRecord;
  session: SessionRecord;
  tokenHash: string;
}

export interface AuthDeps {
  store: AuthStore;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const INVALID = () => new HttpError('INVALID_CREDENTIALS', 'Nieprawidłowy login lub hasło.');
const TOO_MANY = () =>
  new HttpError(
    'TOO_MANY_ATTEMPTS',
    `Zbyt wiele nieudanych prób. Spróbuj ponownie za ${LOCK_MINUTES} minut.`,
    undefined,
    { 'Retry-After': String(LOCK_MINUTES * 60) },
  );

export function toPublicUser(u: UserRecord): PublicUser {
  return {
    login: u.login,
    displayName: u.displayName,
    role: u.role,
    status: u.status,
    mustChangePassword: u.mustChangePassword,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

function sessionIdOf(s: SessionRecord) {
  return s.sessionId;
}

export class AuthService {
  private readonly store: AuthStore;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(deps: AuthDeps) {
    this.store = deps.store;
    this.now = deps.now ?? (() => new Date());
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Magazyn kont (np. dla adresów kalendarza, które żyją w tym samym kontenerze). */
  authStore(): AuthStore {
    return this.store;
  }

  /** Logowanie. Zwraca token sesji (do ciasteczka) i użytkownika. */
  async login(
    loginInput: string,
    password: string,
    meta: { ip: string; userAgent: string | null },
  ): Promise<{ token: string; user: UserRecord }> {
    const now = this.now();
    const login = loginInput.trim().toLowerCase();

    if (await isIpBlocked(this.store, meta.ip, now)) throw TOO_MANY();

    const user = await this.store.getUser(login);
    if (!user) {
      await burnVerification(password);
      await registerIpFailure(this.store, meta.ip, now);
      throw INVALID();
    }
    if (user.lockedUntil && new Date(user.lockedUntil) > now) {
      // Nie weryfikujemy hasła w czasie blokady, ale nie zdradzamy jej szczegółów inaczej niż 429.
      await registerIpFailure(this.store, meta.ip, now);
      throw TOO_MANY();
    }

    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok || user.status !== 'active') {
      await registerIpFailure(this.store, meta.ip, now);
      if (!ok) {
        const failed = user.failedLogins + 1;
        const lock = failed >= MAX_FAILED_LOGINS;
        await this.saveUser({
          ...user,
          failedLogins: lock ? 0 : failed,
          lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() : null,
        });
        await this.sleep(failureDelayMs(failed));
        if (lock) throw TOO_MANY();
      }
      throw INVALID();
    }

    const token = newSessionToken();
    const tokenHash = hashToken(token);
    await this.store.putSession({
      id: sessionPk(tokenHash),
      pk: sessionPk(tokenHash),
      type: 'session',
      sessionId: newId(),
      login: user.login,
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      absoluteExpiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_SECONDS * 1000).toISOString(),
      userAgent: meta.userAgent ? meta.userAgent.slice(0, 200) : null,
      ttl: SESSION_IDLE_SECONDS,
    });
    const updated = await this.saveUser({
      ...user,
      failedLogins: 0,
      lockedUntil: null,
      lastLoginAt: now.toISOString(),
    });
    return { token, user: updated };
  }

  /** Ustala zalogowanego użytkownika na podstawie tokenu z ciasteczka. */
  async authenticate(token: string | null): Promise<AuthContext | null> {
    if (!token) return null;
    const now = this.now();
    const tokenHash = hashToken(token);
    const session = await this.store.getSession(tokenHash);
    if (!session) return null;

    const idleExpired =
      new Date(session.lastSeenAt).getTime() + SESSION_IDLE_SECONDS * 1000 <= now.getTime();
    const absoluteExpired = new Date(session.absoluteExpiresAt) <= now;
    const user = await this.store.getUser(session.login);
    if (
      idleExpired ||
      absoluteExpired ||
      !user ||
      user.status !== 'active' ||
      new Date(user.passwordChangedAt) > new Date(session.createdAt)
    ) {
      await this.store.deleteSession(tokenHash);
      return null;
    }

    if (now.getTime() - new Date(session.lastSeenAt).getTime() >= SESSION_TOUCH_INTERVAL_MS) {
      const remaining = Math.floor(
        (new Date(session.absoluteExpiresAt).getTime() - now.getTime()) / 1000,
      );
      session.lastSeenAt = now.toISOString();
      session.ttl = Math.max(60, Math.min(SESSION_IDLE_SECONDS, remaining));
      await this.store.putSession(session);
    }
    return { user, session, tokenHash };
  }

  async logout(tokenHash: string): Promise<void> {
    await this.store.deleteSession(tokenHash);
  }

  /**
   * Sprawdza hasło w zalogowanej sesji. Osobny limit prób na konto, żeby przejęta sesja
   * nie pozwalała zgadywać hasła z pominięciem blokady logowania.
   */
  private async checkCurrentPassword(ctx: AuthContext, password: string, field: string) {
    const now = this.now();
    const key = `confirm:${ctx.user.login}`;
    const failures = await failuresInWindow(this.store, key, now);
    if (failures >= MAX_FAILED_CONFIRMS) throw TOO_MANY();
    if (await verifyPassword(password, ctx.user.passwordHash)) return;
    await registerIpFailure(this.store, ctx.user.login, now, 'confirm');
    await this.sleep(failureDelayMs(failures + 1));
    const message =
      field === 'currentPassword'
        ? 'Obecne hasło jest nieprawidłowe.'
        : 'Hasło jest nieprawidłowe.';
    throw new HttpError('VALIDATION_ERROR', message, { [field]: message });
  }

  async changePassword(ctx: AuthContext, current: string, next: string): Promise<string> {
    await this.checkCurrentPassword(ctx, current, 'currentPassword');
    if (current === next) {
      throw new HttpError('VALIDATION_ERROR', 'Nowe hasło musi być inne niż obecne.', {
        newPassword: 'Nowe hasło musi być inne niż obecne.',
      });
    }
    this.assertPolicy(next, ctx.user.login, 'newPassword');
    const now = this.now();
    await this.saveUser({
      ...ctx.user,
      passwordHash: await hashPassword(next),
      mustChangePassword: false,
      // Unieważnia wszystkie starsze sesje (również bieżącą); poniżej tworzymy nową.
      passwordChangedAt: now.toISOString(),
    });
    await this.store.deleteSession(ctx.tokenHash);
    const token = newSessionToken();
    const tokenHash = hashToken(token);
    await this.store.putSession({
      ...ctx.session,
      id: sessionPk(tokenHash),
      pk: sessionPk(tokenHash),
      sessionId: newId(),
      createdAt: new Date(now.getTime() + 1).toISOString(),
      lastSeenAt: now.toISOString(),
      ttl: SESSION_IDLE_SECONDS,
    });
    return token;
  }

  async listSessions(ctx: AuthContext): Promise<SessionInfo[]> {
    const sessions = await this.store.listSessions(ctx.user.login);
    return sessions
      .filter((s) => new Date(s.createdAt) >= new Date(ctx.user.passwordChangedAt))
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      .map((s) => ({
        id: sessionIdOf(s),
        current: s.id === ctx.session.id,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        userAgent: s.userAgent,
      }));
  }

  async revokeOtherSessions(ctx: AuthContext): Promise<number> {
    const sessions = await this.store.listSessions(ctx.user.login);
    let count = 0;
    for (const s of sessions) {
      if (s.id === ctx.session.id) continue;
      await this.store.deleteSession(s.id.slice('session:'.length));
      count++;
    }
    return count;
  }

  /** Potwierdzenie hasłem przed operacją nieodwracalną (np. usunięcie wszystkich danych). */
  async confirmPassword(ctx: AuthContext, password: string): Promise<void> {
    await this.checkCurrentPassword(ctx, password, 'password');
  }

  // --- Administracja kontami ---

  /**
   * Sprawdza, czy konto można trwale usunąć: tylko wyłączone, nie własne, z potwierdzeniem
   * loginu. Dane najemcy usuwa wywołujący (przed usunięciem konta), potem `deleteUser`.
   */
  async assertDeletable(actor: UserRecord, login: string, confirmLogin: string) {
    if (actor.login === login) {
      throw new HttpError('BAD_REQUEST', 'Nie możesz usunąć własnego konta.');
    }
    const user = await this.store.getUser(login);
    if (!user) throw notFound('Konto');
    if (user.status !== 'disabled') {
      throw new HttpError('BAD_REQUEST', 'Najpierw wyłącz konto, potem możesz je usunąć.');
    }
    if (confirmLogin !== login) {
      throw new HttpError('VALIDATION_ERROR', 'Login się nie zgadza.', {
        confirmLogin: 'Wpisz login usuwanego konta.',
      });
    }
    return user;
  }

  /** Usuwa sesje i samo konto (po usunięciu danych najemcy). */
  async deleteUser(login: string): Promise<void> {
    for (const s of await this.store.listSessions(login)) {
      await this.store.deleteSession(s.id.slice('session:'.length));
    }
    await this.store.deleteUser(login);
  }

  async createUser(input: {
    login: string;
    displayName: string;
    role: Role;
    temporaryPassword: string;
  }): Promise<UserRecord> {
    this.assertPolicy(input.temporaryPassword, input.login, 'temporaryPassword');
    const now = this.now().toISOString();
    const user: UserRecord = {
      id: userPk(input.login),
      pk: userPk(input.login),
      type: 'user',
      userId: newId(),
      login: input.login,
      displayName: input.displayName,
      role: input.role,
      status: 'active',
      tenantId: input.role === 'owner' ? newId() : null,
      passwordHash: await hashPassword(input.temporaryPassword),
      mustChangePassword: true,
      failedLogins: 0,
      lockedUntil: null,
      passwordChangedAt: now,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await this.store.createUser(user);
    } catch (err) {
      if (err instanceof AlreadyExistsError) {
        throw new HttpError('CONFLICT', 'Konto o tym loginie już istnieje.', {
          login: 'Ten login jest zajęty.',
        });
      }
      throw err;
    }
    return user;
  }

  async listUsers(): Promise<UserRecord[]> {
    return this.store.listUsers();
  }

  async resetPassword(login: string, temporaryPassword: string): Promise<UserRecord> {
    const user = await this.store.getUser(login);
    if (!user) throw notFound('Konto');
    this.assertPolicy(temporaryPassword, login, 'temporaryPassword');
    return this.saveUser({
      ...user,
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
      failedLogins: 0,
      lockedUntil: null,
      passwordChangedAt: this.now().toISOString(),
    });
  }

  async setStatus(actor: UserRecord, login: string, status: UserStatus): Promise<UserRecord> {
    if (actor.login === login) {
      throw new HttpError('BAD_REQUEST', 'Nie możesz zmienić statusu własnego konta.');
    }
    const user = await this.store.getUser(login);
    if (!user) throw notFound('Konto');
    return this.saveUser({ ...user, status });
  }

  private assertPolicy(password: string, login: string, field: string) {
    const problem = checkPasswordPolicy(password, login);
    if (problem) throw new HttpError('VALIDATION_ERROR', problem, { [field]: problem });
  }

  private saveUser(user: UserRecord): Promise<UserRecord> {
    return this.store.replaceUser({ ...user, updatedAt: this.now().toISOString() });
  }
}
