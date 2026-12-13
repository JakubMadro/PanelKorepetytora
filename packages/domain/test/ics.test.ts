import { describe, expect, it } from 'vitest';
import { buildIcs, escapeIcsText, foldIcsLine, utf8Length } from '../src/ics';

const event = {
  uid: '0190-abc@panel-korepetytora',
  date: '2026-12-15',
  startTime: '17:00',
  endTime: '18:30',
  endDate: '2026-12-15',
  summary: 'Chemia: Ola N.',
  description: null,
  cancelled: false,
  updatedAt: '2026-12-13T10:00:05.123Z',
};

describe('iCalendar', () => {
  it('kalendarz z wydarzeniem w strefie Europe/Warsaw', () => {
    const ics = buildIcs({
      name: 'Korepetycje',
      events: [event],
      now: new Date('2026-12-13T11:00:00Z'),
    });
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(lines).toContain('BEGIN:VTIMEZONE');
    expect(lines).toContain('TZID:Europe/Warsaw');
    expect(lines).toContain('DTSTART;TZID=Europe/Warsaw:20261215T170000');
    expect(lines).toContain('DTEND;TZID=Europe/Warsaw:20261215T183000');
    expect(lines).toContain('DTSTAMP:20261213T110000Z');
    expect(lines).toContain('LAST-MODIFIED:20261213T100005Z');
    expect(lines).toContain('STATUS:CONFIRMED');
    expect(lines).toContain('UID:0190-abc@panel-korepetytora');
    expect(lines).not.toContain('DESCRIPTION:');
    // każda linia mieści się w 75 bajtach
    for (const l of lines) expect(utf8Length(l)).toBeLessThanOrEqual(75);
  });

  it('odwołane zajęcia mają STATUS:CANCELLED, a zmiana podnosi SEQUENCE', () => {
    const a = buildIcs({ name: 'K', events: [event], now: new Date() });
    const b = buildIcs({
      name: 'K',
      events: [{ ...event, cancelled: true, updatedAt: '2026-12-14T10:00:00Z' }],
      now: new Date(),
    });
    const seq = (s: string) => Number(/SEQUENCE:(\d+)/.exec(s)![1]);
    expect(b).toContain('STATUS:CANCELLED');
    expect(seq(b)).toBeGreaterThan(seq(a));
  });

  it('długość UTF-8', () => {
    expect(utf8Length('aż😀')).toBe(1 + 2 + 4);
  });

  it('znaki specjalne i polskie litery', () => {
    expect(escapeIcsText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    const long = 'DESCRIPTION:' + 'Zażółć gęślą jaźń, '.repeat(10);
    const folded = foldIcsLine(long);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(utf8Length(p)).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(' '))).toBe(true);
    // rozwinięcie daje oryginał
    expect(folded.replace(/\r\n /g, '')).toBe(long);
  });
});
