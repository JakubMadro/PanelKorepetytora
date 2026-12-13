import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { BASE_URL } from '../env';

export const OWNER_STATE = '.auth/owner.json';
export const ADMIN_STATE = '.auth/admin.json';

/** Data lokalna (Warszawa) przesunięta o `days` od dziś, RRRR-MM-DD. */
export function localDate(days = 0): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(d);
}

export const plDate = (iso: string) => iso.split('-').reverse().join('.');

/** Wywołanie API jak z przeglądarki (Origin wymagany przez ochronę CSRF). */
export async function apiCall<T = Record<string, unknown>>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await request.fetch(`${BASE_URL}/api/${path}`, {
    method,
    headers: { origin: BASE_URL },
    ...(data === undefined ? {} : { data }),
  });
  const body = (await res.json().catch(() => null)) as T;
  expect(res.ok(), `${method} ${path}: ${JSON.stringify(body)}`).toBeTruthy();
  return body;
}

export async function login(page: Page, loginName: string, password: string) {
  await page.goto('/logowanie');
  await page.getByLabel('Login').fill(loginName);
  await page.getByLabel('Hasło').fill(password);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/logowanie'));
}

/** Zbiera błędy z konsoli i niezłapane wyjątki; test na końcu sprawdza, że lista jest pusta. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // 4xx z API to zamierzone odpowiedzi walidacji (np. błędne hasło); 5xx i wyjątki JS liczymy
    if (m.type() !== 'error' || /status of 4\d\d/.test(m.text())) return;
    errors.push(`${page.url()}: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Czyste konto korepetytora przed scenariuszem (to samo co „Usuń wszystkie dane”). */
export async function wipeOwnerData(request: APIRequestContext) {
  const { USERS } = await import('../env');
  await apiCall(request, 'POST', 'data/wipe', { password: USERS.owner.password, confirm: 'USUŃ' });
}

/** Karta statystyki (np. „Do zapłaty”) jako lokator. */
export const statCard = (page: Page, label: string) =>
  page
    .locator('section, div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .last();
