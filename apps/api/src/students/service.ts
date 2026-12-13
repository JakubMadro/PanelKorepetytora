import type {
  RateHistoryEntry,
  Student,
  StudentInputParsed,
  Subject,
  SubjectInput,
  SubjectRate,
} from '@panel/contracts';
import { newId, todayLocal } from '@panel/domain';
import { ConflictError } from '../data/authTypes';
import type { TenantDoc, TenantStore } from '../data/tenantStore';
import { HttpError, notFound } from '../http/errors';

export interface SubjectDoc extends TenantDoc, SubjectInput {
  type: 'subject';
  archived: boolean;
}

export interface StudentDoc extends TenantDoc, Omit<Student, 'version'> {
  type: 'student';
}

export type StudentView = 'active' | 'inactive' | 'archived' | 'all';

export const ANONYMIZED_FIRST_NAME = 'Uczeń usunięty';

const conflict = () =>
  new HttpError('CONFLICT', 'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.');

function version(doc: TenantDoc): string {
  if (!doc._etag) throw new Error('Dokument bez ETag');
  return doc._etag;
}

export function toSubject(d: SubjectDoc): Subject {
  return {
    id: d.id,
    name: d.name,
    color: d.color,
    archived: d.archived,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    version: version(d),
  };
}

export function toStudent(d: StudentDoc): Student {
  return {
    id: d.id,
    firstName: d.firstName,
    lastName: d.lastName,
    phone: d.phone,
    email: d.email,
    subjectRates: d.subjectRates,
    defaultSubjectId: d.defaultSubjectId,
    preferredSlots: d.preferredSlots,
    startDate: d.startDate,
    status: d.status,
    notes: d.notes,
    rateHistory: d.rateHistory,
    archivedAt: d.archivedAt,
    anonymizedAt: d.anonymizedAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    version: version(d),
  };
}

/**
 * Dopisuje zmiany stawek do historii. Kilka zmian tego samego dnia zastępuje wpis z tego dnia,
 * żeby historia nie rosła od poprawiania literówek.
 */
export function nextRateHistory(
  history: RateHistoryEntry[],
  previous: SubjectRate[],
  next: SubjectRate[],
  validFrom: string,
): RateHistoryEntry[] {
  const result = [...history];
  for (const rate of next) {
    const before = previous.find((r) => r.subjectId === rate.subjectId);
    if (before && before.hourlyRateGr === rate.hourlyRateGr) continue;
    const sameDay = result.findIndex(
      (h) => h.subjectId === rate.subjectId && h.validFrom === validFrom,
    );
    const entry = { subjectId: rate.subjectId, hourlyRateGr: rate.hourlyRateGr, validFrom };
    if (sameDay >= 0) result[sameDay] = entry;
    else result.push(entry);
  }
  return result;
}

function matchesView(s: StudentDoc, view: StudentView): boolean {
  switch (view) {
    case 'all':
      return true;
    case 'archived':
      return s.archivedAt !== null;
    default:
      return s.archivedAt === null && s.status === view;
  }
}

function byName(a: StudentDoc, b: StudentDoc): number {
  return a.firstName.localeCompare(b.firstName, 'pl') || a.lastName.localeCompare(b.lastName, 'pl');
}

export interface StudentsDeps {
  store: TenantStore;
  now?: () => Date;
}

/** Reakcje innych modułów na zmiany ucznia (np. kalendarz przelicza ceny zaplanowanych zajęć). */
export interface StudentHooks {
  ratesChanged(tenantId: string, student: StudentDoc, subjectIds: string[]): Promise<void>;
  anonymized(tenantId: string, studentId: string): Promise<void>;
}

/** Uczniowie, przedmioty i stawki jednego korepetytora (tenantId zawsze z sesji). */
export class StudentsService {
  private readonly store: TenantStore;
  private readonly now: () => Date;
  hooks: StudentHooks | null = null;

  constructor(deps: StudentsDeps) {
    this.store = deps.store;
    this.now = deps.now ?? (() => new Date());
  }

  // --- Przedmioty ---

  async listSubjects(tenantId: string): Promise<SubjectDoc[]> {
    const subjects = await this.store.list<SubjectDoc>(tenantId, 'subject');
    return subjects.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  }

