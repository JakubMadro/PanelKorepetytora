import { createHash } from 'node:crypto';
import { FEED_TOKEN_PATTERN, type CalendarFeedStatus } from '@panel/contracts';
import { addDays, buildIcs, todayLocal, type IcsEvent } from '@panel/domain';
import { hashToken, newSessionToken } from '../auth/tokens';
import type { CalendarService } from '../calendar/service';
import { ConflictError, feedPk, type AuthStore } from '../data/authTypes';
import type { TenantDoc, TenantStore } from '../data/tenantStore';
import { HttpError } from '../http/errors';
import type { StudentsService } from '../students/service';

/** Ustawienia kalendarza najemcy (jeden dokument w `tenantData`). */
export interface FeedSettingsDoc extends TenantDoc {
  type: 'feedSettings';
  /** Skrót aktualnego tokenu; tylko ten adres działa. null = kalendarz wyłączony. */
  tokenHash: string | null;
  fullName: boolean;
  notes: boolean;
  activatedAt: string | null;
}

const SETTINGS_ID = 'calendar-feed';
/** Zakres zajęć w pliku (docs/ETAP1, 7.5). */
const DAYS_BACK = 30;
const DAYS_AHEAD = 120;

const STATUS_LABEL = { completed: 'przeprowadzone', no_show: 'niezrealizowane' } as const;

export interface CalendarFeedDeps {
  store: TenantStore;
  authStore: () => AuthStore;
  calendar: CalendarService;
  students: StudentsService;
  now?: () => Date;
}

export class CalendarFeedService {
  constructor(private readonly deps: CalendarFeedDeps) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  private settings(tenantId: string) {
    return this.deps.store.get<FeedSettingsDoc>(tenantId, 'feedSettings', SETTINGS_ID);
  }

  private toStatus(d: FeedSettingsDoc | null): CalendarFeedStatus {
    return {
      active: Boolean(d?.tokenHash),
      createdAt: d?.activatedAt ?? null,
      fullName: d?.fullName ?? false,
      notes: d?.notes ?? false,
      version: d?._etag ?? null,
    };
  }

  async status(tenantId: string): Promise<CalendarFeedStatus> {
    return this.toStatus(await this.settings(tenantId));
  }

  private async save(tenantId: string, current: FeedSettingsDoc | null, next: FeedSettingsDoc) {
    const { store } = this.deps;
    try {
      if (current) await store.replace(next, current._etag!);
      else await store.create(next);
    } catch (err) {
      if (err instanceof ConflictError) {
        throw new HttpError(
          'CONFLICT',
          'Ustawienia zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.',
        );
      }
      throw err;
    }
    return this.status(tenantId);
  }

  /**
   * Nowy adres. Stary przestaje działać od razu: plik jest wydawany tylko dla skrótu zapisanego
   * w ustawieniach, a stary wpis w `auth` jest dodatkowo usuwany.
   */
  async generate(tenantId: string, login: string) {
    const token = newSessionToken();
    const hash = hashToken(token);
    const nowIso = this.now().toISOString();
    const auth = this.deps.authStore();
    await auth.putFeed({
      id: feedPk(hash),
      pk: feedPk(hash),
      type: 'calendarFeed',
      login,
      tenantId,
      createdAt: nowIso,
    });
    const current = await this.settings(tenantId);
    const status = await this.save(tenantId, current, {
      id: SETTINGS_ID,
      tenantId,
      type: 'feedSettings',
      tokenHash: hash,
      fullName: current?.fullName ?? false,
      notes: current?.notes ?? false,
      activatedAt: nowIso,
      createdAt: current?.createdAt ?? nowIso,
      updatedAt: nowIso,
    });
    if (current?.tokenHash) await auth.deleteFeed(current.tokenHash);
    return { token, status };
  }

  async setOptions(tenantId: string, req: { version: string; fullName: boolean; notes: boolean }) {
    const current = await this.settings(tenantId);
    if (!current || current._etag !== req.version) {
      throw new HttpError('CONFLICT', 'Ustawienia zmieniły się. Odśwież i spróbuj ponownie.');
    }
    return this.save(tenantId, current, {
      ...current,
      fullName: req.fullName,
      notes: req.notes,
      updatedAt: this.now().toISOString(),
    });
  }

  async disable(tenantId: string) {
    const current = await this.settings(tenantId);
    if (!current?.tokenHash) return this.toStatus(current);
    const status = await this.save(tenantId, current, {
      ...current,
      tokenHash: null,
      activatedAt: null,
      updatedAt: this.now().toISOString(),
    });
    await this.deps.authStore().deleteFeed(current.tokenHash);
    return status;
  }

  /** Plik .ics dla tokenu albo null (zły, unieważniony token lub wyłączone konto). */
  async render(token: string): Promise<{ body: string; etag: string } | null> {
    if (!FEED_TOKEN_PATTERN.test(token)) return null;
    const hash = hashToken(token);
    const auth = this.deps.authStore();
    const feed = await auth.getFeed(hash);
    if (!feed) return null;
    const [settings, user] = await Promise.all([
      this.settings(feed.tenantId),
      auth.getUser(feed.login),
    ]);
    if (settings?.tokenHash !== hash) return null;
    if (!user || user.status !== 'active' || user.tenantId !== feed.tenantId) return null;

    const now = this.now();
    const today = todayLocal(now);
    const [lessons, students, subjects] = await Promise.all([
      this.deps.calendar.listLessons(
        feed.tenantId,
        addDays(today, -DAYS_BACK),
        addDays(today, DAYS_AHEAD),
      ),
      this.deps.students.listStudents(feed.tenantId, 'all'),
      this.deps.students.listSubjects(feed.tenantId),
    ]);
    const studentById = new Map(students.map((s) => [s.id, s]));
    const subjectById = new Map(subjects.map((s) => [s.id, s]));
    const events: IcsEvent[] = lessons.map((l) => {
      const s = studentById.get(l.studentId);
      // prywatność: domyślnie imię i inicjał nazwiska (docs/ETAP1, 7.5)
      const who = !s
        ? 'Uczeń'
        : settings.fullName || !s.lastName
          ? [s.firstName, s.lastName].filter(Boolean).join(' ')
          : `${s.firstName} ${s.lastName[0]}.`;
      const subject = subjectById.get(l.subjectId)?.name ?? 'Zajęcia';
      const status =
        l.status === 'completed' || l.status === 'no_show' ? STATUS_LABEL[l.status] : null;
      const description = [status ? `Status: ${status}` : null, settings.notes ? l.notes : null]
        .filter(Boolean)
        .join('\n');
      return {
        uid: `${l.id}@panel-korepetytora`,
        date: l.date,
        startTime: l.startTime,
        endTime: l.endTime,
        endDate: l.date,
        summary: `${subject}: ${who}`,
        description: description || null,
        cancelled: l.status === 'cancelled',
        updatedAt: l.updatedAt,
      };
    });
    const body = buildIcs({ name: 'Korepetycje', events, now });
    // ETag z treści bez znacznika DTSTAMP, żeby niezmieniony kalendarz dawał ten sam skrót
    const etag = `"${createHash('sha256')
      .update(body.replace(/^DTSTAMP:.*$/gm, ''))
      .digest('base64url')
      .slice(0, 27)}"`;
    return { body, etag };
  }
}
