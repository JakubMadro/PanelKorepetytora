/**
 * Sprawdzenie wdrożonej aplikacji (Etap 5, docs/ETAP5-wdrozenie.md, krok 7). Niczego nie zmienia
 * poza jedną sesją, którą od razu zamyka.
 *
 *   SMOKE_LOGIN=kuba SMOKE_PASSWORD='…' pnpm --filter @panel/api smoke https://<adres>.azurestaticapps.net
 *
 * Hasło tylko w zmiennej środowiskowej, nie w argumentach (nie trafi do historii poleceń
 * jako parametr). Sprawdza: nagłówki bezpieczeństwa strony, health i źródło adresu IP,
 * czy platforma przepuszcza ciasteczko sesji z atrybutami, /auth/me z sesją, wylogowanie.
 */
const base = process.argv[2]?.replace(/\/$/, '') ?? '';
const login = process.env.SMOKE_LOGIN;
const password = process.env.SMOKE_PASSWORD;
if (!/^(https:\/\/|http:\/\/localhost[:/])/.test(base) || !login || !password) {
  console.error('Użycie: SMOKE_LOGIN=… SMOKE_PASSWORD=… pnpm --filter @panel/api smoke https://…');
  process.exit(2);
}

let failed = 0;
function check(ok: boolean, label: string, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) failed++;
}

const page = await fetch(`${base}/`);
check(page.ok, 'strona główna', String(page.status));
for (const h of [
  'content-security-policy',
  'strict-transport-security',
  'x-frame-options',
  'x-content-type-options',
]) {
  check(page.headers.has(h), `nagłówek ${h}`);
}
const spa = await fetch(`${base}/kalendarz`);
check(spa.ok, 'odświeżenie podstrony (/kalendarz) zwraca aplikację', String(spa.status));
const builtIn = await fetch(`${base}/.auth/login/github`, { redirect: 'manual' });
check(builtIn.status === 404, 'wbudowane logowanie SWA wyłączone', String(builtIn.status));

// Adres klienta: API bierze z x-forwarded-for pierwszy adres publiczny od prawej
// (src/http/clientIp.ts). Sprawdzamy na prawdziwej platformie, że podróbka klienta tego nie zmienia
// i że platforma nie dopisuje własnych adresów publicznych (wtedy wszyscy mieliby jeden adres).
type Kind = 'test' | 'private' | 'public' | 'invalid';
const xff = async (headers: Record<string, string> = {}) =>
  (
    (await (await fetch(`${base}/api/health`, { headers })).json()) as {
      ip?: Record<string, Kind[]>;
    }
  ).ip?.['x-forwarded-for'] ?? [];
const plain = await xff();
const spoofed = await xff({ 'x-forwarded-for': '198.51.100.1' });
console.log(`  x-forwarded-for: ${JSON.stringify(plain)} / z podróbką: ${JSON.stringify(spoofed)}`);
const picked = [...spoofed].reverse().find((k) => k === 'public' || k === 'test');
check(plain.length > 0, 'API dostaje x-forwarded-for');
check(picked === 'public', 'podróbka klienta nie zmienia adresu do limitów prób', picked ?? 'brak');
check(
  plain.filter((k) => k === 'public').length === 1,
  'platforma dopisuje dokładnie jeden adres publiczny (klienta)',
  JSON.stringify(plain),
);

const json = { 'content-type': 'application/json', origin: base };
const res = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: json,
  body: JSON.stringify({ login, password }),
});
const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-session='));
check(res.ok, 'logowanie', String(res.status));
check(Boolean(setCookie), 'platforma przepuszcza ciasteczko sesji (Set-Cookie)');
if (setCookie) {
  const attrs = setCookie.toLowerCase();
  for (const a of ['httponly', 'secure', 'samesite=strict', 'path=/']) {
    check(attrs.includes(a), `atrybut ${a}`);
  }
  const cookie = setCookie.split(';')[0]!;
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
  check(me.ok, 'sesja działa (/api/auth/me)', String(me.status));
  const out = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: { ...json, cookie },
    body: '{}',
  });
  check(out.ok, 'wylogowanie', String(out.status));
  const after = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
  check(after.status === 401, 'po wylogowaniu sesja nieważna', String(after.status));
}

console.log(failed ? `\n${failed} sprawdzeń nie przeszło.` : '\nWszystko działa.');
process.exit(failed ? 1 : 0);

export {};
