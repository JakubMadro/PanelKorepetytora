import { throttlePk, type AuthStore } from '../data/authTypes';

/** Po tylu nieudanych próbach konto jest blokowane czasowo. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
/** Limit nieudanych prób z jednego adresu IP w oknie czasowym. */
export const MAX_FAILED_PER_IP = 20;
export const IP_WINDOW_MINUTES = 15;
/** Limit błędnych haseł przy potwierdzaniu w zalogowanej sesji (zmiana hasła, usunięcie danych). */
export const MAX_FAILED_CONFIRMS = 5;

/** `scope` rozdziela liczniki (np. logowanie i kalendarz), żeby jeden nie blokował drugiego. */
export async function isIpBlocked(
  store: AuthStore,
  ip: string,
  now: Date,
  scope = 'ip',
  max = MAX_FAILED_PER_IP,
): Promise<boolean> {
  return (await failuresInWindow(store, `${scope}:${ip}`, now)) >= max;
}

/** Liczba nieudanych prób w bieżącym oknie dla klucza (`zakres:wartość`). */
export async function failuresInWindow(store: AuthStore, key: string, now: Date) {
  const record = await store.getThrottle(key);
  if (!record) return 0;
  const windowEnd = new Date(record.windowStartedAt).getTime() + IP_WINDOW_MINUTES * 60_000;
  return windowEnd > now.getTime() ? record.count : 0;
}

export async function registerIpFailure(
  store: AuthStore,
  ip: string,
  now: Date,
  scope = 'ip',
): Promise<void> {
  const key = `${scope}:${ip}`;
  const existing = await store.getThrottle(key);
  const windowEnd = existing
    ? new Date(existing.windowStartedAt).getTime() + IP_WINDOW_MINUTES * 60_000
    : 0;
  const fresh = !existing || windowEnd <= now.getTime();
  await store.putThrottle({
    id: throttlePk(key),
    pk: throttlePk(key),
    type: 'throttle',
    count: fresh ? 1 : existing.count + 1,
    windowStartedAt: fresh ? now.toISOString() : existing.windowStartedAt,
    ttl: IP_WINDOW_MINUTES * 60,
  });
}

/** Opóźnienie odpowiedzi rośnie z liczbą nieudanych prób (spowalnia zgadywanie). */
export function failureDelayMs(failedLogins: number): number {
  return Math.min(250 * 2 ** Math.max(0, failedLogins - 1), 4000);
}
