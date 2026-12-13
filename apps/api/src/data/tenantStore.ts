import type { Container } from '@azure/cosmos';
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
export interface TenantStore {
  get<T extends TenantDoc>(tenantId: string, type: T['type'], id: string): Promise<T | null>;
  list<T extends TenantDoc>(tenantId: string, type: T['type']): Promise<T[]>;
  create<T extends TenantDoc>(doc: T): Promise<T>;
  /** Zapis z kontrolą wersji (ETag). Rzuca ConflictError, gdy dokument zmienił się w międzyczasie. */
  replace<T extends TenantDoc>(doc: T, etag: string): Promise<T>;
}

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

  async list<T extends TenantDoc>(tenantId: string, type: T['type']) {
    const { resources } = await this.container.items
      .query<T>(
        {
          query: 'SELECT * FROM c WHERE c.type = @type',
          parameters: [{ name: '@type', value: type }],
        },
        { partitionKey: tenantId },
      )
      .fetchAll();
    return resources;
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
