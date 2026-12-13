import type { HttpResponseInit } from '@azure/functions';
import type { ApiError } from '@panel/contracts';
import { HttpError } from './errors';

/** Nagłówki dla każdej odpowiedzi API: dane prywatne, bez cache. */
export const BASE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export interface Response extends HttpResponseInit {
  cookies?: HttpResponseInit['cookies'];
}

export function json(status: number, body: unknown, extra: Partial<Response> = {}): Response {
  return {
    status,
    jsonBody: body,
    ...extra,
    headers: { ...BASE_HEADERS, ...(extra.headers as Record<string, string> | undefined) },
  };
}

export function noContent(extra: Partial<Response> = {}): Response {
  return {
    status: 204,
    ...extra,
    headers: { ...BASE_HEADERS, ...(extra.headers as Record<string, string> | undefined) },
  };
}

export function errorResponse(err: HttpError): Response {
  const body: ApiError = { error: { code: err.code, message: err.message } };
  if (err.fields) body.error.fields = err.fields;
  return json(err.status, body, { headers: err.headers ?? {} });
}
