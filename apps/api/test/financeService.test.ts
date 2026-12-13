import { studentInputSchema } from '@panel/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CalendarService, LessonDoc } from '../src/calendar/service';
import type { FinanceService } from '../src/finance/service';
import { HttpError } from '../src/http/errors';
import {
  getCalendarService,
  getFinanceService,
  getStudentsService,
  setTenantStoreForTests,
} from '../src/services';
import { MemoryTenantStore } from './memoryTenantStore';

const T = 'tenant-1';
let now = new Date('2026-12-13T10:00:00Z');
let store: MemoryTenantStore;
let cal: CalendarService;
let fin: FinanceService;
let chem: string;
let ola: string;
let kacper: string;

async function expectHttp(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).code).toBe(code);
  return err as HttpError;
}

beforeEach(async () => {
  now = new Date('2026-12-13T10:00:00Z');
  store = new MemoryTenantStore();
  setTenantStoreForTests(store, () => now);
  const students = getStudentsService();
  cal = getCalendarService();
  fin = getFinanceService();
  chem = (await students.createSubject(T, { name: 'Chemia', color: '#2563EB' })).id;
  const mk = async (firstName: string) =>
    (
      await students.createStudent(
        T,
        studentInputSchema.parse({
          firstName,
          subjectRates: [{ subjectId: chem, hourlyRateGr: 20000, defaultLessonMinutes: 60 }],
          startDate: '2026-09-01',
        }),
      )
    ).id;
  ola = await mk('Ola');
  kacper = await mk('Kacper');
});

/** Zajęcia 60 min po 200 zł w podanym dniu (w przeszłości względem `now`). */
async function lesson(date: string, studentId = ola, startTime = '17:00'): Promise<LessonDoc> {
  const saved = now;
  now = new Date(`${date}T08:00:00Z`);
  const { lessons } = await cal.create(T, {
    studentId,
    subjectId: chem,
    date,
    startTime,
    durationMinutes: 60,
    priceOverrideGr: null,
    notes: null,
    repeat: null,
    ignoreConflicts: true,
  });
  now = saved;
  return lessons[0]!;
}

async function complete(l: LessonDoc) {
  return cal.setStatus(T, l.id, {
    version: l._etag!,
    status: 'completed',
    billing: null,
    cancelledBy: null,
    statusNote: null,
  });
}

const pay = (amountGr: number, over: Record<string, unknown> = {}) =>
  fin.createPayment(T, {
    studentId: ola,
    amountGr,
    receivedOn: '2026-12-10',
    method: 'transfer',
    note: null,
    allocations: null,
    ...over,
  });

const charges = async (studentId = ola) =>
  Object.fromEntries(
    (await fin.listCharges(T, { studentId }))
      .filter((c) => !c.voidedAt)
      .map((c) => [c.lessonId ?? c.id, c.paidGr]),
  );

async function expectConsistent() {
  const c = await fin.consistency(T);
  expect(c).toEqual({ ok: true, problems: [], overdrawn: [] });
}

describe('należności z zajęć', () => {
  it('przeprowadzone zajęcia tworzą należność w cenie zajęć; planowane nie są przychodem', async () => {
    const a = await lesson('2026-12-01');
    await lesson('2026-12-20');
    const done = await complete(a);
    expect(done.chargeId).toBeTruthy();
    const list = await fin.listCharges(T, {});
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      lessonId: a.id,
      amountGr: 20000,
      paidGr: 0,
      source: 'lesson_completed',
      accrualDate: '2026-12-01',
    });
    const s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ accruedGr: 20000, receivedGr: 0, debtGr: 20000, creditGr: 0 });
  });

  it('niezrealizowane płatne: należność z kwoty decyzji; niepłatne: brak należności', async () => {
    const a = await lesson('2026-12-01');
    const b = await lesson('2026-12-02');
    await cal.setStatus(T, a.id, {
      version: a._etag!,
      status: 'no_show',
      billing: { billable: true, amountGr: 10000 },
      cancelledBy: null,
      statusNote: null,
    });
    const nb = await cal.setStatus(T, b.id, {
      version: b._etag!,
      status: 'cancelled',
      billing: { billable: false },
      cancelledBy: 'student',
      statusNote: null,
    });
    expect(nb.chargeId).toBeNull();
    const list = await fin.listCharges(T, {});
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ amountGr: 10000, source: 'lesson_no_show' });
  });

  it('zmiana samej notatki statusu nie zmienia należności ani jej rozliczeń', async () => {
    const a = await complete(await lesson('2026-12-01'));
    await pay(5000);
    const again = await cal.setStatus(T, a.id, {
      version: a._etag!,
      status: 'completed',
      billing: null,
      cancelledBy: null,
      statusNote: 'poprawka',
    });
    expect(again.chargeId).toBe(a.chargeId);
    expect(await charges()).toEqual({ [a.id]: 5000 });
  });
});

