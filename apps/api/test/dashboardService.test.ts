import { studentInputSchema } from '@panel/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LessonDoc } from '../src/calendar/service';
import {
  getCalendarService,
  getDashboardService,
  getFinanceService,
  getReportsService,
  getStudentsService,
  setTenantStoreForTests,
} from '../src/services';
import { MemoryTenantStore } from './memoryTenantStore';

const T = 'tenant-1';
// niedziela 13.12.2026, 11:00 w Warszawie
const NOW = new Date('2026-12-13T10:00:00Z');
let now = NOW;
let ola: string;
let chem: string;

beforeEach(async () => {
  now = NOW;
  setTenantStoreForTests(new MemoryTenantStore(), () => now);
  const students = getStudentsService();
  chem = (await students.createSubject(T, { name: 'Chemia', color: '#2563EB' })).id;
  ola = (
    await students.createStudent(
      T,
      studentInputSchema.parse({
        firstName: 'Ola',
        subjectRates: [{ subjectId: chem, hourlyRateGr: 20000, defaultLessonMinutes: 60 }],
        startDate: '2026-09-01',
      }),
    )
  ).id;
  await students.createStudent(
    T,
    studentInputSchema.parse({
      firstName: 'Kacper',
      status: 'inactive',
      subjectRates: [{ subjectId: chem, hourlyRateGr: 20000, defaultLessonMinutes: 60 }],
      startDate: '2026-09-01',
    }),
  );
});

async function lesson(date: string, startTime = '10:00', durationMinutes = 60): Promise<LessonDoc> {
  const { lessons } = await getCalendarService().create(T, {
    studentId: ola,
    subjectId: chem,
    date,
    startTime,
    durationMinutes,
    priceOverrideGr: null,
    notes: null,
    repeat: null,
    ignoreConflicts: true,
  });
  return lessons[0]!;
}

const status = (l: LessonDoc, s: 'completed' | 'cancelled', billable = false) =>
  getCalendarService().setStatus(T, l.id, {
    version: l._etag!,
    status: s,
    billing:
      s === 'cancelled'
        ? billable
          ? { billable: true, amountGr: 10000 }
          : { billable: false }
        : null,
    cancelledBy: s === 'cancelled' ? 'student' : null,
    statusNote: null,
  });

const query = {
  from: '2026-12-01',
  to: '2026-12-31',
  prevFrom: '2026-11-01',
  prevTo: '2026-11-30',
};

describe('pulpit', () => {
  it('liczy okres, porównanie, zajęcia bez statusu, najbliższe i prognozę', async () => {
    await status(await lesson('2026-11-20'), 'completed');
    await status(await lesson('2026-12-01', '10:00', 90), 'completed');
    await status(await lesson('2026-12-03'), 'cancelled', true);
    await status(await lesson('2026-12-04'), 'cancelled');
    await lesson('2026-12-05'); // minęło, bez statusu
    await lesson('2026-12-13', '10:00'); // skończyło się dokładnie teraz
    await lesson('2026-12-13', '18:00');
    await lesson('2026-12-20');
    await lesson('2027-01-20'); // poza 4 tygodniami prognozy
    const fin = getFinanceService();
    await fin.createPayment(T, {
      studentId: ola,
      amountGr: 25000,
      receivedOn: '2026-12-10',
      method: 'cash',
      note: null,
      allocations: null,
    });
    const voided = await fin.createPayment(T, {
      studentId: ola,
      amountGr: 99900,
      receivedOn: '2026-12-11',
      method: 'cash',
      note: null,
      allocations: [],
    });
    await fin.voidPayment(T, voided.id, voided._etag!, null);

    const d = await getDashboardService().get(T, query);
    expect(d.finance).toMatchObject({ accruedGr: 40000, receivedGr: 25000 });
    // 200 (11.20) + 300 (12.01) + 100 (12.03) − 250 wpłaty
    expect(d.finance.debtGr).toBe(35000);
    expect(d.prevAccruedGr).toBe(20000);
    expect(d.lessons).toEqual({
      completed: 1,
      completedMinutes: 90,
      planned: 4,
      cancelled: 2,
      cancelledBillable: 1,
      noShow: 0,
    });
    expect(d.activeStudents).toBe(1);
    expect(d.unmarkedCount).toBe(2);
    expect(d.unmarked.map((l) => l.date)).toEqual(['2026-12-05', '2026-12-13']);
    expect(d.upcoming.map((l) => `${l.date} ${l.startTime}`)).toEqual(
      ['2026-12-13 18:00', '2026-12-20 10:00', '2027-01-20 10:00'].slice(0, 2),
    );
    expect(d.forecastGr).toBe(40000);
    expect(d.forecastTo).toBe('2027-01-10');
    expect(d.year).toBe(2026);
    expect(d.monthly).toHaveLength(12);
    expect(d.monthly[10]).toEqual({ month: '2026-11', accruedGr: 20000, receivedGr: 0 });
    expect(d.monthly[11]).toEqual({ month: '2026-12', accruedGr: 40000, receivedGr: 25000 });
    expect(d.recentPayments.map((p) => p.amountGr)).toEqual([25000]);
  });

  it('pusty pulpit dla nowego konta i izolacja najemców', async () => {
    await status(await lesson('2026-12-01'), 'completed');
    const d = await getDashboardService().get('tenant-2', query);
    expect(d).toMatchObject({
      unmarkedCount: 0,
      upcoming: [],
      forecastGr: 0,
      activeStudents: 0,
      recentPayments: [],
    });
    expect(d.finance.accruedGr).toBe(0);
    expect(d.monthly.every((m) => m.accruedGr === 0 && m.receivedGr === 0)).toBe(true);
  });

  it('raport: fakty roku i poprzedniego, bez zaplanowanych i unieważnionych', async () => {
    await status(await lesson('2025-12-01'), 'completed');
    await status(await lesson('2026-12-01', '10:00', 90), 'completed');
    await status(await lesson('2026-12-03'), 'cancelled', true);
    await lesson('2026-12-20');
    const fin = getFinanceService();
    const p = await fin.createPayment(T, {
      studentId: ola,
      amountGr: 70000,
      receivedOn: '2026-12-10',
      method: 'cash',
      note: null,
      allocations: null,
    });
    await fin.createRefund(T, {
      studentId: ola,
      amountGr: 1000,
      refundedOn: '2026-12-11',
      method: 'cash',
      note: null,
    });
    const voided = await fin.createPayment(T, {
      studentId: ola,
      amountGr: 500,
      receivedOn: '2026-12-11',
      method: 'cash',
      note: null,
      allocations: [],
    });
    await fin.voidPayment(T, voided.id, voided._etag!, null);
    const r = await getReportsService().get(T, 2026);
    expect(r.year).toBe(2026);
    expect(r.accrued.map((a) => [a.year, a.month, a.amountGr, a.subjectId === chem])).toEqual(
      expect.arrayContaining([
        [2025, 12, 20000, true],
        [2026, 12, 30000, true],
        [2026, 12, 10000, true],
      ]),
    );
    expect(r.accrued).toHaveLength(3);
    expect(r.cash.map((c) => c.amountGr).sort((a, b) => a - b)).toEqual([-1000, p.amountGr]);
    expect(r.lessons.map((l) => [l.year, l.status, l.billable, l.minutes])).toEqual(
      expect.arrayContaining([
        [2025, 'completed', true, 60],
        [2026, 'completed', true, 90],
        [2026, 'cancelled', true, 60],
      ]),
    );
    expect(r.lessons).toHaveLength(3);
    expect((await getReportsService().get('tenant-2', 2026)).accrued).toEqual([]);
  });
});
