import type { Dashboard, DashboardQuery, LessonStats, MonthPoint } from '@panel/contracts';
import { addDays, todayLocal } from '@panel/domain';
import { toLesson, type CalendarService, type LessonDoc } from '../calendar/service';
import type { TenantStore } from '../data/tenantStore';
import {
  toPayment,
  type ChargeDoc,
  type FinanceService,
  type PaymentDoc,
  type RefundDoc,
} from '../finance/service';
import type { StudentsService } from '../students/service';

const FORECAST_DAYS = 28;
const UNMARKED_SHOWN = 20;

export interface DashboardDeps {
  store: TenantStore;
  students: StudentsService;
  calendar: CalendarService;
  finance: FinanceService;
  now?: () => Date;
}

/** Odczyt na pulpit: wszystko liczone z tych samych dokumentów co Finanse i Kalendarz. */
export class DashboardService {
  constructor(private readonly deps: DashboardDeps) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  async get(tenantId: string, q: DashboardQuery): Promise<Dashboard> {
    const { store, students, calendar, finance } = this.deps;
    const now = this.now();
    const nowIso = now.toISOString();
    const today = todayLocal(now);
    const forecastTo = addDays(today, FORECAST_DAYS);
    const year = Number(q.to.slice(0, 4));

    const [summary, prev, inPeriod, ahead, unmarkedDocs, active, charges, payments, refunds] =
      await Promise.all([
        finance.summary(tenantId, q.from, q.to),
        finance.summary(tenantId, q.prevFrom, q.prevTo),
        calendar.listLessons(tenantId, q.from, q.to),
        calendar.listLessons(tenantId, today, forecastTo),
        store.list<LessonDoc>(tenantId, 'lesson', [
          { field: 'status', op: '=', value: 'planned' },
          { field: 'date', op: '<=', value: today },
        ]),
        students.listStudents(tenantId, 'active'),
        store.list<ChargeDoc>(tenantId, 'charge', [
          { field: 'accrualDate', op: '>=', value: `${year}-01-01` },
          { field: 'accrualDate', op: '<=', value: `${year}-12-31` },
        ]),
        // wykres roku + „ostatnie płatności” (także z końcówki poprzedniego roku)
        store.list<PaymentDoc>(tenantId, 'payment', [
          { field: 'receivedOn', op: '>=', value: `${year - 1}-01-01` },
        ]),
        store.list<RefundDoc>(tenantId, 'refund', [
          { field: 'refundedOn', op: '>=', value: `${year}-01-01` },
          { field: 'refundedOn', op: '<=', value: `${year}-12-31` },
        ]),
      ]);

    const unmarked = unmarkedDocs
      .filter((l) => l.endsAt <= nowIso)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const planned = ahead.filter((l) => l.status === 'planned' && l.startsAt > nowIso);

    return {
      finance: summary,
      prevAccruedGr: prev.accruedGr,
      lessons: stats(inPeriod),
      activeStudents: active.length,
      unmarked: unmarked.slice(0, UNMARKED_SHOWN).map(toLesson),
      unmarkedCount: unmarked.length,
      upcoming: planned.slice(0, 5).map(toLesson),
      forecastGr: planned.reduce((s, l) => s + l.priceGr, 0),
      forecastTo,
      year,
      monthly: monthly(year, charges, payments, refunds),
      recentPayments: payments
        .filter((p) => !p.voidedAt)
        .sort(
          (a, b) =>
            b.receivedOn.localeCompare(a.receivedOn) || b.createdAt.localeCompare(a.createdAt),
        )
        .slice(0, 5)
        .map(toPayment),
    };
  }
}

function stats(lessons: LessonDoc[]): LessonStats {
  const s: LessonStats = {
    completed: 0,
    completedMinutes: 0,
    planned: 0,
    cancelled: 0,
    cancelledBillable: 0,
    noShow: 0,
  };
  for (const l of lessons) {
    if (l.status === 'completed') {
      s.completed += 1;
      s.completedMinutes += l.durationMinutes;
    } else if (l.status === 'planned') s.planned += 1;
    else {
      if (l.status === 'cancelled') s.cancelled += 1;
      else s.noShow += 1;
      if (l.billing?.billable) s.cancelledBillable += 1;
    }
  }
  return s;
}

/** Naliczone i wpływy (po zwrotach) w każdym miesiącu roku. */
function monthly(
  year: number,
  charges: ChargeDoc[],
  payments: PaymentDoc[],
  refunds: RefundDoc[],
): MonthPoint[] {
  const points = Array.from({ length: 12 }, (_, i) => ({
    month: `${year}-${String(i + 1).padStart(2, '0')}`,
    accruedGr: 0,
    receivedGr: 0,
  }));
  const at = (date: string) =>
    date.startsWith(`${year}-`) ? points[Number(date.slice(5, 7)) - 1] : undefined;
  for (const c of charges) if (!c.voidedAt) at(c.accrualDate)!.accruedGr += c.amountGr;
  for (const p of payments) {
    const point = p.voidedAt ? undefined : at(p.receivedOn);
    if (point) point.receivedGr += p.amountGr;
  }
  for (const r of refunds) if (!r.voidedAt) at(r.refundedOn)!.receivedGr -= r.amountGr;
  return points;
}
