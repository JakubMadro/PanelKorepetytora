/**
 * Subskrybowany kalendarz iCalendar (RFC 5545) dla iPhone'a i innych kalendarzy (docs/ETAP1, 7.5).
 * Bez zewnętrznej biblioteki: potrzebny jest tylko mały, dobrze przetestowany podzbiór formatu.
 */

export interface IcsEvent {
  uid: string;
  /** Lokalna data i godzina w strefie Europe/Warsaw. */
  date: string;
  startTime: string;
  endTime: string;
  /** Data końca (inna niż `date`, gdy zajęcia kończą się po północy). */
  endDate: string;
  summary: string;
  description: string | null;
  cancelled: boolean;
  /** Chwila ostatniej zmiany (ISO, UTC): LAST-MODIFIED i SEQUENCE. */
  updatedAt: string;
}

/** Strefa czasowa Polski z regułami UE (ostatnia niedziela marca i października). */
const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Warsaw',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/** Znaki specjalne w wartościach tekstowych (RFC 5545, 3.3.11). */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Zawijanie linii do 75 bajtów UTF-8 bez rozcinania znaków (RFC 5545, 3.1). */
/** Długość tekstu w bajtach UTF-8. */
export function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

export function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = utf8Length(ch);
    const limit = parts.length === 0 ? 75 : 74; // kolejne linie zaczynają się spacją
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const local = (date: string, time: string) =>
  `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
const utcStamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z');

export function buildIcs(opts: { name: string; events: IcsEvent[]; now: Date }): string {
  const stamp = utcStamp(opts.now.toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Panel korepetytora//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(opts.name)}`,
    'X-WR-TIMEZONE:Europe/Warsaw',
    // podpowiedź odświeżania; iOS i tak decyduje sam (docs/ETAP1, 7.5)
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...VTIMEZONE,
  ];
  for (const e of opts.events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `LAST-MODIFIED:${utcStamp(e.updatedAt)}`,
      // rośnie przy każdej zmianie zajęć, więc kalendarz aktualizuje istniejące wydarzenie
      `SEQUENCE:${Math.max(0, Math.floor((Date.parse(e.updatedAt) - Date.UTC(2026, 0, 1)) / 1000))}`,
      `DTSTART;TZID=Europe/Warsaw:${local(e.date, e.startTime)}`,
      `DTEND;TZID=Europe/Warsaw:${local(e.endDate, e.endTime)}`,
      `SUMMARY:${escapeIcsText(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${escapeIcsText(e.description)}`] : []),
      `STATUS:${e.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}
