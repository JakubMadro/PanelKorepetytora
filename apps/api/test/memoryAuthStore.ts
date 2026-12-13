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
} from '../src/data/authTypes';

/** Magazyn w pamięci do testów, z tą samą semantyką ETag co Cosmos DB. */
export class MemoryAuthStore implements AuthStore {
  readonly docs = new Map<string, Record<string, unknown> & { _etag: string }>();
  private etag = 0;

  private put<T extends { id: string }>(doc: T): T & { _etag: string } {
    const stored = { ...structuredClone(doc), _etag: String(++this.etag) };
    this.docs.set(doc.id, stored);
    return structuredClone(stored);
  }
  private get<T>(id: string): T | null {
    const d = this.docs.get(id);
    return d ? (structuredClone(d) as T) : null;
  }

  async getUser(login: string) {
    return this.get<UserRecord>(userPk(login));
  }
  async createUser(user: UserRecord) {
    if (this.docs.has(user.id)) throw new AlreadyExistsError(user.login);
    this.put(user);
  }
  async replaceUser(user: UserRecord) {
    const current = this.docs.get(user.id);
    if (!current) throw new Error('not found');
    if (user._etag && current._etag !== user._etag) throw new ConflictError(user.login);
    return this.put(user);
  }
  async listUsers() {
    return [...this.docs.values()]
      .filter((d) => d.type === 'user')
      .map((d) => structuredClone(d) as unknown as UserRecord);
  }
  async getSession(tokenHash: string) {
    return this.get<SessionRecord>(sessionPk(tokenHash));
  }
  async putSession(session: SessionRecord) {
    this.put(session);
  }
  async deleteUser(login: string) {
    this.docs.delete(userPk(login));
  }
  async deleteSession(tokenHash: string) {
    this.docs.delete(sessionPk(tokenHash));
  }
  async listSessions(login: string) {
    return [...this.docs.values()]
      .filter((d) => d.type === 'session' && d.login === login)
      .map((d) => structuredClone(d) as unknown as SessionRecord);
  }
  async getThrottle(key: string) {
    return this.get<ThrottleRecord>(throttlePk(key));
  }
  async putThrottle(record: ThrottleRecord) {
    this.put(record);
  }
  async deleteThrottle(key: string) {
    this.docs.delete(throttlePk(key));
  }
  async getFeed(tokenHash: string) {
    return this.get<FeedRecord>(feedPk(tokenHash));
  }
  async putFeed(feed: FeedRecord) {
    this.put(feed);
  }
  async deleteFeed(tokenHash: string) {
    this.docs.delete(feedPk(tokenHash));
  }
}
