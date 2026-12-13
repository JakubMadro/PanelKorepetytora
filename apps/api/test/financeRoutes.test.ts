import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { setConfigForTests } from '../src/config';
import { setAuthServiceForTests, setTenantStoreForTests } from '../src/services';
import { call, cookieOf, ORIGIN } from './http';
import { MemoryAuthStore } from './memoryAuthStore';
import { MemoryTenantStore } from './memoryTenantStore';

const TEMP = 'Bardzo-dlugie-haslo-42';
const PASS = 'Docelowe-haslo-2026!';
type Body = Record<string, unknown>;
const body = (res: { jsonBody?: unknown }) => res.jsonBody as Body;

async function sessionFor(service: AuthService, login: string, role: 'admin' | 'owner') {
  await service.createUser({ login, displayName: login, role, temporaryPassword: TEMP });
  const first = cookieOf(await call('auth-login', { body: { login, password: TEMP } }));
  return cookieOf(
    await call('auth-change-password', {
      cookie: first,
      body: { currentPassword: TEMP, newPassword: PASS },
    }),
  );
}

let marek: string;
let ewa: string;
let kuba: string;
let studentId: string;

beforeEach(async () => {
  setConfigForTests({
    cosmosEndpoint: 'x',
    cosmosKey: 'x',
    cosmosDatabase: 'x',
    appOrigins: [ORIGIN],
    cookieSameSite: 'Strict',
  });
  const auth = new AuthService({ store: new MemoryAuthStore(), sleep: async () => {} });
  setAuthServiceForTests(auth);
  setTenantStoreForTests(new MemoryTenantStore(), () => new Date('2026-12-13T10:00:00Z'));
  kuba = await sessionFor(auth, 'kuba', 'admin');
  marek = await sessionFor(auth, 'marek', 'owner');
  ewa = await sessionFor(auth, 'ewa', 'owner');
  const subj = await call('subjects-create', {
    cookie: marek,
    body: { name: 'Chemia', color: '#2563EB' },
  });
  const subjectId = (body(subj).subject as { id: string }).id;
  const st = await call('students-create', {
    cookie: marek,
    body: {
      firstName: 'Ola',
      subjectRates: [{ subjectId, hourlyRateGr: 20000, defaultLessonMinutes: 60 }],
      startDate: '2026-09-01',
    },
  });
  studentId = (body(st).student as { id: string }).id;
});

const payment = () => ({
  studentId,
  amountGr: 30000,
  receivedOn: '2026-12-10',
  method: 'blik',
});

