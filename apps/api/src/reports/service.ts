import type { ReportData } from '@panel/contracts';
import type { LessonDoc } from '../calendar/service';
import type { TenantStore, Where } from '../data/tenantStore';
import type { ChargeDoc, PaymentDoc, RefundDoc } from '../finance/service';

const ym = (date: string) => ({
  year: Number(date.slice(0, 4)),
  month: Number(date.slice(5, 7)),
});

/** Fakty do raportu roku i roku poprzedniego (porównanie rok do roku). */
export class ReportsService {
  constructor(private readonly store: TenantStore) {}

  async get(tenantId: string, year: number): Promise<ReportData> {
    const range = (field: string): Where[] => [
      { field, op: '>=', value: `${year - 1}-01-01` },
      { field, op: '<=', value: `${year}-12-31` },
    ];
    const [charges, payments, refunds, lessons] = await Promise.all([
      this.store.list<ChargeDoc>(tenantId, 'charge', range('accrualDate')),
      this.store.list<PaymentDoc>(tenantId, 'payment', range('receivedOn')),
      this.store.list<RefundDoc>(tenantId, 'refund', range('refundedOn')),
      this.store.list<LessonDoc>(tenantId, 'lesson', range('date')),
    ]);
    return {
      year,
      accrued: charges
        .filter((c) => !c.voidedAt)
        .map((c) => ({
          ...ym(c.accrualDate),
          studentId: c.studentId,
          subjectId: c.subjectId ?? null,
          amountGr: c.amountGr,
        })),
      cash: [
        ...payments
          .filter((p) => !p.voidedAt)
          .map((p) => ({ ...ym(p.receivedOn), studentId: p.studentId, amountGr: p.amountGr })),
        ...refunds
          .filter((r) => !r.voidedAt)
          .map((r) => ({ ...ym(r.refundedOn), studentId: r.studentId, amountGr: -r.amountGr })),
      ],
      lessons: lessons.flatMap((l) =>
        l.status === 'planned'
          ? []
          : [
              {
                ...ym(l.date),
                studentId: l.studentId,
                subjectId: l.subjectId,
                status: l.status,
                billable: l.status === 'completed' || (l.billing?.billable ?? false),
                minutes: l.durationMinutes,
              },
            ],
      ),
    };
  }
}
