import type { Container, ItemDefinition } from '@azure/cosmos';
import {
  AlreadyExistsError,
  ConflictError,
  feedPk,
  sessionPk,
  throttlePk,
  userPk,
  type AuthStore,
  type FeedRecord,
  type SessionRecord,
  type ThrottleRecord,
  type UserRecord,
} from './authTypes';

function statusOf(err: unknown): number | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? Number((err as { code: unknown }).code)
    : undefined;
}

async function readOrNull<T extends ItemDefinition>(
  container: Container,
  id: string,
): Promise<T | null> {
  try {
    const { resource } = await container.item(id, id).read<T>();
    return resource ?? null;
  } catch (err) {
    if (statusOf(err) === 404) return null;
    throw err;
  }
}

async function deleteIfExists(container: Container, id: string): Promise<void> {
  try {
    await container.item(id, id).delete();
  } catch (err) {
    if (statusOf(err) !== 404) throw err;
  }
}

/** Kontener `auth`: id dokumentu = klucz partycji, więc każdy odczyt to tani point read. */
export class CosmosAuthStore implements AuthStore {
  constructor(private readonly container: Container) {}

  getUser(login: string) {
    return readOrNull<UserRecord>(this.container, userPk(login));
  }

  async createUser(user: UserRecord) {
    try {
      await this.container.items.create(user);
    } catch (err) {
      if (statusOf(err) === 409) throw new AlreadyExistsError(user.login);
      throw err;
    }
  }

  async replaceUser(user: UserRecord) {
    try {
      const { resource } = await this.container
        .item(user.id, user.pk)
        .replace<UserRecord>(
          user,
          user._etag ? { accessCondition: { type: 'IfMatch', condition: user._etag } } : {},
        );
      if (!resource) throw new Error('Brak dokumentu po zapisie');
      return resource;
    } catch (err) {
      if (statusOf(err) === 412) throw new ConflictError(user.login);
      throw err;
    }
  }

  async listUsers() {
    const { resources } = await this.container.items
      .query<UserRecord>({
        query: 'SELECT * FROM c WHERE c.type = @type ORDER BY c.login',
        parameters: [{ name: '@type', value: 'user' }],
      })
      .fetchAll();
    return resources;
  }

  getSession(tokenHash: string) {
    return readOrNull<SessionRecord>(this.container, sessionPk(tokenHash));
  }

  async putSession(session: SessionRecord) {
    await this.container.items.upsert(session);
  }

  deleteUser(login: string) {
    return deleteIfExists(this.container, userPk(login));
  }

  deleteSession(tokenHash: string) {
    return deleteIfExists(this.container, sessionPk(tokenHash));
  }

  async listSessions(login: string) {
    const { resources } = await this.container.items
      .query<SessionRecord>({
        query: 'SELECT * FROM c WHERE c.type = @type AND c.login = @login',
        parameters: [
          { name: '@type', value: 'session' },
          { name: '@login', value: login },
        ],
      })
      .fetchAll();
    return resources;
  }

  getThrottle(key: string) {
    return readOrNull<ThrottleRecord>(this.container, throttlePk(key));
  }

  async putThrottle(record: ThrottleRecord) {
    await this.container.items.upsert(record);
  }

  deleteThrottle(key: string) {
    return deleteIfExists(this.container, throttlePk(key));
  }

  getFeed(tokenHash: string) {
    return readOrNull<FeedRecord>(this.container, feedPk(tokenHash));
  }

  async putFeed(feed: FeedRecord) {
    await this.container.items.upsert(feed);
  }

  deleteFeed(tokenHash: string) {
    return deleteIfExists(this.container, feedPk(tokenHash));
  }
}
