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

// Adres klienta: które nagłówki ustawia platforma, a które może podrobić klient.
type IpShape = Record<string, boolean[]>;
const ipShape = async (headers: Record<string, string> = {}) =>
  ((await (await fetch(`${base}/api/health`, { headers })).json()) as { ip?: IpShape }).ip;
const plain = await ipShape();
check(plain !== undefined, 'API odpowiada');
const spoofed = await ipShape({
  'x-forwarded-for': '198.51.100.1',
  'x-azure-clientip': '198.51.100.2',
  'x-azure-socketip': '198.51.100.3',
  'x-client-ip': '198.51.100.4',
});
const trusted: string[] = [];
console.log('  nagłówki IP (bez podróbki / z podróbką):');
for (const name of ['x-azure-socketip', 'x-azure-clientip', 'x-client-ip', 'x-forwarded-for']) {
  const a = plain?.[name];
  const b = spoofed?.[name];
  let verdict: string;
  if (!a) verdict = 'platforma go nie ustawia';
  else if (!b) verdict = 'platforma usuwa podróbkę, ale nagłówek znika';
  else if (b.every((x) => !x)) {
    verdict = 'platforma nadpisuje podróbkę: wiarygodny';
    trusted.push(name);
  } else if (b.at(-1) === false) {
    verdict = 'platforma dopisuje prawdziwy adres na końcu: wiarygodna ostatnia pozycja';
    trusted.push(`${name} (ostatnia pozycja)`);
  } else verdict = 'klient może go podrobić: NIEWIARYGODNY';
  console.log(
    `    ${name}: ${JSON.stringify(a ?? null)} / ${JSON.stringify(b ?? null)} → ${verdict}`,
  );
}
check(trusted.length > 0, 'jest wiarygodne źródło adresu klienta', trusted.join(', ') || 'brak');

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
