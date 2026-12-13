/**
 * Adres klienta do limitów prób (logowanie, kalendarz .ics, potwierdzanie hasłem).
 *
 * Pomiar na Azure Static Web Apps (13.12.2026, scripts/smoke.ts): platforma nie ustawia
 * x-azure-clientip ani x-client-ip (klient może je podać sam, więc ich nie czytamy), a do
 * x-forwarded-for DOPISUJE na końcu swoje pozycje i zostawia to, co przysłał klient.
 * Dlatego idziemy od prawej i bierzemy pierwszy adres publiczny: wpisy dodane przez
 * infrastrukturę Azure są adresami wewnętrznymi, a podróbki klienta stoją po lewej.
 */
export type IpKind = 'test' | 'private' | 'public' | 'invalid';

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Sam adres, bez portu ("1.2.3.4:443", "[2001:db8::1]:443"). */
export function stripPort(raw: string): string {
  const s = raw.trim();
  const v6 = /^\[([^\]]+)\](?::\d+)?$/.exec(s);
  if (v6) return v6[1]!;
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(s);
  return v4 ? v4[1]! : s;
}

export function classifyIp(raw: string): IpKind {
  const ip = stripPort(raw).toLowerCase();
  const m = IPV4.exec(ip);
  if (m) {
    const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if ([a, b, c, Number(m[4])].some((n) => n > 255)) return 'invalid';
    if (a === 198 && b === 51 && c === 100) return 'test'; // TEST-NET-2 (diagnostyka smoke)
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127) // CGNAT, używany wewnątrz chmur
    ) {
      return 'private';
    }
    return 'public';
  }
  if (!/^[0-9a-f:.]+$/.test(ip) || !ip.includes(':')) return 'invalid';
  if (ip === '::1' || ip === '::' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip)) return 'private';
  if (ip.startsWith('::ffff:')) return classifyIp(ip.slice(7));
  return 'public';
}

export function clientIpFrom(forwardedFor: string | null): string {
  const parts = (forwardedFor ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const kind = classifyIp(parts[i]!);
    if (kind === 'public' || kind === 'test') return stripPort(parts[i]!).slice(0, 64);
  }
  // tylko adresy wewnętrzne (lokalnie, testy): ostatni dopisany
  const last = parts.at(-1);
  return last ? stripPort(last).slice(0, 64) : 'unknown';
}
