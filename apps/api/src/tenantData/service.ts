import type { DataExport, DemoStatus } from '@panel/contracts';
import { toLesson, toSeries, type LessonDoc, type SeriesDoc } from '../calendar/service';
import type { CalendarService } from '../calendar/service';
import { ConflictError, type AuthStore } from '../data/authTypes';
import { MAX_BATCH_OPS, type TenantDoc, type TenantStore } from '../data/tenantStore';
import {
  toCharge,
  toPayment,
  toRefund,
  type ChargeDoc,
  type FinanceService,
  type PaymentDoc,
  type RefundDoc,
} from '../finance/service';
import { HttpError } from '../http/errors';
import type { FeedSettingsDoc } from '../calendarFeed/service';
import {
  toStudent,
  toSubject,
  type StudentDoc,
  type StudentsService,
  type SubjectDoc,
} from '../students/service';
import { seedDemo } from './demo';

/** Dokument z flagą danych demonstracyjnych (docs/ETAP1, 9: „demo: true”). */
type MaybeDemo = TenantDoc & { demo?: boolean; studentId?: string; subjectId?: string | null };

const WIPE_ATTEMPTS = 3;

export interface TenantDataDeps {
  store: TenantStore;
  authStore: () => AuthStore;
  students: StudentsService;
  calendar: CalendarService;
  finance: FinanceService;
  now?: () => Date;
}

const withoutVersion = <T extends { version: string }>(x: T): Omit<T, 'version'> => {
  const rest: Partial<T> = { ...x };
  delete rest.version;
  return rest as Omit<T, 'version'>;
};

export class TenantDataService {
  constructor(private readonly deps: TenantDataDeps) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  // --- Eksport ---

