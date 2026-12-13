import { ConflictError } from '../src/data/authTypes';
import type { BatchOp, OpenItems, TenantDoc, TenantStore, Where } from '../src/data/tenantStore';

function test(doc: Record<string, unknown>, w: Where): boolean {
  const v = doc[w.field] as Where['value'] | undefined;
  if (w.op === '=') return v === w.value;
  if (v === undefined || v === null || w.value === null) return false;
  if (w.op === '>=') return v >= w.value;
  if (w.op === '<=') return v <= w.value;
  if (w.op === '<') return v < w.value;
  return v > w.value;
}

/** Magazyn danych najemcy w pamięci, z tą samą semantyką ETag i partycji co Cosmos DB. */
export class MemoryTenantStore implements TenantStore {
  readonly docs = new Map<string, TenantDoc & { _etag: string }>();
  private etag = 0;

  private key = (tenantId: string, id: string) => `${tenantId}/${id}`;

  private put<T extends TenantDoc>(doc: T): T {
    const stored = { ...structuredClone(doc), _etag: `"${++this.etag}"` };
    this.docs.set(this.key(doc.tenantId, doc.id), stored);
    return structuredClone(stored);
  }

  async get<T extends TenantDoc>(tenantId: string, type: T['type'], id: string) {
    const d = this.docs.get(this.key(tenantId, id));
    return d && d.type === type ? (structuredClone(d) as unknown as T) : null;
  }

  async list<T extends TenantDoc>(tenantId: string, type: T['type'], where: Where[] = []) {
    return [...this.docs.values()]
      .filter(
        (d) =>
          d.tenantId === tenantId &&
          d.type === type &&
          where.every((w) => test(d as unknown as Record<string, unknown>, w)),
      )
      .map((d) => structuredClone(d) as unknown as T);
  }

  async listOpen<T extends TenantDoc>(tenantId: string, items: OpenItems) {
    const open = (d: Record<string, unknown>) => {
      if (d.voidedAt) return false;
      const n = (k: string) => d[k] as number;
      if (items === 'unpaidCharges') return d.type === 'charge' && n('paidGr') < n('amountGr');
      if (d.type !== 'payment') return false;
      const allocs = d.allocations as { amountGr: number }[];
      return n('amountGr') - n('refundedGr') - allocs.reduce((s, a) => s + a.amountGr, 0) > 0;
    };
    return [...this.docs.values()]
      .filter((d) => d.tenantId === tenantId && open(d as unknown as Record<string, unknown>))
      .map((d) => structuredClone(d) as unknown as T);
  }

  async listAll(tenantId: string) {
    return [...this.docs.values()]
      .filter((d) => d.tenantId === tenantId)
      .map((d) => structuredClone(d) as TenantDoc);
  }

  async create<T extends TenantDoc>(doc: T) {
    if (this.docs.has(this.key(doc.tenantId, doc.id))) throw new Error('409');
    return this.put(doc);
  }

  async replace<T extends TenantDoc>(doc: T, etag: string) {
    const current = this.docs.get(this.key(doc.tenantId, doc.id));
    if (!current || current._etag !== etag) throw new ConflictError(doc.id);
    return this.put(doc);
  }

  /** Licznik transakcji (do testów). */
  batches = 0;

  async batch(tenantId: string, ops: BatchOp[]) {
    if (ops.length > 100) throw new Error('Zbyt wiele operacji w transakcji');
    // Najpierw sprawdzamy wszystkie warunki, potem zapisujemy: wszystko albo nic.
    for (const op of ops) {
      if (op.kind === 'create') {
        if (op.doc.tenantId !== tenantId) throw new Error('Dokument innego najemcy');
        if (this.docs.has(this.key(tenantId, op.doc.id))) throw new ConflictError(op.doc.id);
      } else {
        const id = op.kind === 'delete' ? op.id : op.doc.id;
        if (this.docs.get(this.key(tenantId, id))?._etag !== op.etag) throw new ConflictError(id);
      }
    }
    for (const op of ops) {
      if (op.kind === 'delete') this.docs.delete(this.key(tenantId, op.id));
      else this.put(op.doc);
    }
    this.batches++;
  }
}
