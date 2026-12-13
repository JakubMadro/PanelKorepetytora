import { studentInputSchema, type StudentInput } from '@panel/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../src/http/errors';
import { nextRateHistory, StudentsService } from '../src/students/service';
import { MemoryTenantStore } from './memoryTenantStore';

const T1 = 'tenant-1';
const T2 = 'tenant-2';
let now = new Date('2026-12-13T10:00:00Z');
let service: StudentsService;
let bio: string;
let chem: string;

const input = (over: Partial<StudentInput> = {}) =>
  studentInputSchema.parse({
    firstName: 'Ola',
    lastName: 'Kowalska',
    phone: '600 100 200',
    email: 'Ola@Example.pl',
    subjectRates: [{ subjectId: bio, hourlyRateGr: 18000, defaultLessonMinutes: 60 }],
    startDate: '2026-09-01',
    notes: '  matura 2027  ',
    ...over,
  });

async function expectHttp(p: Promise<unknown>, code: string, field?: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).code).toBe(code);
  if (field) expect((err as HttpError).fields?.[field]).toBeTruthy();
}

beforeEach(async () => {
  now = new Date('2026-12-13T10:00:00Z');
  service = new StudentsService({ store: new MemoryTenantStore(), now: () => now });
  bio = (await service.createSubject(T1, { name: 'Biologia', color: '#16A34A' })).id;
  chem = (await service.createSubject(T1, { name: 'Chemia', color: '#2563EB' })).id;
});

describe('przedmioty', () => {
  it('nie pozwala na dwa przedmioty o tej samej nazwie (bez względu na wielkość liter)', async () => {
    await expectHttp(
      service.createSubject(T1, { name: 'biologia', color: '#000000' }),
      'VALIDATION_ERROR',
      'name',
    );
    // u innego korepetytora ta sama nazwa jest dozwolona
    await expect(
      service.createSubject(T2, { name: 'Biologia', color: '#000000' }),
    ).resolves.toBeTruthy();
  });

  it('archiwizuje przedmiot z kontrolą wersji', async () => {
    const [b] = await service.listSubjects(T1);
    const updated = await service.updateSubject(T1, b!.id, b!._etag!, {
      name: 'Biologia rozszerzona',
      color: '#16A34A',
      archived: true,
    });
    expect(updated.archived).toBe(true);
    await expectHttp(
      service.updateSubject(T1, b!.id, b!._etag!, { name: 'X', color: '#000000', archived: false }),
      'CONFLICT',
    );
  });
});