  /** Pełna kopia danych (bez pól technicznych i bez skrótu adresu kalendarza). */
  async exportAll(tenantId: string): Promise<DataExport> {
    const docs = await this.deps.store.listAll(tenantId);
    const of = <T extends TenantDoc>(type: T['type']) => docs.filter((d) => d.type === type) as T[];
    const byDate = <T extends { createdAt: string }>(xs: T[]) =>
      xs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return {
      app: 'panel-korepetytora',
      formatVersion: 1,
      exportedAt: this.now().toISOString(),
      subjects: byDate(of<SubjectDoc>('subject').map(toSubject).map(withoutVersion)),
      students: byDate(of<StudentDoc>('student').map(toStudent).map(withoutVersion)),
      series: of<SeriesDoc>('series')
        .map(toSeries)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
      lessons: of<LessonDoc>('lesson')
        .map(toLesson)
        .map(withoutVersion)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
      charges: of<ChargeDoc>('charge')
        .map(toCharge)
        .map(withoutVersion)
        .sort((a, b) => a.accrualDate.localeCompare(b.accrualDate)),
      payments: of<PaymentDoc>('payment')
        .map(toPayment)
        .map(withoutVersion)
        .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn)),
      refunds: byDate(of<RefundDoc>('refund').map(toRefund).map(withoutVersion)),
    };
  }

  // --- Dane demonstracyjne ---

  async demoStatus(tenantId: string): Promise<DemoStatus> {
    const docs = (await this.deps.store.listAll(tenantId)) as MaybeDemo[];
    return {
      hasDemo: docs.some((d) => d.demo === true),
      canLoad: !docs.some((d) => d.type === 'subject' || d.type === 'student'),
    };
  }

  /** Wczytuje dane demo do pustego konta. Przy błędzie konto wraca do stanu pustego. */
  async loadDemo(tenantId: string): Promise<DemoStatus> {
    if (!(await this.demoStatus(tenantId)).canLoad) {
      throw new HttpError(
        'CONFLICT',
        'Dane demonstracyjne można wczytać tylko do pustego konta, żeby nie pomieszały się z prawdziwymi.',
      );
    }
    try {
      await seedDemo(tenantId, { ...this.deps, now: () => this.now() });
      await this.markAllAsDemo(tenantId);
    } catch (err) {
      await this.deleteWhere(tenantId, (d) => d.type !== 'feedSettings');
      throw err;
    }
    return this.demoStatus(tenantId);
  }

  private async markAllAsDemo(tenantId: string) {
    const docs = (await this.deps.store.listAll(tenantId)) as MaybeDemo[];
    const ops = docs
      .filter((d) => d.type !== 'feedSettings' && d.demo !== true)
      .map((d) => ({ kind: 'replace' as const, doc: { ...d, demo: true }, etag: d._etag! }));
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
      await this.deps.store.batch(tenantId, ops.slice(i, i + MAX_BATCH_OPS));
    }
  }

  /**
   * Usuwa dane demo: oznaczone dokumenty i wszystko, co należy do uczniów demo (np. zajęcia
   * dodane później). Przedmiot demo zostaje, jeśli używają go prawdziwi uczniowie.
   */
  async removeDemo(tenantId: string): Promise<DemoStatus> {
    const docs = (await this.deps.store.listAll(tenantId)) as MaybeDemo[];
    const demoStudents = new Set(
      docs.filter((d) => d.type === 'student' && d.demo === true).map((d) => d.id),
    );
    const removed = (d: MaybeDemo) =>
      d.type !== 'subject' &&
      (d.demo === true || (d.studentId !== undefined && demoStudents.has(d.studentId)));
    const remaining = docs.filter((d) => !removed(d));
    const usedSubjects = new Set<string>();
    for (const d of remaining) {
      if (d.type === 'subject') continue;
      if (d.subjectId) usedSubjects.add(d.subjectId);
      for (const r of (d as Partial<StudentDoc>).subjectRates ?? []) usedSubjects.add(r.subjectId);
    }
    const subjects = docs.filter((d) => d.type === 'subject' && d.demo === true);
    const keep = subjects.filter((s) => usedSubjects.has(s.id));
    const drop = new Set(subjects.filter((s) => !usedSubjects.has(s.id)).map((s) => s.id));

    try {
      await this.deleteDocs(
        tenantId,
        docs.filter((d) => removed(d) || drop.has(d.id)),
      );
      for (const s of keep) {
        const next: MaybeDemo = { ...s, updatedAt: this.now().toISOString() };
        delete next.demo;
        await this.deps.store.replace(next, s._etag!);
      }
    } catch (err) {
      // usuwanie da się bezpiecznie powtórzyć: kolejna próba weźmie aktualny stan
      if (err instanceof ConflictError) {
        throw new HttpError('CONFLICT', 'Dane zmieniły się w trakcie usuwania. Spróbuj ponownie.');
      }
      throw err;
    }
    return this.demoStatus(tenantId);
  }

  // --- Usuwanie ---

  /** Usuwa wszystkie dane najemcy i wyłącza adres kalendarza. Konto (login) zostaje. */
  async wipe(tenantId: string): Promise<void> {
    const feed = await this.deps.store.get<FeedSettingsDoc>(
      tenantId,
      'feedSettings',
      'calendar-feed',
    );
    if (feed?.tokenHash) await this.deps.authStore().deleteFeed(feed.tokenHash);
    await this.deleteWhere(tenantId, () => true);
  }

  /** Usuwa w porcjach po 100; przy równoległej zmianie ponawia z aktualną listą. */
  private async deleteWhere(tenantId: string, match: (d: MaybeDemo) => boolean) {
    for (let attempt = 1; ; attempt++) {
      const docs = ((await this.deps.store.listAll(tenantId)) as MaybeDemo[]).filter(match);
      if (docs.length === 0) return;
      try {
        await this.deleteDocs(tenantId, docs);
        return;
      } catch (err) {
        if (!(err instanceof ConflictError) || attempt >= WIPE_ATTEMPTS) throw err;
      }
    }
  }

  private async deleteDocs(tenantId: string, docs: TenantDoc[]) {
    const ops = docs.map((d) => ({ kind: 'delete' as const, id: d.id, etag: d._etag! }));
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
      await this.deps.store.batch(tenantId, ops.slice(i, i + MAX_BATCH_OPS));
    }
  }
}
