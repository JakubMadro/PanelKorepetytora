import type { Role, UserStatus } from '@panel/contracts';

/** Dokument konta w kontenerze `auth` (pk = "user:<login>"). */
export interface UserRecord {
  id: string;
  pk: string;
  type: 'user';
  userId: string;
  login: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  /** Najemca (gabinet korepetytora). Administrator nie ma najemcy. */
  tenantId: string | null;
  passwordHash: string;
  mustChangePassword: boolean;
  failedLogins: number;
  lockedUntil: string | null;
  passwordChangedAt: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  _etag?: string;
}

/** Dokument sesji (pk = "session:<sha256 tokenu>"). Samego tokenu nie przechowujemy. */
export interface SessionRecord {
  id: string;
  pk: string;
  type: 'session';
  /** Krótki, publiczny identyfikator sesji (do listy aktywnych sesji). */
  sessionId: string;
  login: string;
  createdAt: string;
  lastSeenAt: string;
  absoluteExpiresAt: string;
  userAgent: string | null;
  /** Czas życia dokumentu w sekundach (TTL Cosmos DB). */
  ttl: number;
}

/** Licznik nieudanych prób logowania (pk = "throttle:<klucz>"). */
export interface ThrottleRecord {
  id: string;
  pk: string;
  type: 'throttle';
  count: number;
  windowStartedAt: string;
  ttl: number;
}

/**
 * Sekretny adres kalendarza (pk = "feed:<sha256 tokenu>"). Samego tokenu nie przechowujemy;
 * ważny jest tylko adres wskazany w ustawieniach najemcy (unieważnianie, docs/ETAP1 7.5).
 */
export interface FeedRecord {
  id: string;
  pk: string;
  type: 'calendarFeed';
  login: string;
  tenantId: string;
  createdAt: string;
}

export interface AuthStore {
  getUser(login: string): Promise<UserRecord | null>;
  createUser(user: UserRecord): Promise<void>;
  /** Zapis z kontrolą współbieżności (ETag). Rzuca ConflictError przy kolizji. */
  replaceUser(user: UserRecord): Promise<UserRecord>;
  listUsers(): Promise<UserRecord[]>;
  deleteUser(login: string): Promise<void>;

  getSession(tokenHash: string): Promise<SessionRecord | null>;
  putSession(session: SessionRecord): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  listSessions(login: string): Promise<SessionRecord[]>;

  getThrottle(key: string): Promise<ThrottleRecord | null>;
  putThrottle(record: ThrottleRecord): Promise<void>;
  deleteThrottle(key: string): Promise<void>;

  getFeed(tokenHash: string): Promise<FeedRecord | null>;
  putFeed(feed: FeedRecord): Promise<void>;
  deleteFeed(tokenHash: string): Promise<void>;
}

export class ConflictError extends Error {}
export class AlreadyExistsError extends Error {}

export const userPk = (login: string) => `user:${login}`;
export const sessionPk = (tokenHash: string) => `session:${tokenHash}`;
export const throttlePk = (key: string) => `throttle:${key}`;
export const feedPk = (tokenHash: string) => `feed:${tokenHash}`;
