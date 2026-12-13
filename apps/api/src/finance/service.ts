import type {
  AllocationInput,
  Charge,
  ChargeSource,
  FinanceSummary,
  Payment,
  PaymentMethod,
  Refund,
  StudentBalance,
} from '@panel/contracts';
import {
  allocateFifo,
  byAccrual,
  chargeStatus,
  coverFromCredit,
  MoneyError,
  newId,
  outstanding,
  takeForRefund,
  validateAllocations,
} from '@panel/domain';
import { ConflictError } from '../data/authTypes';
import { MAX_BATCH_OPS, type BatchOp, type TenantDoc, type TenantStore } from '../data/tenantStore';
import { HttpError, notFound } from '../http/errors';
import type { StudentsService } from '../students/service';

export interface ChargeDoc extends TenantDoc {
  type: 'charge';
  studentId: string;
  lessonId: string | null;
  /** Przedmiot zajęć (do raportów według przedmiotów); null dla należności ręcznych. */
  subjectId: string | null;
  source: ChargeSource;
  description: string | null;
  amountGr: number;
  /** Suma rozliczeń wskazujących na tę należność (utrzymywana w tej samej transakcji). */
  paidGr: number;
  accrualDate: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface PaymentDoc extends TenantDoc {
  type: 'payment';
  studentId: string;
  amountGr: number;
  receivedOn: string;
  method: PaymentMethod;
  note: string | null;
  allocations: AllocationInput[];
  refundedGr: number;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface RefundDoc extends TenantDoc {
  type: 'refund';
  studentId: string;
  amountGr: number;
  refundedOn: string;
  method: PaymentMethod;
  note: string | null;
  sources: { paymentId: string; amountGr: number }[];
  voidedAt: string | null;
}

const sum = (xs: { amountGr: number }[]) => xs.reduce((s, x) => s + x.amountGr, 0);
export const unallocated = (p: PaymentDoc) =>
  p.voidedAt ? 0 : p.amountGr - sum(p.allocations) - p.refundedGr;

function version(doc: TenantDoc): string {
  if (!doc._etag) throw new Error('Dokument bez ETag');
  return doc._etag;
}

function strip<T extends TenantDoc>(doc: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) if (!k.startsWith('_')) out[k] = v;
  return out as T;
}

export function toCharge(d: ChargeDoc): Charge {
  return {
    id: d.id,
    studentId: d.studentId,
    lessonId: d.lessonId,
    subjectId: d.subjectId,
    source: d.source,
    description: d.description,
    amountGr: d.amountGr,
    paidGr: d.paidGr,
    status: chargeStatus(d.amountGr, d.paidGr),
    accrualDate: d.accrualDate,
    voidedAt: d.voidedAt,
    voidReason: d.voidReason,
    createdAt: d.createdAt,
    version: version(d),
  };
}

export function toPayment(d: PaymentDoc): Payment {
  return {
    id: d.id,
    studentId: d.studentId,
    amountGr: d.amountGr,
    receivedOn: d.receivedOn,
    method: d.method,
    note: d.note,
    allocations: d.allocations,
    refundedGr: d.refundedGr,
    unallocatedGr: unallocated(d),
    voidedAt: d.voidedAt,
    voidReason: d.voidReason,
    createdAt: d.createdAt,
    version: version(d),
  };
}

export function toRefund(d: RefundDoc): Refund {
  return {
    id: d.id,
    studentId: d.studentId,
    amountGr: d.amountGr,
    refundedOn: d.refundedOn,
    method: d.method,
    note: d.note,
    sources: d.sources,
    voidedAt: d.voidedAt,
    createdAt: d.createdAt,
    version: version(d),
  };
}

const invalid = (field: string, message: string) =>
  new HttpError('VALIDATION_ERROR', 'Popraw zaznaczone pola.', { [field]: message });

/**
 * Rozliczenia jednego ucznia w pamięci: wszystkie zmiany (należności, wpłaty, zwroty) są
 * najpierw liczone tutaj, a potem zapisywane jedną transakcją z kontrolą wersji każdego
 * dokumentu. Dzięki temu suma rozliczeń zawsze zgadza się z `paidGr` należności.
 */
export class StudentLedger {
  private readonly dirty = new Set<string>();
  private readonly created = new Set<string>();
  readonly charges = new Map<string, ChargeDoc>();
  readonly payments = new Map<string, PaymentDoc>();
  readonly refunds = new Map<string, RefundDoc>();

