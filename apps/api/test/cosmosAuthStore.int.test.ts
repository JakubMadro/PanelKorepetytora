/**
 * Test integracyjny z prawdziwym Cosmos DB (emulator). Uruchamiany, gdy ustawiono
 * COSMOS_TEST_ENDPOINT (lokalnie: docker, w CI: kontener usługi).
 */
import { CosmosClient, type Container } from '@azure/cosmos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import { hashToken } from '../src/auth/tokens';
import { CosmosAuthStore } from '../src/data/cosmosAuthStore';
import { ConflictError, feedPk } from '../src/data/authTypes';

const endpoint = process.env.COSMOS_TEST_ENDPOINT;
const key =
  process.env.COSMOS_TEST_KEY ??
  'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';
const PASS = 'Bardzo-dlugie-haslo-42';

describe.skipIf(!endpoint)('CosmosAuthStore (emulator)', () => {
  const dbId = `test-${Date.now()}`;
  let client: CosmosClient;
  let container: Container;
  let store: CosmosAuthStore;

  beforeAll(async () => {
    client = new CosmosClient({ endpoint: endpoint!, key });
    const { database } = await client.databases.createIfNotExists({ id: dbId });
    ({ container } = await database.containers.createIfNotExists({
      id: 'auth',
      partitionKey: { paths: ['/pk'] },
      defaultTtl: -1,
    }));
    store = new CosmosAuthStore(container);
  });

  afterAll(async () => {
    await client?.database(dbId).delete();
  });

  it('pełny cykl: konto, logowanie, sesja, zmiana hasła, wylogowanie', async () => {
    const service = new AuthService({ store, sleep: async () => {} });
    await service.createUser({
      login: 'marek',
      displayName: 'Marek',
      role: 'owner',
      temporaryPassword: PASS,
    });
    const { token } = await service.login('marek', PASS, { ip: '1.1.1.1', userAgent: null });
    const ctx = await service.authenticate(token);
    expect(ctx?.user.login).toBe('marek');
    const fresh = await service.changePassword(ctx!, PASS, 'Nowe-haslo-korepetytora');
    expect(await service.authenticate(token)).toBeNull();
    const ctx2 = await service.authenticate(fresh);
    expect(ctx2?.user.mustChangePassword).toBe(false);
    await service.logout(hashToken(fresh));
    expect(await service.authenticate(fresh)).toBeNull();
    expect((await store.listUsers()).map((u) => u.login)).toContain('marek');
  });

  it('wykrywa równoległą zmianę konta (ETag)', async () => {
    const service = new AuthService({ store, sleep: async () => {} });
    await service.createUser({
      login: 'ola',
      displayName: 'Ola',
      role: 'owner',
      temporaryPassword: PASS,
    });
    const a = (await store.getUser('ola'))!;
    const b = (await store.getUser('ola'))!;
    await store.replaceUser({ ...a, displayName: 'A' });
    await expect(store.replaceUser({ ...b, displayName: 'B' })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('zapisuje, odczytuje i usuwa wpis kalendarza', async () => {
    const hash = hashToken('token-kalendarza');
    await store.putFeed({
      id: feedPk(hash),
      pk: feedPk(hash),
      type: 'calendarFeed',
      login: 'marek',
      tenantId: 't1',
      createdAt: '2026-12-13T10:00:00.000Z',
    });
    expect(await store.getFeed(hash)).toMatchObject({ login: 'marek', tenantId: 't1' });
    await store.deleteFeed(hash);
    expect(await store.getFeed(hash)).toBeNull();
    await store.deleteFeed(hash);
  });
});