describe('płatności', () => {
  it('FIFO: wpłata pokrywa najstarsze należności, nadwyżka zostaje przedpłatą', async () => {
    const a = await complete(await lesson('2026-12-01'));
    const b = await complete(await lesson('2026-12-03'));
    const p = await pay(30000);
    expect(p.allocations).toEqual([
      { chargeId: a.chargeId, amountGr: 20000 },
      { chargeId: b.chargeId, amountGr: 10000 },
    ]);
    expect(await charges()).toEqual({ [a.id]: 20000, [b.id]: 10000 });
    const p2 = await pay(25000, { receivedOn: '2026-12-12' });
    expect(p2.allocations).toEqual([{ chargeId: b.chargeId, amountGr: 10000 }]);
    const s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ accruedGr: 40000, receivedGr: 55000, debtGr: 0, creditGr: 15000 });
    expect(s.balances).toEqual([
      { studentId: ola, debtGr: 0, creditGr: 15000, unpaidCount: 0, oldestUnpaid: null },
    ]);
    await expectConsistent();
  });

  it('ręczne rozliczenie: wybrane zajęcia, walidacja kwot i ucznia', async () => {
    const a = await complete(await lesson('2026-12-01'));
    const b = await complete(await lesson('2026-12-03'));
    const k = await complete(await lesson('2026-12-03', kacper, '15:00'));
    const p = await pay(20000, { allocations: [{ chargeId: b.chargeId, amountGr: 20000 }] });
    expect(p.allocations).toEqual([{ chargeId: b.chargeId, amountGr: 20000 }]);
    expect(await charges()).toEqual({ [a.id]: 0, [b.id]: 20000 });
    // przekroczenie należności, cudza należność, suma większa niż wpłata
    await expectHttp(
      pay(30000, { allocations: [{ chargeId: a.chargeId, amountGr: 25000 }] }),
      'BAD_REQUEST',
    );
    await expectHttp(
      pay(30000, { allocations: [{ chargeId: k.chargeId, amountGr: 100 }] }),
      'BAD_REQUEST',
    );
    await expectHttp(
      pay(100, { allocations: [{ chargeId: a.chargeId, amountGr: 200 }] }),
      'BAD_REQUEST',
    );
    // nieudane próby niczego nie zapisały
    expect((await fin.listPayments(T, {})).payments).toHaveLength(1);
    await expectConsistent();
  });

  it('zmiana rozliczenia płatności przenosi kwoty między zajęciami', async () => {
    const a = await complete(await lesson('2026-12-01'));
    const b = await complete(await lesson('2026-12-03'));
    const p = await pay(20000);
    expect(await charges()).toEqual({ [a.id]: 20000, [b.id]: 0 });
    await fin.setAllocations(T, p.id, p._etag!, [
      { chargeId: b.chargeId!, amountGr: 15000 },
      { chargeId: a.chargeId!, amountGr: 5000 },
    ]);
    expect(await charges()).toEqual({ [a.id]: 5000, [b.id]: 15000 });
    await expectHttp(fin.setAllocations(T, p.id, p._etag!, []), 'CONFLICT');
    const fresh = await fin.getPayment(T, p.id);
    await fin.setAllocations(T, p.id, fresh._etag!, []);
    expect(await charges()).toEqual({ [a.id]: 0, [b.id]: 0 });
    const s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ debtGr: 40000, creditGr: 20000 });
    await expectConsistent();
  });

  it('unieważnienie płatności przywraca dług i nie liczy się do wpływów', async () => {
    const a = await complete(await lesson('2026-12-01'));
    const p = await pay(20000);
    await fin.voidPayment(T, p.id, p._etag!, 'pomyłka');
    expect(await charges()).toEqual({ [a.id]: 0 });
    const s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ receivedGr: 0, debtGr: 20000, creditGr: 0 });
    const voided = await fin.getPayment(T, p.id);
    await expectHttp(fin.voidPayment(T, p.id, voided._etag!, null), 'BAD_REQUEST');
    await expectConsistent();
  });

  it('nie można zarejestrować płatności dla nieistniejącego ucznia', async () => {
    await expectHttp(pay(100, { studentId: 'nope' }), 'VALIDATION_ERROR');
  });
});