  constructor(
    readonly tenantId: string,
    readonly studentId: string,
    private readonly now: string,
    docs: { charges: ChargeDoc[]; payments: PaymentDoc[]; refunds: RefundDoc[] },
  ) {
    for (const c of docs.charges) this.charges.set(c.id, c);
    for (const p of docs.payments) this.payments.set(p.id, p);
    for (const r of docs.refunds) this.refunds.set(r.id, r);
  }

  private touch(doc: TenantDoc) {
    doc.updatedAt = this.now;
    this.dirty.add(doc.id);
  }

  private openCharges(exceptPaymentId?: string) {
    return [...this.charges.values()]
      .filter((c) => !c.voidedAt)
      .map((c) => {
        // przy zmianie rozliczeń płatności liczymy, ile brakuje bez jej obecnych kwot
        const own = exceptPaymentId
          ? sum(this.payments.get(exceptPaymentId)!.allocations.filter((a) => a.chargeId === c.id))
          : 0;
        return {
          id: c.id,
          accrualDate: c.accrualDate,
          amountGr: c.amountGr,
          paidGr: c.paidGr - own,
        };
      })
      .filter((c) => outstanding(c) > 0);
  }

  private credit() {
    return [...this.payments.values()]
      .filter((p) => !p.voidedAt)
      .map((p) => ({ id: p.id, receivedOn: p.receivedOn, availableGr: unallocated(p) }))
      .filter((s) => s.availableGr > 0);
  }

  private applyAllocation(paymentId: string, chargeId: string, amountGr: number) {
    const p = this.payments.get(paymentId)!;
    const c = this.charges.get(chargeId)!;
    const existing = p.allocations.find((a) => a.chargeId === chargeId);
    if (existing) existing.amountGr += amountGr;
    else p.allocations.push({ chargeId, amountGr });
    c.paidGr += amountGr;
    this.touch(p);
    this.touch(c);
  }

