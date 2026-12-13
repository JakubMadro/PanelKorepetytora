import { formatDateTimePL } from '@panel/domain';

export function formatInstant(iso: string | null | undefined, fallback = '–'): string {
  return iso ? formatDateTimePL(iso) : fallback;
}

/** Krótki opis urządzenia z nagłówka User-Agent (bez zewnętrznych bibliotek). */
export function describeUserAgent(ua: string | null): string | null {
  if (!ua) return null;
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : null;
  return [browser, os].filter(Boolean).join(' · ') || null;
}
