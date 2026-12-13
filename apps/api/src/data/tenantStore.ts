import type { Container, JSONObject, OperationInput } from '@azure/cosmos';
import { ConflictError } from './authTypes';

/** Wspólne pola każdego dokumentu w kontenerze `tenantData` (pk = tenantId). */
export interface TenantDoc {
  id: string;
  tenantId: string;
  type: string;
  createdAt: string;
  updatedAt: string;
  _etag?: string;
}

/**
 * Dostęp do danych jednego korepetytora. Każda operacja wymaga tenantId pochodzącego z sesji,
 * więc nie da się odczytać ani zapisać danych innego najemcy.
 */
/** Warunek zapytania na polu dokumentu (nazwa pola z kodu, nigdy z żądania). */
export interface Where {
  field: string;
  op: '=' | '>=' | '<=' | '<' | '>';
  value: string | number | boolean | null;
}

/**
 * Otwarte pozycje finansowe: nieopłacone należności i płatności z niewykorzystaną kwotą.
 * Dzięki nim saldo nie wymaga czytania całej historii (docs/ETAP4-testy.md, pomiar bazy).
 * Baza może zwrócić nadzbiór (np. każdą płatność bez rozliczeń); dokładny warunek
 * i tak liczy serwis finansów.
 */
export type OpenItems = 'unpaidCharges' | 'paymentsWithCredit';

const OPEN_ITEMS_SQL: Record<OpenItems, string> = {
  unpaidCharges: "c.type = 'charge' AND NOT IS_STRING(c.voidedAt) AND c.paidGr < c.amountGr",
  paymentsWithCredit:
    "c.type = 'payment' AND NOT IS_STRING(c.voidedAt) AND (ARRAY_LENGTH(c.allocations) = 0" +
    ' OR c.amountGr - c.refundedGr > (SELECT VALUE SUM(a.amountGr) FROM a IN c.allocations))',
};

/** Operacja w transakcji (wszystkie albo żadna, w jednej partycji najemcy). */
export type BatchOp =
  | { kind: 'create'; doc: TenantDoc }
  | { kind: 'replace'; doc: TenantDoc; etag: string }
  | { kind: 'delete'; id: string; etag: string };

/** Limit operacji w jednej transakcji Cosmos DB. */
export const MAX_BATCH_OPS = 100;

export interface TenantStore {
  get<T extends TenantDoc>(tenantId: string, type: T['type'], id: string): Promise<T | null>;
  list<T extends TenantDoc>(tenantId: string, type: T['type'], where?: Where[]): Promise<T[]>;
  listOpen<T extends TenantDoc>(tenantId: string, items: OpenItems): Promise<T[]>;
  /** Wszystkie dokumenty najemcy (eksport, dane demo, usuwanie konta). */
  listAll(tenantId: string): Promise<TenantDoc[]>;
  /** Transakcja: rzuca ConflictError, gdy którykolwiek dokument zmienił się w międzyczasie. */
  batch(tenantId: string, ops: BatchOp[]): Promise<void>;
  create<T extends TenantDoc>(doc: T): Promise<T>;
  /** Zapis z kontrolą wersji (ETag). Rzuca ConflictError, gdy dokument zmienił się w międzyczasie. */
  replace<T extends TenantDoc>(doc: T, etag: string): Promise<T>;
}

const FIELD_RE = /^[a-zA-Z][a-zA-Z0-9]*$/;

function statusOf(err: unknown): number | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? Number((err as { code: unknown }).code)
    : undefined;
}

export class CosmosTenantStore implements TenantStore {
  constructor(private readonly container: Container) {}

  async get<T extends TenantDoc>(tenantId: string, type: T['type'], id: string) {
    try {
      const { resource } = await this.container.item(id, tenantId).read<T>();
      return resource && resource.type === type ? resource : null;
    } catch (err) {
      if (statusOf(err) === 404) return null;
      throw err;
    }
  }

  async list<T extends TenantDoc>(tenantId: string, type: T['type'], where: Where[] = []) {
    const clauses = ['c.type = @type'];
    const parameters: { name: string; value: Where['value'] }[] = [{ name: '@type', value: type }];
    where.forEach((w, i) => {
      if (!FIELD_RE.test(w.field)) throw new Error(`Niedozwolone pole: ${w.field}`);
      clauses.push(`c.${w.field} ${w.op} @p${i}`);
      parameters.push({ name: `@p${i}`, value: w.value });
    });
    const { resources } = await this.container.items
      .query<T>(
        { query: `SELECT * FROM c WHERE ${clauses.join(' AND ')}`, parameters },
        { partitionKey: tenantId },
      )
      .fetchAll();
    return resources;
  }

  async listOpen<T extends TenantDoc>(tenantId: string, items: OpenItems) {
    const { resources } = await this.container.items
      .query<T>(`SELECT * FROM c WHERE ${OPEN_ITEMS_SQL[items]}`, { partitionKey: tenantId })
      .fetchAll();
    return resources;
  }

  async listAll(tenantId: string) {
    const { resources } = await this.container.items
      .query<TenantDoc>({ query: 'SELECT * FROM c' }, { partitionKey: tenantId })
      .fetchAll();
    return resources;
  }

  async batch(tenantId: string, ops: BatchOp[]) {
    if (ops.length === 0) return;
    if (ops.length > MAX_BATCH_OPS) throw new Error('Zbyt wiele operacji w transakcji');
    const operations: OperationInput[] = ops.map((op) => {
      if (op.kind !== 'delete' && op.doc.tenantId !== tenantId)
        throw new Error('Dokument innego najemcy');
      switch (op.kind) {
        case 'create':
          return { operationType: 'Create', resourceBody: op.doc as unknown as JSONObject };
        case 'replace':
          return {
            operationType: 'Replace',
            id: op.doc.id,
            resourceBody: op.doc as unknown as JSONObject,
            ifMatch: op.etag,
          };
        case 'delete':
          return { operationType: 'Delete', id: op.id, ifMatch: op.etag };
      }
    });
    const response = await this.container.items.batch(operations, tenantId);
    const results = response.result ?? [];
    const failed = results.find((r) => r.statusCode >= 400 && r.statusCode !== 424);
    if (failed || results.length !== ops.length) {
      if (failed && [404, 409, 412].includes(failed.statusCode)) throw new ConflictError('batch');
      throw new Error(`Transakcja nie powiodła się (${failed?.statusCode ?? response.code})`);
    }
  }

  async create<T extends TenantDoc>(doc: T) {
    const { resource } = await this.container.items.create<T>(doc);
    if (!resource) throw new Error('Brak dokumentu po zapisie');
    return resource;
  }

  async replace<T extends TenantDoc>(doc: T, etag: string) {
    try {
      const { resource } = await this.container
        .item(doc.id, doc.tenantId)
        .replace<T>(doc, { accessCondition: { type: 'IfMatch', condition: etag } });
      if (!resource) throw new Error('Brak dokumentu po zapisie');
      return resource;
    } catch (err) {
      if (statusOf(err) === 412) throw new ConflictError(doc.id);
      throw err;
    }
  }
}