  /** Nowa należność, od razu pokrywana z przedpłat ucznia (FIFO). */
  addCharge(spec: {
    lessonId: string | null;
    subjectId: string | null;
    source: ChargeSource;
    description: string | null;
    amountGr: number;
    accrualDate: string;
  }): ChargeDoc {
    const charge: ChargeDoc = {
      id: newId(),
      tenantId: this.tenantId,
      type: 'charge',
      studentId: this.studentId,
      ...spec,
      paidGr: 0,
      voidedAt: null,
      voidReason: null,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.charges.set(charge.id, charge);
    this.created.add(charge.id);
    for (const take of coverFromCredit(charge.amountGr, this.credit())) {
      this.applyAllocation(take.paymentId, charge.id, take.amountGr);
    }
    return charge;
  }

  /** Unieważnienie należności: jej rozliczenia wracają do przedpłaty płatności. */
  voidCharge(chargeId: string, reason: string | null) {
    const c = this.charges.get(chargeId);
    if (!c || c.voidedAt) return;
    for (const p of this.payments.values()) {
      const before = p.allocations.length;
      p.allocations = p.allocations.filter((a) => a.chargeId !== chargeId);
      if (p.allocations.length !== before) this.touch(p);
    }
    c.paidGr = 0;
    c.voidedAt = this.now;
    c.voidReason = reason;
    this.touch(c);
    this.settleFromCredit();
  }

  /**
   * Uwolniona przedpłata od razu pokrywa zaległe należności (najstarsze najpierw), żeby uczeń
   * nie miał jednocześnie długu i niewykorzystanej wpłaty.
   */
  private settleFromCredit() {
    const open = this.openCharges().sort(byAccrual);
    for (const c of open) {
      for (const take of coverFromCredit(outstanding(c), this.credit())) {
        this.applyAllocation(take.paymentId, c.id, take.amountGr);
      }
    }
  }

  addPayment(spec: {
    amountGr: number;
    receivedOn: string;
    method: PaymentMethod;
    note: string | null;
    allocations: AllocationInput[] | null;
  }): PaymentDoc {
    const open = this.openCharges();
    const allocations = spec.allocations ?? allocateFifo(spec.amountGr, open);
    validateAllocations(spec.amountGr, allocations, open);
    const payment: PaymentDoc = {
      id: newId(),
      tenantId: this.tenantId,
      type: 'payment',
      studentId: this.studentId,
      amountGr: spec.amountGr,
      receivedOn: spec.receivedOn,
      method: spec.method,
      note: spec.note,
      allocations: [],
      refundedGr: 0,
      voidedAt: null,
      voidReason: null,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.payments.set(payment.id, payment);
    this.created.add(payment.id);
    for (const a of allocations) this.applyAllocation(payment.id, a.chargeId, a.amountGr);
    return payment;
  }

  /** Ręczna zmiana rozliczenia płatności (cofnięcie albo przeniesienie na inne zajęcia). */
  setAllocations(paymentId: string, allocations: AllocationInput[]) {
    const p = this.payments.get(paymentId);
    if (!p || p.voidedAt) throw new MoneyError('płatność nie istnieje albo jest unieważniona');
    const open = this.openCharges(paymentId);
    validateAllocations(p.amountGr - p.refundedGr, allocations, open);
    for (const a of p.allocations) {
      this.charges.get(a.chargeId)!.paidGr -= a.amountGr;
      this.touch(this.charges.get(a.chargeId)!);
    }
    p.allocations = [];
    this.touch(p);
    for (const a of allocations) this.applyAllocation(paymentId, a.chargeId, a.amountGr);
  }

  voidPayment(paymentId: string, reason: string | null) {
    const p = this.payments.get(paymentId);
    if (!p || p.voidedAt) throw new MoneyError('płatność nie istnieje albo jest już unieważniona');
    if (p.refundedGr > 0) {
      throw new MoneyError('najpierw unieważnij zwrot wypłacony z tej płatności');
    }
    for (const a of p.allocations) {
      const c = this.charges.get(a.chargeId)!;
      c.paidGr -= a.amountGr;
      this.touch(c);
    }
    p.allocations = [];
    p.voidedAt = this.now;
    p.voidReason = reason;
    this.touch(p);
  }

  addRefund(spec: {
    amountGr: number;
    refundedOn: string;
    method: PaymentMethod;
    note: string | null;
  }) {
    const sources = takeForRefund(spec.amountGr, this.credit());
    const refund: RefundDoc = {
      id: newId(),
      tenantId: this.tenantId,
      type: 'refund',
      studentId: this.studentId,
      ...spec,
      sources,
      voidedAt: null,
      createdAt: this.now,
      updatedAt: this.now,
    };
    for (const s of sources) {
      const p = this.payments.get(s.paymentId)!;
      p.refundedGr += s.amountGr;
      this.touch(p);
    }
    this.refunds.set(refund.id, refund);
    this.created.add(refund.id);
    return refund;
  }

  voidRefund(refundId: string) {
    const r = this.refunds.get(refundId);
    if (!r || r.voidedAt) throw new MoneyError('zwrot nie istnieje albo jest już unieważniony');
    for (const s of r.sources) {
      const p = this.payments.get(s.paymentId)!;
      p.refundedGr -= s.amountGr;
      this.touch(p);
    }
    r.voidedAt = this.now;
    this.touch(r);
    this.settleFromCredit();
  }

  /** Operacje do jednej transakcji (nowe dokumenty i zmienione z ich wersjami). */
  ops(): BatchOp[] {
    const ops: BatchOp[] = [];
    const all = new Map<string, TenantDoc>([...this.charges, ...this.payments, ...this.refunds]);
    for (const id of this.created) ops.push({ kind: 'create', doc: strip(all.get(id)!) });
    for (const id of this.dirty) {
      if (this.created.has(id)) continue;
      const doc = all.get(id)!;
      ops.push({ kind: 'replace', doc: strip(doc), etag: version(doc) });
    }
    return ops;
  }
}

export interface FinanceDeps {
  store: TenantStore;
  students: StudentsService;
  now?: () => Date;
}

export class FinanceService {
  private readonly store: TenantStore;
  private readonly students: StudentsService;
  private readonly now: () => Date;

  constructor(deps: FinanceDeps) {
    this.store = deps.store;
    this.students = deps.students;
    this.now = deps.now ?? (() => new Date());
  }

  async ledger(tenantId: string, studentId: string): Promise<StudentLedger> {
    const where = [{ field: 'studentId', op: '=' as const, value: studentId }];
    const [charges, payments, refunds] = await Promise.all([
      this.store.list<ChargeDoc>(tenantId, 'charge', where),
      this.store.list<PaymentDoc>(tenantId, 'payment', where),
      this.store.list<RefundDoc>(tenantId, 'refund', where),
    ]);
    return new StudentLedger(tenantId, studentId, this.now().toISOString(), {
      charges,
      payments,
      refunds,
    });
  }

  /** Zapis transakcji; przy kolizji z inną zmianą prosimy o odświeżenie. */
  async commit(tenantId: string, ops: BatchOp[]) {
    if (ops.length > MAX_BATCH_OPS) {
      throw new HttpError(
        'BAD_REQUEST',
        'Ta operacja zmienia zbyt wiele rozliczeń naraz. Rozlicz płatność ręcznie na mniejszą liczbę zajęć.',
      );
    }
    try {
      await this.store.batch(tenantId, ops);
    } catch (err) {
      if (err instanceof ConflictError) {
        throw new HttpError(
          'CONFLICT',
          'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.',
        );
      }
      throw err;
    }
  }

  private async withLedger<T>(
    tenantId: string,
    studentId: string,
    change: (l: StudentLedger) => T,
  ): Promise<T> {
    const ledger = await this.ledger(tenantId, studentId);
    let result: T;
    try {
      result = change(ledger);
    } catch (err) {
      if (err instanceof MoneyError)
        throw new HttpError('BAD_REQUEST', `Nie można zapisać: ${err.message}.`);
      throw err;
    }
    await this.commit(tenantId, ledger.ops());
    return result;
  }

  private async assertStudent(tenantId: string, studentId: string) {
    try {
      const s = await this.students.getStudent(tenantId, studentId);
      if (s.anonymizedAt) throw new Error('anonymized');
    } catch {
      throw invalid('studentId', 'Wybierz ucznia z listy.');
    }
  }

  // --- Operacje ---

  async createPayment(
    tenantId: string,
    req: {
      studentId: string;
      amountGr: number;
      receivedOn: string;
      method: PaymentMethod;
      note: string | null;
      allocations: AllocationInput[] | null;
    },
  ) {
    await this.assertStudent(tenantId, req.studentId);
    const p = await this.withLedger(tenantId, req.studentId, (l) => l.addPayment(req));
    return this.getPayment(tenantId, p.id);
  }

  async setAllocations(
    tenantId: string,
    paymentId: string,
    expectedVersion: string,
    allocations: AllocationInput[],
  ) {
    const p = await this.getPayment(tenantId, paymentId);
    if (p._etag !== expectedVersion)
      throw new HttpError(
        'CONFLICT',
        'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.',
      );
    await this.withLedger(tenantId, p.studentId, (l) => l.setAllocations(paymentId, allocations));
    return this.getPayment(tenantId, paymentId);
  }

  async voidPayment(
    tenantId: string,
    paymentId: string,
    expectedVersion: string,
    reason: string | null,
  ) {
    const p = await this.getPayment(tenantId, paymentId);
    if (p._etag !== expectedVersion)
      throw new HttpError(
        'CONFLICT',
        'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.',
      );
    await this.withLedger(tenantId, p.studentId, (l) => l.voidPayment(paymentId, reason));
    return this.getPayment(tenantId, paymentId);
  }

  async createRefund(
    tenantId: string,
    req: {
      studentId: string;
      amountGr: number;
      refundedOn: string;
      method: PaymentMethod;
      note: string | null;
    },
  ) {
    await this.assertStudent(tenantId, req.studentId);
    const r = await this.withLedger(tenantId, req.studentId, (l) => l.addRefund(req));
    return this.getDoc<RefundDoc>(tenantId, 'refund', r.id, 'Zwrot');
  }

  async voidRefund(tenantId: string, refundId: string, expectedVersion: string) {
    const r = await this.getDoc<RefundDoc>(tenantId, 'refund', refundId, 'Zwrot');
    if (r._etag !== expectedVersion)
      throw new HttpError(
        'CONFLICT',
        'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.',
      );
    await this.withLedger(tenantId, r.studentId, (l) => l.voidRefund(refundId));
    return this.getDoc<RefundDoc>(tenantId, 'refund', refundId, 'Zwrot');
  }

  /** Należność ręczna (np. materiały), od razu pokrywana z przedpłaty. */
  async createCharge(
    tenantId: string,
    req: { studentId: string; amountGr: number; accrualDate: string; description: string },
  ) {
    await this.assertStudent(tenantId, req.studentId);
    const c = await this.withLedger(tenantId, req.studentId, (l) =>
      l.addCharge({ ...req, lessonId: null, subjectId: null, source: 'manual' }),
    );
    return this.getDoc<ChargeDoc>(tenantId, 'charge', c.id, 'Należność');
  }

  /** Unieważnić ręcznie można tylko należność ręczną; należności z zajęć zmienia status zajęć. */
  async voidCharge(
    tenantId: string,
    chargeId: string,
    expectedVersion: string,
    reason: string | null,
  ) {
    const c = await this.getDoc<ChargeDoc>(tenantId, 'charge', chargeId, 'Należność');
    if (c._etag !== expectedVersion)
      throw new HttpError(
        'CONFLICT',
        'Dane zmieniły się na innym urządzeniu. Odśwież i spróbuj ponownie.',
      );
    if (c.lessonId) {
      throw new HttpError(
        'BAD_REQUEST',
        'Ta należność wynika z zajęć. Zmień status zajęć w kalendarzu, a należność zmieni się sama.',
      );
    }
    await this.withLedger(tenantId, c.studentId, (l) => l.voidCharge(chargeId, reason));
    return this.getDoc<ChargeDoc>(tenantId, 'charge', chargeId, 'Należność');
  }

  // --- Odczyt ---

  private async getDoc<T extends TenantDoc>(
    tenantId: string,
    type: T['type'],
    id: string,
    what: string,
  ) {
    const doc = await this.store.get<T>(tenantId, type, id);
    if (!doc) throw notFound(what);
    return doc;
  }

  getPayment(tenantId: string, id: string) {
    return this.getDoc<PaymentDoc>(tenantId, 'payment', id, 'Płatność');
  }

  async listCharges(tenantId: string, f: { from?: string; to?: string; studentId?: string }) {
    const docs = await this.store.list<ChargeDoc>(tenantId, 'charge', [
      ...(f.studentId ? [{ field: 'studentId', op: '=' as const, value: f.studentId }] : []),
      ...(f.from ? [{ field: 'accrualDate', op: '>=' as const, value: f.from }] : []),
      ...(f.to ? [{ field: 'accrualDate', op: '<=' as const, value: f.to }] : []),
    ]);
    return docs.sort(
      (a, b) => b.accrualDate.localeCompare(a.accrualDate) || b.id.localeCompare(a.id),
    );
  }

  async listPayments(tenantId: string, f: { from?: string; to?: string; studentId?: string }) {
    const where = (field: string) => [
      ...(f.studentId ? [{ field: 'studentId', op: '=' as const, value: f.studentId }] : []),
      ...(f.from ? [{ field, op: '>=' as const, value: f.from }] : []),
      ...(f.to ? [{ field, op: '<=' as const, value: f.to }] : []),
    ];
    const [payments, refunds] = await Promise.all([
      this.store.list<PaymentDoc>(tenantId, 'payment', where('receivedOn')),
      this.store.list<RefundDoc>(tenantId, 'refund', where('refundedOn')),
    ]);
    return {
      payments: payments.sort(
        (a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.id.localeCompare(a.id),
      ),
      refunds: refunds.sort(
        (a, b) => b.refundedOn.localeCompare(a.refundedOn) || b.id.localeCompare(a.id),
      ),
    };
  }

  /** Salda wszystkich uczniów (stan na dziś) i miary okresu (docs/ETAP1, 6.1). */
  async summary(tenantId: string, from: string, to: string): Promise<FinanceSummary> {
    // Salda z otwartych pozycji, miary okresu z dokumentów okresu: bez czytania całej historii.
    const range = (field: string) => [
      { field, op: '>=' as const, value: from },
      { field, op: '<=' as const, value: to },
    ];
    const [unpaid, withCredit, charges, payments, refunds] = await Promise.all([
      this.store.listOpen<ChargeDoc>(tenantId, 'unpaidCharges'),
      this.store.listOpen<PaymentDoc>(tenantId, 'paymentsWithCredit'),
      this.store.list<ChargeDoc>(tenantId, 'charge', range('accrualDate')),
      this.store.list<PaymentDoc>(tenantId, 'payment', range('receivedOn')),
      this.store.list<RefundDoc>(tenantId, 'refund', range('refundedOn')),
    ]);
    const live = <T extends { voidedAt: string | null }>(xs: T[]) => xs.filter((x) => !x.voidedAt);
    const balances = new Map<string, StudentBalance>();
    const bal = (id: string) => {
      let b = balances.get(id);
      if (!b) {
        b = { studentId: id, debtGr: 0, creditGr: 0, unpaidCount: 0, oldestUnpaid: null };
        balances.set(id, b);
      }
      return b;
    };
    for (const c of live(unpaid)) {
      const owed = c.amountGr - c.paidGr;
      if (owed <= 0) continue;
      const b = bal(c.studentId);
      b.debtGr += owed;
      b.unpaidCount += 1;
      if (!b.oldestUnpaid || c.accrualDate < b.oldestUnpaid) b.oldestUnpaid = c.accrualDate;
    }
    for (const p of live(withCredit)) {
      const left = unallocated(p);
      if (left > 0) bal(p.studentId).creditGr += left;
    }
    const refundedGr = sum(live(refunds));
    const all = [...balances.values()];
    return {
      from,
      to,
      accruedGr: sum(live(charges)),
      receivedGr: sum(live(payments)) - refundedGr,
      refundedGr,
      debtGr: all.reduce((s, b) => s + b.debtGr, 0),
      creditGr: all.reduce((s, b) => s + b.creditGr, 0),
      balances: all.sort((a, b) => b.debtGr - a.debtGr || b.creditGr - a.creditGr),
    };
  }

  /** Kontrola spójności (docs/ETAP1, 6.5): paidGr każdej należności = suma rozliczeń. */
  async consistency(tenantId: string) {
    const [charges, payments] = await Promise.all([
      this.store.list<ChargeDoc>(tenantId, 'charge'),
      this.store.list<PaymentDoc>(tenantId, 'payment'),
    ]);
    const allocated = new Map<string, number>();
    for (const p of payments) {
      if (p.voidedAt) continue;
      for (const a of p.allocations)
        allocated.set(a.chargeId, (allocated.get(a.chargeId) ?? 0) + a.amountGr);
    }
    const problems = charges
      .filter(
        (c) => (c.voidedAt ? 0 : c.paidGr) !== (allocated.get(c.id) ?? 0) || c.paidGr > c.amountGr,
      )
      .map((c) => ({ chargeId: c.id, paidGr: c.paidGr, allocatedGr: allocated.get(c.id) ?? 0 }));
    const overdrawn = payments
      .filter((p) => !p.voidedAt && unallocated(p) < 0)
      .map((p) => ({ paymentId: p.id, unallocatedGr: unallocated(p) }));
    return { ok: problems.length === 0 && overdrawn.length === 0, problems, overdrawn };
  }

  /** RODO: notatki płatności i zwrotów mogą zawierać dane osobowe. */
  async clearNotesForStudent(tenantId: string, studentId: string) {
    const ledger = await this.ledger(tenantId, studentId);
    const ops: BatchOp[] = [];
    const now = this.now().toISOString();
    for (const d of [...ledger.payments.values(), ...ledger.refunds.values()]) {
      if (!d.note) continue;
      ops.push({
        kind: 'replace',
        doc: strip({ ...d, note: null, updatedAt: now }),
        etag: version(d),
      });
    }
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS)
      await this.commit(tenantId, ops.slice(i, i + MAX_BATCH_OPS));
  }
}
