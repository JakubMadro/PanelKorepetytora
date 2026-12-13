/**
 * Lekki serwer deweloperski API (bez Azure Functions Core Tools).
 * Uruchamia te same trasy i ten sam kod obsługi żądań co produkcja, na porcie 7071.
 *   pnpm --filter @panel/api dev
 * Na produkcji API działa jako zarządzane Azure Functions w Static Web Apps.
 */
import { createServer } from 'node:http';
import functions, { type Cookie } from '@azure/functions';
import { loadEnv } from './env';

loadEnv();
const { HttpRequest, InvocationContext } = functions;
const { healthRoutes } = await import('../src/functions/health');
const { authRoutes } = await import('../src/functions/auth');
const { adminRoutes } = await import('../src/functions/admin');
const { handleRequest } = await import('../src/http/route');

const routes = [...healthRoutes, ...authRoutes, ...adminRoutes].map((r) => ({
  ...r,
  regex: new RegExp(
    '^/api/' + r.route.replace(/\{(\w+)\}/g, (_m, name: string) => `(?<${name}>[^/]+)`) + '$',
  ),
}));

function serializeCookie(c: Cookie): string {
  const parts = [`${c.name}=${c.value}`];
  if (c.path) parts.push(`Path=${c.path}`);
  if (c.maxAge !== undefined) parts.push(`Max-Age=${c.maxAge}`);
  if (c.secure) parts.push('Secure');
  if (c.httpOnly) parts.push('HttpOnly');
  if (c.sameSite) parts.push(`SameSite=${c.sameSite}`);
  return parts.join('; ');
}

const port = Number(process.env.API_PORT ?? 7071);
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  const method = req.method ?? 'GET';
  const match = routes
    .map((r) => ({ r, m: r.regex.exec(url.pathname) }))
    .find(({ r, m }) => m && r.methods.includes(method as never));
  if (!match?.m) {
    res
      .writeHead(404, { 'content-type': 'application/json' })
      .end('{"error":{"code":"NOT_FOUND","message":"Nie znaleziono."}}');
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = Buffer.concat(chunks).toString('utf8');
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
  headers['x-forwarded-for'] ??= req.socket.remoteAddress ?? 'unknown';

  const request = new HttpRequest({
    method,
    url: url.toString(),
    headers,
    params: { ...match.m.groups },
    ...(body ? { body: { string: body } } : {}),
  });
  const result = await handleRequest(
    match.r,
    request,
    new InvocationContext({ functionName: match.r.name }),
  );
  const outHeaders: Record<string, string | string[]> = {
    ...(result.headers as Record<string, string>),
  };
  if (result.cookies?.length) outHeaders['set-cookie'] = result.cookies.map(serializeCookie);
  if (result.jsonBody !== undefined) outHeaders['content-type'] = 'application/json; charset=utf-8';
  res.writeHead(result.status ?? 200, outHeaders);
  res.end(result.jsonBody !== undefined ? JSON.stringify(result.jsonBody) : undefined);
}).listen(port, () => console.log(`API (dev) nasłuchuje na http://localhost:${port}/api`));
