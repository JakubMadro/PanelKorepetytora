import { ConflictError } from '../src/data/authTypes';
import type { TenantDoc, TenantStore } from '../src/data/tenantStore';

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

  async list<T extends TenantDoc>(tenantId: string, type: T['type']) {
    return [...this.docs.values()]
      .filter((d) => d.tenantId === tenantId && d.type === type)
      .map((d) => structuredClone(d) as unknown as T);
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
}