  private async assertUniqueSubjectName(tenantId: string, name: string, exceptId?: string) {
    const key = name.toLocaleLowerCase('pl');
    const subjects = await this.store.list<SubjectDoc>(tenantId, 'subject');
    if (subjects.some((s) => s.id !== exceptId && s.name.toLocaleLowerCase('pl') === key)) {
      throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
        name: 'Przedmiot o tej nazwie już istnieje.',
      });
    }
  }

  async createSubject(tenantId: string, input: SubjectInput): Promise<SubjectDoc> {
    await this.assertUniqueSubjectName(tenantId, input.name);
    const now = this.now().toISOString();
    return this.store.create<SubjectDoc>({
      id: newId(),
      tenantId,
      type: 'subject',
      name: input.name,
      color: input.color,
      archived: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  async updateSubject(
    tenantId: string,
    id: string,
    expectedVersion: string,
    input: SubjectInput & { archived: boolean },
  ): Promise<SubjectDoc> {
    const current = await this.store.get<SubjectDoc>(tenantId, 'subject', id);
    if (!current) throw notFound('Przedmiot');
    if (current._etag !== expectedVersion) throw conflict();
    await this.assertUniqueSubjectName(tenantId, input.name, id);
    return this.save({
      ...current,
      name: input.name,
      color: input.color,
      archived: input.archived,
      updatedAt: this.now().toISOString(),
    });
  }

  // --- Uczniowie ---

  async listStudents(tenantId: string, view: StudentView): Promise<StudentDoc[]> {
    const students = await this.store.list<StudentDoc>(tenantId, 'student');
    return students.filter((s) => matchesView(s, view)).sort(byName);
  }

  async getStudent(tenantId: string, id: string): Promise<StudentDoc> {
    const student = await this.store.get<StudentDoc>(tenantId, 'student', id);
    if (!student) throw notFound('Uczeń');
    return student;
  }

  /**
   * Przedmioty w stawkach muszą należeć do najemcy. Nowo dodawany przedmiot nie może być
   * zarchiwizowany (istniejące stawki z zarchiwizowanym przedmiotem zostają).
   */
  private async assertSubjects(tenantId: string, rates: SubjectRate[], previous: SubjectRate[]) {
    const subjects = new Map(
      (await this.store.list<SubjectDoc>(tenantId, 'subject')).map((s) => [s.id, s]),
    );
    rates.forEach((rate, i) => {
      const subject = subjects.get(rate.subjectId);
      const wasThere = previous.some((p) => p.subjectId === rate.subjectId);
      if (!subject || (subject.archived && !wasThere)) {
        throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
          [`subjectRates.${i}.subjectId`]: 'Wybierz przedmiot z listy.',
        });
      }
    });
  }

  private fields(input: StudentInputParsed) {
    return {
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      email: input.email,
      subjectRates: input.subjectRates,
      defaultSubjectId: input.defaultSubjectId ?? input.subjectRates[0]!.subjectId,
      preferredSlots: input.preferredSlots,
      startDate: input.startDate,
      status: input.status,
      notes: input.notes,
    };
  }

  async createStudent(tenantId: string, input: StudentInputParsed): Promise<StudentDoc> {
    await this.assertSubjects(tenantId, input.subjectRates, []);
    const now = this.now().toISOString();
    return this.store.create<StudentDoc>({
      id: newId(),
      tenantId,
      type: 'student',
      ...this.fields(input),
      rateHistory: nextRateHistory([], [], input.subjectRates, input.startDate),
      archivedAt: null,
      anonymizedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  private async loadForChange(tenantId: string, id: string, expectedVersion?: string) {
    const current = await this.getStudent(tenantId, id);
    if (expectedVersion !== undefined && current._etag !== expectedVersion) throw conflict();
    if (current.anonymizedAt) {
      throw new HttpError('BAD_REQUEST', 'Dane tego ucznia zostały trwale usunięte.');
    }
    return current;
  }

  async updateStudent(
    tenantId: string,
    id: string,
    expectedVersion: string,
    input: StudentInputParsed,
  ): Promise<StudentDoc> {
    const current = await this.loadForChange(tenantId, id, expectedVersion);
    await this.assertSubjects(tenantId, input.subjectRates, current.subjectRates);
    const saved = await this.save({
      ...current,
      ...this.fields(input),
      rateHistory: nextRateHistory(
        current.rateHistory,
        current.subjectRates,
        input.subjectRates,
        todayLocal(this.now()),
      ),
      updatedAt: this.now().toISOString(),
    });
    const changed = input.subjectRates
      .filter(
        (r) =>
          current.subjectRates.find((c) => c.subjectId === r.subjectId)?.hourlyRateGr !==
          r.hourlyRateGr,
      )
      .map((r) => r.subjectId);
    await this.hooks?.ratesChanged(tenantId, saved, changed);
    return saved;
  }

  async setArchived(tenantId: string, id: string, archived: boolean): Promise<StudentDoc> {
    const current = await this.loadForChange(tenantId, id);
    const now = this.now().toISOString();
    if ((current.archivedAt !== null) === archived) return current;
    return this.save({ ...current, archivedAt: archived ? now : null, updatedAt: now });
  }

  /**
   * Trwałe usunięcie danych osobowych (RODO). Kwoty, stawki i historia zajęć zostają,
   * żeby rozliczenia i raporty dalej się zgadzały. Operacja jest nieodwracalna.
   */
  async anonymize(tenantId: string, id: string, confirmFirstName: string): Promise<StudentDoc> {
    const current = await this.loadForChange(tenantId, id);
    const norm = (v: string) => v.trim().toLocaleLowerCase('pl');
    if (norm(confirmFirstName) !== norm(current.firstName)) {
      throw new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', {
        confirmFirstName: 'Wpisz dokładnie imię ucznia.',
      });
    }
    const now = this.now().toISOString();
    await this.hooks?.anonymized(tenantId, id);
    return this.save({
      ...current,
      firstName: ANONYMIZED_FIRST_NAME,
      lastName: '',
      phone: null,
      email: null,
      notes: null,
      preferredSlots: [],
      status: 'inactive',
      archivedAt: current.archivedAt ?? now,
      anonymizedAt: now,
      updatedAt: now,
    });
  }

  private async save<T extends TenantDoc>(doc: T): Promise<T> {
    const { _etag, ...rest } = doc;
    try {
      return await this.store.replace({ ...rest } as T, _etag!);
    } catch (err) {
      if (err instanceof ConflictError) throw conflict();
      throw err;
    }
  }
}