describe('trasy finansów', () => {
  it('należność ręczna, płatność FIFO, podsumowanie, zwrot i unieważnienia', async () => {
    const ch = await call('charges-create', {
      cookie: marek,
      body: { studentId, amountGr: 20000, accrualDate: '2026-12-05', description: 'Materiały' },
    });
    expect(ch.status).toBe(201);
    const charge = body(ch).charge as Body;
    expect(charge).toMatchObject({ status: 'unpaid', paidGr: 0 });

    const pay = await call('payments-create', { cookie: marek, body: payment() });
    expect(pay.status).toBe(201);
    const p = body(pay).payment as Body;
    expect(p).toMatchObject({
      allocations: [{ chargeId: charge.id, amountGr: 20000 }],
      unallocatedGr: 10000,
      method: 'blik',
    });

    const list = await call('charges-list', { cookie: marek, query: { studentId } });
    expect((body(list).charges as Body[])[0]).toMatchObject({ status: 'paid', paidGr: 20000 });

    const sum = await call('finance-summary', {
      cookie: marek,
      query: { from: '2026-12-01', to: '2026-12-31' },
    });
    expect(body(sum)).toMatchObject({
      accruedGr: 20000,
      receivedGr: 30000,
      debtGr: 0,
      creditGr: 10000,
    });

    const ref = await call('refunds-create', {
      cookie: marek,
      body: { studentId, amountGr: 10000, refundedOn: '2026-12-12', method: 'cash' },
    });
    expect(ref.status).toBe(201);
    const refund = body(ref).refund as Body;
    const pays = await call('payments-list', { cookie: marek });
    expect(body(pays).refunds).toHaveLength(1);
    expect((body(pays).payments as Body[])[0]).toMatchObject({
      refundedGr: 10000,
      unallocatedGr: 0,
    });

    const vr = await call('refunds-void', {
      cookie: marek,
      params: { id: refund.id as string },
      body: { version: refund.version },
    });
    expect(body(vr).refund).toMatchObject({ voidedAt: expect.any(String) });

    const fresh = (body(await call('payments-list', { cookie: marek })).payments as Body[])[0]!;
    const vp = await call('payments-void', {
      cookie: marek,
      params: { id: fresh.id as string },
      body: { version: fresh.version, reason: 'Pomyłka' },
    });
    expect(body(vp).payment).toMatchObject({ voidReason: 'Pomyłka', allocations: [] });

    const cons = await call('finance-consistency', { cookie: marek });
    expect(body(cons)).toMatchObject({ ok: true });
  });

  it('ręczne rozliczenie i jego zmiana', async () => {
    const ch = body(
      await call('charges-create', {
        cookie: marek,
        body: { studentId, amountGr: 5000, accrualDate: '2026-12-05', description: 'Książka' },
      }),
    ).charge as Body;
    const p = body(
      await call('payments-create', {
        cookie: marek,
        body: { ...payment(), allocations: [] },
      }),
    ).payment as Body;
    expect(p).toMatchObject({ allocations: [], unallocatedGr: 30000 });
    const res = await call('payments-allocations', {
      cookie: marek,
      params: { id: p.id as string },
      body: { version: p.version, allocations: [{ chargeId: ch.id, amountGr: 5000 }] },
    });
    expect(res.status).toBe(200);
    expect(body(res).payment).toMatchObject({ unallocatedGr: 25000 });
    const tooMuch = await call('payments-allocations', {
      cookie: marek,
      params: { id: p.id as string },
      body: {
        version: (body(res).payment as Body).version,
        allocations: [{ chargeId: ch.id, amountGr: 6000 }],
      },
    });
    expect(tooMuch.status).toBe(400);
  });

  it('walidacja: kwota w groszach, metoda, zakres podsumowania', async () => {
    const bad = await call('payments-create', {
      cookie: marek,
      body: { ...payment(), amountGr: 10.5, method: 'czek' },
    });
    expect(bad.status).toBe(400);
    expect(body(bad).error).toMatchObject({ code: 'VALIDATION_ERROR' });
    const noRange = await call('finance-summary', { cookie: marek });
    expect(noRange.status).toBe(400);
    const lessonCharge = await call('charges-void', {
      cookie: marek,
      params: { id: '00000000-0000-4000-8000-000000000000' },
      body: { version: 'x' },
    });
    expect(lessonCharge.status).toBe(404);
  });

  it('dostęp: admin bez dostępu, inny korepetytor nie widzi danych, wymagany Origin', async () => {
    await call('payments-create', { cookie: marek, body: payment() });
    expect((await call('payments-list', { cookie: kuba })).status).toBe(403);
    expect((await call('payments-create', { cookie: kuba, body: payment() })).status).toBe(403);
    const other = await call('payments-list', { cookie: ewa });
    expect(body(other)).toEqual({ payments: [], refunds: [] });
    const foreign = await call('payments-create', { cookie: ewa, body: payment() });
    expect(foreign.status).toBe(400);
    expect((await call('payments-list')).status).toBe(401);
    const csrf = await call('payments-create', { cookie: marek, origin: null, body: payment() });
    expect(csrf.status).toBe(403);
  });

  it('pulpit: dane dla korepetytora, odmowa dla administratora, walidacja okresu', async () => {
    const q = {
      from: '2026-12-01',
      to: '2026-12-31',
      prevFrom: '2026-11-01',
      prevTo: '2026-11-30',
    };
    const ok = await call('dashboard', { cookie: marek, query: q });
    expect(ok.status).toBe(200);
    expect(body(ok)).toMatchObject({ activeStudents: 1, unmarkedCount: 0, year: 2026 });
    expect((await call('dashboard', { cookie: kuba, query: q })).status).toBe(403);
    const bad = await call('dashboard', { cookie: marek, query: { ...q, to: '2026-11-01' } });
    expect(bad.status).toBe(400);
  });

  it('raporty: rok z zakresu, tylko dla korepetytora', async () => {
    const ok = await call('reports', { cookie: marek, query: { year: '2026' } });
    expect(ok.status).toBe(200);
    expect(body(ok)).toEqual({ year: 2026, accrued: [], cash: [], lessons: [] });
    expect((await call('reports', { cookie: marek, query: { year: 'abc' } })).status).toBe(400);
    expect((await call('reports', { cookie: marek })).status).toBe(400);
    expect((await call('reports', { cookie: kuba, query: { year: '2026' } })).status).toBe(403);
  });
});
