import { createHash, randomBytes } from 'node:crypto';
import type { Cookie } from '@azure/functions';
import type { AppConfig } from '../config';

export const SESSION_COOKIE = '__Host-session';
/** Wylogowanie po 30 dniach bez korzystania (decyzja z Etapu 1). */
export const SESSION_IDLE_SECONDS = 30 * 24 * 3600;
/** Limit bezwzględny: po 90 dniach trzeba zalogować się ponownie. */
export const SESSION_ABSOLUTE_SECONDS = 90 * 24 * 3600;
/** Sesja jest przedłużana w bazie najwyżej raz na 5 minut. */
export const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      return /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : null;
    }
  }
  return null;
}

function baseCookie(config: AppConfig): Omit<Cookie, 'name' | 'value'> {
  const cookie: Omit<Cookie, 'name' | 'value'> = { path: '/', secure: true, httpOnly: true };
  if (config.cookieSameSite !== 'omit') cookie.sameSite = config.cookieSameSite;
  return cookie;
}

export function sessionCookie(token: string, config: AppConfig): Cookie {
  return {
    name: SESSION_COOKIE,
    value: token,
    maxAge: SESSION_IDLE_SECONDS,
    ...baseCookie(config),
  };
}

export function clearSessionCookie(config: AppConfig): Cookie {
  // maxAge: 0 zamiast daty w przeszłości (obejście zgłoszone dla SWA, docs/ETAP1 9.1)
  return { name: SESSION_COOKIE, value: '', maxAge: 0, ...baseCookie(config) };
}
