import functions from '@azure/functions';
import { handleRequest, type RouteOptions } from '../src/http/route';
import { allRoutes } from '../src/routes';

// Import domyślny: działa też poza vitest (tsx, skrypty pomiarowe).
const { HttpRequest, InvocationContext } = functions;

export const ORIGIN = 'https://panel.example.pl';
const log = new InvocationContext({ functionName: 'test' });

export interface CallOptions {
  body?: unknown;
  cookie?: string;
  origin?: string | null;
  params?: Record<string, string>;
  query?: Record<string, string>;
  headers?: Record<string, string>;
}

export function route(name: string): RouteOptions {
  const r = allRoutes.find((x) => x.name === name);
  if (!r) throw new Error(`Brak trasy ${name}`);
  return r;
}

function request(r: RouteOptions, opts: CallOptions) {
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
  Object.assign(headers, opts.headers);
  const path = r.route.replace(/\{(\w+)\}/g, (_m, k: string) => opts.params?.[k] ?? '');
  const qs = new URLSearchParams(opts.query ?? {}).toString();
  return new HttpRequest({
    method: r.methods[0]!,
    url: `${ORIGIN}/api/${path}${qs ? `?${qs}` : ''}`,
    headers,
    params: opts.params ?? {},
    ...(body ? { body: { string: body } } : {}),
  });
}

export async function call(name: string, opts: CallOptions = {}) {
  const r = route(name);
  return handleRequest(r, request(r, opts), log);
}

export const cookieOf = (res: Awaited<ReturnType<typeof call>>) => {
  const c = res.cookies![0]!;
  return `${c.name}=${c.value}`;
};
