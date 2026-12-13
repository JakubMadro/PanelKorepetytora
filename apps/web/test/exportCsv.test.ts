import type { DataExport } from '@panel/contracts';
import { describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { csvFileName, exportCsv } from '@/features/settings/exportCsv';

const base = { createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' };
const data = {
  app: 'panel-korepetytora',
  formatVersion: 1,
  exportedAt: '2026-12-13T10:00:00.000Z',
  subjects: [{ id: 's1', name: 'Chemia', color: '#2563EB', archived: false, ...base }],
  students: [
    {
      id: 'u1',
      firstName: 'Ola',
      lastName: 'Nowak',
      phone: '+48 600 100 200',
      email: null,
      subjectRates: [{ subjectId: 's1', hourlyRateGr: 20050, defaultLessonMinutes: 60 }],
      defaultSubjectId: 's1',
      preferredSlots: [],
      startDate: '2026-09-01',
      status: 'active',
      notes: 'Matura; poziom rozszerzony',
      rateHistory: [],
      archivedAt: null,
      anonymizedAt: null,
      ...base,
    },
  ],
  series: [],
  lessons: [
    {
      id: 'l1',
      studentId: 'u1',
      subjectId: 's1',
      seriesId: null,
      date: '2026-12-01',
      startTime: '16:00',
      endTime: '17:00',
      startsAt: '2026-12-01T15:00:00.000Z',
      endsAt: '2026-12-01T16:00:00.000Z',
      durationMinutes: 60,
      hourlyRateGr: 20050,
      priceGr: 20050,
      priceOverridden: false,
      status: 'completed',
      billing: null,
      cancelledBy: null,
      statusNote: null,
      detached: false,
      notes: null,
      chargeId: 'c1',
      ...base,
    },
  ],
  charges: [
    {
      id: 'c1',
      studentId: 'u1',
      lessonId: 'l1',
      subjectId: 's1',
      source: 'lesson_completed',
      description: null,
      amountGr: 20050,
      paidGr: 10000,
      status: 'partial',
      accrualDate: '2026-12-01',
      voidedAt: null,
      voidReason: null,
      createdAt: base.createdAt,
    },
  ],
  payments: [
    {
      id: 'p1',
      studentId: 'u1',
      amountGr: 30000,
      receivedOn: '2026-12-05',
      method: 'blik',
      note: null,
      allocations: [{ chargeId: 'c1', amountGr: 10000 }],
      refundedGr: 0,
      unallocatedGr: 20000,
      voidedAt: null,
      voidReason: null,
      createdAt: base.createdAt,
    },
  ],
  refunds: [],
} as DataExport;

const lines = (csv: string) =>
  csv
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split('\r\n');

describe('eksport CSV', () => {
  const t = i18n.t.bind(i18n);

  it('uczniowie: stawki czytelnie, ochrona przed formułami, cudzysłów dla średnika', () => {
    const [head, row] = lines(exportCsv(data, 'students', t));
    expect(head).toBe('Imię;Nazwisko;Telefon;E-mail;Przedmioty i stawki;Od kiedy;Status;Notatki');
    expect(row).toBe(
      'Ola;Nowak;\'+48 600 100 200;;Chemia 200,50\u00a0zł/h;01.09.2026;Aktywny;"Matura; poziom rozszerzony"',
    );
  });

  it('zajęcia, płatności i należności w złotych z przecinkiem', () => {
    expect(lines(exportCsv(data, 'lessons', t))[1]).toBe(
      '01.12.2026;16:00;17:00;Ola Nowak;Chemia;60;200,50;Przeprowadzone;;',
    );
    expect(lines(exportCsv(data, 'payments', t))[1]).toBe(
      '05.12.2026;Ola Nowak;300;BLIK;100;200;0;;',
    );
    expect(lines(exportCsv(data, 'charges', t))[1]).toBe(
      '01.12.2026;Ola Nowak;Chemia;zajęcia;200,50;100;Częściowo;',
    );
    expect(csvFileName('payments', '2026-12-13')).toBe('platnosci-2026-12-13.csv');
  });
});
