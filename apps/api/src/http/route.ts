import type { HttpRequest, InvocationContext } from '@azure/functions';
import type { z } from 'zod';
import { getConfig } from '../config';
import { getAuthService } from '../services';
import type { AuthContext } from '../auth/service';
import { readCookie, SESSION_COOKIE } from '../auth/tokens';
import { forbidden, HttpError, unauthenticated } from './errors';
import { errorResponse, type Response } from './respond';

type Access = 'public' | 'user' | 'admin' | 'owner';

export interface RouteContext {
  req: HttpRequest;
  log: InvocationContext;
  ip: string;
  userAgent: string | null;
  /** Dostępne dla tras wymagających logowania. */
  auth: AuthContext | null;
}

export interface RouteOptions {
  name: string;
  route: string;
  methods: ('GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE')[];
  access: Access;
  /** Pozwala na dostęp przed wymuszoną zmianą hasła (np. /auth/me, /auth/change-password). */
  allowPendingPasswordChange?: boolean;
  handler: (ctx: RouteContext) => Promise<Response>;
}

const MAX_BODY_BYTES = 64 * 1024;
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function clientIp(req: HttpRequest): string {
  const raw =
    req.headers.get('x-azure-clientip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0] ??
    'unknown';
  const ip = raw.trim();
  // IPv4 z portem ("1.2.3.4:5678") → sam adres
  return /^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip) ? ip.slice(0, ip.lastIndexOf(':')) : ip.slice(0, 64);
}

/** Ochrona przed CSRF: zmiany tylko z naszej domeny i tylko jako JSON. */
export function assertSameOrigin(req: HttpRequest, allowed: string[]): void {
  if (!UNSAFE.has(req.method)) return;
  const origin = req.headers.get('origin');
  if (!origin || !allowed.includes(origin)) throw forbidden();
  const length = Number(req.headers.get('content-length') ?? '0');
  if (length > MAX_BODY_BYTES) throw new HttpError('BAD_REQUEST', 'Żądanie jest zbyt duże.');
  if (
    length > 0 &&
    !req.headers.get('content-type')?.toLowerCase().startsWith('application/json')
  ) {
    throw new HttpError('BAD_REQUEST', 'Oczekiwano danych w formacie JSON.');
  }
}

export async function handleRequest(
  opts: RouteOptions,
  req: HttpRequest,
  log: InvocationContext,
): Promise<Response> {
  try {
    const config = getConfig();
    assertSameOrigin(req, config.appOrigins);
    const ctx: RouteContext = {
      req,
      log,
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
      auth: null,
    };
    if (opts.access !== 'public') {
      const token = readCookie(req.headers.get('cookie'), SESSION_COOKIE);
      const auth = await getAuthService().authenticate(token);
      if (!auth) throw unauthenticated();
      if (auth.user.mustChangePassword && !opts.allowPendingPasswordChange) {
        throw new HttpError('PASSWORD_CHANGE_REQUIRED', 'Najpierw ustaw nowe hasło.');
      }
      if (opts.access === 'admin' && auth.user.role !== 'admin') throw forbidden();
      if (opts.access === 'owner' && (auth.user.role !== 'owner' || !auth.user.tenantId)) {
        throw forbidden();
      }
      ctx.auth = auth;
    }
    return await opts.handler(ctx);
  } catch (err) {
    if (err instanceof HttpError) return errorResponse(err);
    log.error(`Błąd w ${opts.name}:`, err);
    return errorResponse(new HttpError('INTERNAL_ERROR', 'Wystąpił nieoczekiwany błąd.'));
  }
}

/** Odczyt i walidacja ciała żądania schematem Zod. */
export async function readBody<S extends z.ZodType>(
  req: HttpRequest,
  schema: S,
): Promise<z.infer<S>> {
  let data: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) throw new Error('too large');
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError('BAD_REQUEST', 'Niepoprawne dane JSON.');
  }
  return parseWith(schema, data);
}

export function parseWith<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', fields);
}