describe('uczniowie', () => {
  it('tworzy ucznia: normalizuje dane, domyślny przedmiot i historia stawek od daty rozpoczęcia', async () => {
    const s = await service.createStudent(T1, input());
    expect(s).toMatchObject({
      email: 'ola@example.pl',
      notes: 'matura 2027',
      defaultSubjectId: bio,
      status: 'active',
      archivedAt: null,
      rateHistory: [{ subjectId: bio, hourlyRateGr: 18000, validFrom: '2026-09-01' }],
    });
  });

  it('odrzuca przedmiot spoza listy korepetytora i zarchiwizowany przedmiot', async () => {
    const foreign = (await service.createSubject(T2, { name: 'Fizyka', color: '#000000' })).id;
    await expectHttp(
      service.createStudent(
        T1,
        input({
          subjectRates: [{ subjectId: foreign, hourlyRateGr: 100, defaultLessonMinutes: 60 }],
        }),
      ),
      'VALIDATION_ERROR',
      'subjectRates.0.subjectId',
    );
    const c = (await service.listSubjects(T1)).find((s) => s.id === chem)!;
    await service.updateSubject(T1, chem, c._etag!, {
      name: 'Chemia',
      color: c.color,
      archived: true,
    });
    await expectHttp(
      service.createStudent(
        T1,
        input({ subjectRates: [{ subjectId: chem, hourlyRateGr: 100, defaultLessonMinutes: 60 }] }),
      ),
      'VALIDATION_ERROR',
    );
  });

  it('osobne stawki dla przedmiotów; zmiana stawki trafia do historii z dzisiejszą datą', async () => {
    const s = await service.createStudent(
      T1,
      input({
        subjectRates: [
          { subjectId: bio, hourlyRateGr: 18000, defaultLessonMinutes: 60 },
          { subjectId: chem, hourlyRateGr: 22000, defaultLessonMinutes: 90 },
        ],
        defaultSubjectId: chem,
      }),
    );
    expect(s.defaultSubjectId).toBe(chem);
    const updated = await service.updateStudent(
      T1,
      s.id,
      s._etag!,
      input({
        subjectRates: [
          { subjectId: bio, hourlyRateGr: 18000, defaultLessonMinutes: 60 },
          { subjectId: chem, hourlyRateGr: 24000, defaultLessonMinutes: 90 },
        ],
      }),
    );
    expect(updated.rateHistory).toEqual([
      { subjectId: bio, hourlyRateGr: 18000, validFrom: '2026-09-01' },
      { subjectId: chem, hourlyRateGr: 22000, validFrom: '2026-09-01' },
      { subjectId: chem, hourlyRateGr: 24000, validFrom: '2026-12-13' },
    ]);
  });

  it('wykrywa równoległą edycję (konflikt wersji)', async () => {
    const s = await service.createStudent(T1, input());
    await service.updateStudent(T1, s.id, s._etag!, input({ firstName: 'Aleksandra' }));
    await expectHttp(service.updateStudent(T1, s.id, s._etag!, input()), 'CONFLICT');
  });

  it('izoluje dane korepetytorów', async () => {
    const s = await service.createStudent(T1, input());
    await expectHttp(service.getStudent(T2, s.id), 'NOT_FOUND');
    expect(await service.listStudents(T2, 'all')).toEqual([]);
    // dokument innego typu o tym samym id nie jest uczniem
    await expectHttp(service.getStudent(T1, bio), 'NOT_FOUND');
  });

  it('filtruje widoki: aktywni, nieaktywni, archiwum', async () => {
    const a = await service.createStudent(T1, input({ firstName: 'Zosia' }));
    await service.createStudent(T1, input({ firstName: 'Adam', status: 'inactive' }));
    const c = await service.createStudent(T1, input({ firstName: 'Bartek' }));
    await service.setArchived(T1, c.id, true);
    const names = async (v: 'active' | 'inactive' | 'archived' | 'all') =>
      (await service.listStudents(T1, v)).map((s) => s.firstName);
    expect(await names('active')).toEqual(['Zosia']);
    expect(await names('inactive')).toEqual(['Adam']);
    expect(await names('archived')).toEqual(['Bartek']);
    expect(await names('all')).toEqual(['Adam', 'Bartek', 'Zosia']);
    await service.setArchived(T1, c.id, false);
    expect(await names('active')).toEqual(['Bartek', 'Zosia']);
    expect(a.archivedAt).toBeNull();
  });

  it('anonimizacja wymaga imienia, usuwa dane osobowe i zostawia stawki', async () => {
    const s = await service.createStudent(T1, input());
    await expectHttp(service.anonymize(T1, s.id, 'Ala'), 'VALIDATION_ERROR', 'confirmFirstName');
    const a = await service.anonymize(T1, s.id, ' ola ');
    expect(a).toMatchObject({
      firstName: 'Uczeń usunięty',
      lastName: '',
      phone: null,
      email: null,
      notes: null,
      status: 'inactive',
      anonymizedAt: now.toISOString(),
      archivedAt: now.toISOString(),
      subjectRates: s.subjectRates,
      rateHistory: s.rateHistory,
    });
    await expectHttp(service.updateStudent(T1, s.id, a._etag!, input()), 'BAD_REQUEST');
    await expectHttp(service.setArchived(T1, s.id, false), 'BAD_REQUEST');
  });
});

describe('walidacja formularza ucznia', () => {
  const base = {
    firstName: 'Ola',
    subjectRates: [
      {
        subjectId: '0190a5e8-0000-7000-8000-000000000001',
        hourlyRateGr: 18000,
        defaultLessonMinutes: 60,
      },
    ],
    startDate: '2026-09-01',
  };
  it('odrzuca powtórzony przedmiot, obcy domyślny przedmiot i złe sloty', () => {
    const r = studentInputSchema.safeParse({
      ...base,
      subjectRates: [base.subjectRates[0], base.subjectRates[0]],
      defaultSubjectId: '0190a5e8-0000-7000-8000-000000000002',
      preferredSlots: [{ weekday: 2, from: '18:00', to: '17:00' }],
      startDate: '2026-02-30',
    });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(
      expect.arrayContaining([
        'subjectRates',
        'defaultSubjectId',
        'preferredSlots.0.to',
        'startDate',
      ]),
    );
  });
  it('stawka w pełnych groszach, dodatnia', () => {
    for (const hourlyRateGr of [0, -100, 100.5]) {
      const r = studentInputSchema.safeParse({
        ...base,
        subjectRates: [{ ...base.subjectRates[0], hourlyRateGr }],
      });
      expect(r.success).toBe(false);
    }
  });
});

describe('nextRateHistory', () => {
  it('kilka zmian tego samego dnia zostawia jeden wpis', () => {
    const r = (gr: number) => [{ subjectId: 's', hourlyRateGr: gr, defaultLessonMinutes: 60 }];
    let h = nextRateHistory([], [], r(100), '2026-01-01');
    h = nextRateHistory(h, r(100), r(200), '2026-02-01');
    h = nextRateHistory(h, r(200), r(250), '2026-02-01');
    h = nextRateHistory(h, r(250), r(250), '2026-03-01');
    expect(h).toEqual([
      { subjectId: 's', hourlyRateGr: 100, validFrom: '2026-01-01' },
      { subjectId: 's', hourlyRateGr: 250, validFrom: '2026-02-01' },
    ]);
  });
});
