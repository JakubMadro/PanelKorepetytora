import { describe, expect, it } from 'vitest';
import { generateTemporaryPassword } from '../src/features/admin/api';
import { describeUserAgent, formatInstant } from '../src/lib/format';

describe('formatowanie w interfejsie', () => {
  it('pokazuje czas w strefie Europe/Warsaw', () => {
    expect(formatInstant('2026-07-01T15:00:00.000Z')).toBe('01.07.2026 17:00');
    expect(formatInstant(null, 'nigdy')).toBe('nigdy');
  });
  it('opisuje urządzenie', () => {
    expect(
      describeUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari · iOS');
    expect(describeUserAgent(null)).toBeNull();
  });
});

describe('hasło tymczasowe', () => {
  it('ma 19 znaków, 4 grupy i spełnia minimalną długość', () => {
    const p = generateTemporaryPassword();
    expect(p).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
    expect(p).not.toMatch(/[01lIoO]/);
  });
});