describe('przedpłaty', () => {
  it('przedpłata automatycznie opłaca kolejne przeprowadzone zajęcia', async () => {
    const p = await pay(50000);
    expect(p.allocations).toEqual([]);
    const a = await complete(await lesson('2026-12-01'));
    const b = await complete(await lesson('2026-12-03'));
    const c = await complete(await lesson('2026-12-05'));
    expect(await charges()).toEqual({ [a.id]: 20000, [b.id]: 20000, [c.id]: 10000 });
    const s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ debtGr: 10000, creditGr: 0 });
    await expectConsistent();
  });

  it('cofnięcie statusu zajęć zwalnia wpłatę, która pokrywa inne zaległości', async () => {
    const a = await complete(await lesson('2026-12-01'));
    const b = await complete(await lesson('2026-12-03'));
    await pay(20000);
    expect(await charges()).toEqual({ [a.id]: 20000, [b.id]: 0 });
    // zajęcia 1.12 jednak odwołane bez opłaty: wpłata przechodzi na zajęcia 3.12
    await cal.setStatus(T, a.id, {
      version: a._etag!,
      status: 'cancelled',
      billing: { billable: false },
      cancelledBy: 'tutor',
      statusNote: null,
    });
    expect(await charges()).toEqual({ [b.id]: 20000 });
    const all = await fin.listCharges(T, {});
    expect(all.find((c) => c.lessonId === a.id)).toMatchObject({
      voidedAt: expect.any(String),
      paidGr: 0,
    });
    await expectConsistent();
  });

  it('powrót do zaplanowanych bez innych zaległości zostawia przedpłatę', async () => {
    const a = await complete(await lesson('2026-12-01'));
    await pay(20000);
    const back = await cal.setStatus(T, a.id, {
      version: (await cal.getLesson(T, a.id))._etag!,
      status: 'planned',
      billing: null,
      cancelledBy: null,
      statusNote: null,
    });
    expect(back.chargeId).toBeNull();
    const s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ accruedGr: 0, receivedGr: 20000, debtGr: 0, creditGr: 20000 });
    await expectConsistent();
  });
});

describe('zwroty', () => {
  it('zwrot tylko z przedpłaty, od najnowszej wpłaty; unieważnienie przywraca przedpłatę', async () => {
    await pay(10000, { receivedOn: '2026-12-01' });
    const p2 = await pay(10000, { receivedOn: '2026-12-05' });
    await expectHttp(
      fin.createRefund(T, {
        studentId: ola,
        amountGr: 20001,
        refundedOn: '2026-12-12',
        method: 'transfer',
        note: null,
      }),
      'BAD_REQUEST',
    );
    const r = await fin.createRefund(T, {
      studentId: ola,
      amountGr: 15000,
      refundedOn: '2026-12-12',
      method: 'transfer',
      note: null,
    });
    expect(r.sources[0]).toEqual({ paymentId: p2.id, amountGr: 10000 });
    let s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ receivedGr: 5000, refundedGr: 15000, creditGr: 5000 });
    // płatności z wypłaconym zwrotem nie można unieważnić
    const p2now = await fin.getPayment(T, p2.id);
    await expectHttp(fin.voidPayment(T, p2.id, p2now._etag!, null), 'BAD_REQUEST');
    await fin.voidRefund(T, r.id, r._etag!);
    s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ receivedGr: 20000, refundedGr: 0, creditGr: 20000 });
    await expectConsistent();
  });
});

describe('należności ręczne', () => {
  it('tworzenie z pokryciem z przedpłaty i unieważnienie; należności z zajęć nie da się unieważnić', async () => {
    await pay(3000);
    const c = await fin.createCharge(T, {
      studentId: ola,
      amountGr: 5000,
      accrualDate: '2026-12-10',
      description: 'Zbiór zadań',
    });
    expect(c).toMatchObject({ source: 'manual', paidGr: 3000, lessonId: null });
    await fin.voidCharge(T, c.id, c._etag!, null);
    let s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ accruedGr: 0, debtGr: 0, creditGr: 3000 });
    const l = await complete(await lesson('2026-12-01'));
    const lc = (await fin.listCharges(T, {})).find((x) => x.lessonId === l.id)!;
    await expectHttp(fin.voidCharge(T, lc.id, lc._etag!, null), 'BAD_REQUEST');
    s = await fin.summary(T, '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ debtGr: 17000, creditGr: 0 });
    await expectConsistent();
  });
});

describe('izolacja i spójność', () => {
  it('inny tenant nie widzi rozliczeń', async () => {
    await complete(await lesson('2026-12-01'));
    await pay(5000);
    expect(await fin.listCharges('tenant-2', {})).toEqual([]);
    expect((await fin.listPayments('tenant-2', {})).payments).toEqual([]);
    await expectHttp(
      fin.getPayment('tenant-2', (await fin.listPayments(T, {})).payments[0]!.id),
      'NOT_FOUND',
    );
  });

  it('kontrola spójności wykrywa rozjechane paidGr', async () => {
    const a = await complete(await lesson('2026-12-01'));
    const c = (await fin.listCharges(T, {}))[0]!;
    await store.replace({ ...c, paidGr: 100 }, c._etag!);
    const res = await fin.consistency(T);
    expect(res.ok).toBe(false);
    expect(res.problems).toEqual([{ chargeId: a.chargeId, paidGr: 100, allocatedGr: 0 }]);
  });
});
