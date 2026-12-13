import { describe, expect, it } from 'vitest';
import { classifyIp, clientIpFrom } from '../src/http/clientIp';

describe('adres klienta (x-forwarded-for na Azure Static Web Apps)', () => {
  it('rodzaje adresów', () => {
    expect(classifyIp('10.0.0.4')).toBe('private');
    expect(classifyIp('172.20.1.1:5000')).toBe('private');
    expect(classifyIp('100.64.0.1')).toBe('private');
    expect(classifyIp('169.254.1.2')).toBe('private');
    expect(classifyIp('83.12.4.5:443')).toBe('public');
    expect(classifyIp('198.51.100.7')).toBe('test');
    expect(classifyIp('[2a01:110::1]:443')).toBe('public');
    expect(classifyIp('fd00::1')).toBe('private');
    expect(classifyIp('::ffff:10.1.1.1')).toBe('private');
    expect(classifyIp('nie-adres')).toBe('invalid');
  });

  it('bierze pierwszy adres publiczny od prawej, więc podróbka z lewej nie działa', () => {
    // kształt zmierzony na SWA: [podróbka klienta, adres klienta, wpis wewnętrzny]
    expect(clientIpFrom('198.51.100.1, 83.12.4.5:51234, 10.0.0.9')).toBe('83.12.4.5');
    expect(clientIpFrom('8.8.8.8, 83.12.4.5, 10.0.0.9')).toBe('83.12.4.5');
    expect(clientIpFrom('83.12.4.5:51234, 10.0.0.9')).toBe('83.12.4.5');
  });

  it('bez adresu publicznego (lokalnie): ostatni wpis; bez nagłówka: unknown', () => {
    expect(clientIpFrom('127.0.0.1')).toBe('127.0.0.1');
    expect(clientIpFrom(null)).toBe('unknown');
  });

  it('nie czyta nagłówków, które klient może podać sam', async () => {
    const { clientIp } = await import('../src/http/route');
    const req = new Request('https://x/api/health', {
      headers: { 'x-azure-clientip': '1.1.1.1', 'x-forwarded-for': '83.12.4.5, 10.0.0.9' },
    });
    expect(clientIp(req as never)).toBe('83.12.4.5');
  });
});
