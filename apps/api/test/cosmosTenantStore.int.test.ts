/** Test integracyjny CosmosTenantStore z emulatorem (gdy ustawiono COSMOS_TEST_ENDPOINT). */
import { CosmosClient } from '@azure/cosmos';
import { studentInputSchema } from '@panel/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictError } from '../src/data/authTypes';
import { CosmosTenantStore, type TenantDoc } from '../src/data/tenantStore';
import { CalendarService } from '../src/calendar/service';
import { FinanceService } from '../src/finance/service';
import { StudentsService } from '../src/students/service';

const endpoint = process.env.COSMOS_TEST_ENDPOINT;
const key =
  process.env.COSMOS_TEST_KEY ??
  'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';

describe.skipIf(!endpoint)('CosmosTenantStore (emulator)', () => {
  const dbId = `test-tenant-${Date.now()}`;
  let client: CosmosClient;
  let service: StudentsService;
  let store: CosmosTenantStore;

  beforeAll(async () => {
    client = new CosmosClient({ endpoint: endpoint!, key });
    const { database } = await client.databases.createIfNotExists({ id: dbId });
    const { container } = await database.containers.createIfNotExists({
      id: 'tenantData',
      partitionKey: { paths: ['/tenantId'] },
    });
    store = new CosmosTenantStore(container);
    service = new StudentsService({ store });
  });

  afterAll(async () => {
    await client?.database(dbId).delete();
  });

  it('zapisuje ucznia w partycji najemcy, wykrywa konflikt wersji i izoluje najemców', async () => {
    const subject = await service.createSubject('t1', { name: 'Chemia', color: '#2563EB' });
    const input = studentInputSchema.parse({
      firstName: 'Ola',
      subjectRates: [{ subjectId: subject.id, hourlyRateGr: 22000, defaultLessonMinutes: 90 }],
      startDate: '2026-09-01',
    });
    const s = await service.createStudent('t1', input);
    expect(s._etag).toBeTruthy();
    const u = await service.updateStudent('t1', s.id, s._etag!, { ...input, firstName: 'Ala' });
    expect(u.firstName).toBe('Ala');
    await expect(service.updateStudent('t1', s.id, s._etag!, input)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await service.listStudents('t1', 'all')).map((x) => x.id)).toEqual([s.id]);
    expect(await service.listStudents('t2', 'all')).toEqual([]);
    await expect(service.getStudent('t2', s.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('transakcja: wszystko albo nic, z kontrolą wersji; zapytania z warunkami', async () => {
    const doc = (id: string, date: string): TenantDoc & { date: string } => ({
      id,
      tenantId: 'tb',
      type: 'probe',
      date,
      createdAt: '',
      updatedAt: '',
    });
    await store.batch('tb', [
      { kind: 'create', doc: doc('a', '2026-12-01') },
      { kind: 'create', doc: doc('b', '2026-12-05') },
    ]);
    const a = (await store.get<TenantDoc & { date: string }>('tb', 'probe', 'a'))!;
    // druga operacja zawodzi (duplikat), więc pierwsza też nie może się zapisać
    await expect(
      store.batch('tb', [
        { kind: 'create', doc: doc('c', '2026-12-09') },
        { kind: 'create', doc: doc('b', '2026-12-05') },
      ]),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await store.get('tb', 'probe', 'c')).toBeNull();
    // nieaktualna wersja
    await store.batch('tb', [
      { kind: 'replace', doc: { ...doc('a', '2026-12-02') }, etag: a._etag! },
    ]);
    await expect(
      store.batch('tb', [{ kind: 'delete', id: 'a', etag: a._etag! }]),
    ).rejects.toBeInstanceOf(ConflictError);
    const found = await store.list<TenantDoc & { date: string }>('tb', 'probe', [
      { field: 'date', op: '>=', value: '2026-12-02' },
      { field: 'date', op: '<=', value: '2026-12-04' },
    ]);
    expect(found.map((d) => d.id)).toEqual(['a']);
  });

  it('otwarte pozycje: nieopłacone należności i płatności z nadpłatą (nadzbiór, bez historii)', async () => {
    const base = { tenantId: 'to', createdAt: 'x', updatedAt: 'x', voidedAt: null };
    const charge = (id: string, amountGr: number, paidGr: number, voidedAt: string | null = null) =>
      ({ ...base, id, type: 'charge', amountGr, paidGr, voidedAt }) as TenantDoc;
    const payment = (id: string, amountGr: number, refundedGr: number, allocs: number[]) =>
      ({
        ...base,
        id,
        type: 'payment',
        amountGr,
        refundedGr,
        allocations: allocs.map((amountGr, i) => ({ chargeId: `c${i}`, amountGr })),
      }) as TenantDoc;
    await store.batch('to', [
      { kind: 'create', doc: charge('c-paid', 100, 100) },
      { kind: 'create', doc: charge('c-part', 100, 40) },
      { kind: 'create', doc: charge('c-void', 100, 0, '2026-01-01T00:00:00Z') },
      { kind: 'create', doc: payment('p-used', 100, 0, [60, 40]) },
      { kind: 'create', doc: payment('p-left', 100, 10, [60]) },
      { kind: 'create', doc: payment('p-none', 100, 0, []) },
      { kind: 'create', doc: payment('p-refunded', 100, 40, [60]) },
    ]);
    const ids = async (items: 'unpaidCharges' | 'paymentsWithCredit') =>
      (await store.listOpen('to', items)).map((d) => d.id).sort();
    expect(await ids('unpaidCharges')).toEqual(['c-part']);
    expect(await ids('paymentsWithCredit')).toEqual(['p-left', 'p-none']);
  });

  it('kalendarz: seria, dogenerowanie i edycja „te i następne” na prawdziwej bazie', async () => {
    const cal = new CalendarService({ store, students: service });
    const subject = await service.createSubject('t3', { name: 'Biologia', color: '#16A34A' });
    const s = await service.createStudent(
      't3',
      studentInputSchema.parse({
        firstName: 'Ola',
        subjectRates: [{ subjectId: subject.id, hourlyRateGr: 18000, defaultLessonMinutes: 60 }],
        startDate: '2026-09-01',
      }),
    );
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const fields = {
      studentId: s.id,
      subjectId: subject.id,
      date: start,
      startTime: '17:00',
      durationMinutes: 60,
      priceOverrideGr: null,
      notes: null,
    };
    const { lessons } = await cal.create('t3', {
      ...fields,
      repeat: { interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7], end: { type: 'none' } },
      ignoreConflicts: false,
    });
    expect(lessons.length).toBe(85);
    const third = lessons[2]!;
    await cal.update('t3', third.id, {
      ...fields,
      date: third.date,
      startTime: '18:00',
      version: third._etag!,
      scope: 'following',
      ignoreConflicts: false,
    });
    const all = await cal.listLessons('t3', start, lessons[20]!.date);
    expect(all.map((l) => l.startTime)).toEqual(['17:00', '17:00', ...Array(19).fill('18:00')]);
  });

  it('finanse: przedpłata pokrywa zajęcia w jednej transakcji z ich statusem', async () => {
    const now = () => new Date('2026-12-13T10:00:00Z');
    const cal = new CalendarService({ store, students: service, now });
    const fin = new FinanceService({ store, students: service, now });
    cal.finance = fin;
    const subject = await service.createSubject('t4', { name: 'Chemia', color: '#2563EB' });
    const s = await service.createStudent(
      't4',
      studentInputSchema.parse({
        firstName: 'Ola',
        subjectRates: [{ subjectId: subject.id, hourlyRateGr: 20000, defaultLessonMinutes: 60 }],
        startDate: '2026-09-01',
      }),
    );
    const p = await fin.createPayment('t4', {
      studentId: s.id,
      amountGr: 30000,
      receivedOn: '2026-12-01',
      method: 'transfer',
      note: null,
      allocations: null,
    });
    const { lessons } = await cal.create('t4', {
      studentId: s.id,
      subjectId: subject.id,
      date: '2026-12-10',
      startTime: '17:00',
      durationMinutes: 60,
      priceOverrideGr: null,
      notes: null,
      repeat: null,
      ignoreConflicts: false,
    });
    const done = await cal.setStatus('t4', lessons[0]!.id, {
      version: lessons[0]!._etag!,
      status: 'completed',
      billing: null,
      cancelledBy: null,
      statusNote: null,
    });
    const [charge] = await fin.listCharges('t4', {});
    expect(charge).toMatchObject({ id: done.chargeId, amountGr: 20000, paidGr: 20000 });
    expect((await fin.getPayment('t4', p.id)).allocations).toEqual([
      { chargeId: done.chargeId, amountGr: 20000 },
    ]);
    // nieaktualna wersja płatności: cała operacja odrzucona
    await expect(fin.voidPayment('t4', p.id, p._etag!, null)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await fin.summary('t4', '2026-12-01', '2026-12-31')).toMatchObject({
      accruedGr: 20000,
      receivedGr: 30000,
      creditGr: 10000,
    });
    expect((await fin.consistency('t4')).ok).toBe(true);
  });
});
