import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { USERS } from '../env';
import { OWNER_STATE, trackErrors, wipeOwnerData } from './helpers';

test.use({ storageState: OWNER_STATE });

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: OWNER_STATE });
  await wipeOwnerData(ctx.request);
  await ctx.close();
});

test('dane demo, pełna kopia i usunięcie wszystkich danych', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);

  // pusta lista uczniów podpowiada dane demo
  await page.goto('/uczniowie');
  await page.getByRole('link', { name: 'Wczytaj dane demo w Ustawieniach' }).click();
  await expect(page).toHaveURL(/\/ustawienia/);
  await page.getByRole('button', { name: 'Wczytaj dane demo' }).click();
  await expect(page.getByText(/Dane demo są wczytane/)).toBeVisible({ timeout: 60_000 });

  await page.goto('/');
  await expect(page.getByText('Kto zalega')).toBeVisible();
  await expect(page.getByText('Kacper Wiśniewski').first()).toBeVisible();
  expect((await (await page.request.get('/api/finance/consistency')).json()).ok).toBe(true);

  // pełna kopia JSON
  await page.goto('/ustawienia');
  const [json] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Pobierz pełną kopię (JSON)' }).click(),
  ]);
  expect(json.suggestedFilename()).toMatch(/^panel-korepetytora-kopia-\d{4}-\d{2}-\d{2}\.json$/);
  const backup = JSON.parse(readFileSync((await json.path())!, 'utf8'));
  expect(backup.students).toHaveLength(5);
  expect(backup.lessons.length).toBeGreaterThan(20);

  // CSV płatności
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Płatności', exact: true }).click(),
  ]);
  const text = readFileSync((await csv.path())!, 'utf8');
  expect(text.startsWith('﻿Data wpłaty;Uczeń;Kwota (zł)')).toBe(true);

  // usunięcie danych demo
  await page.getByRole('button', { name: 'Usuń dane demo' }).click();
  await page.getByRole('button', { name: 'Usuń dane demo' }).click();
  await expect(page.getByText('Dane demo zostały usunięte.')).toBeVisible();
  await page.goto('/uczniowie');
  await expect(page.getByText('Nie masz jeszcze uczniów')).toBeVisible();

  // usunięcie wszystkich danych: potrzebne słowo i hasło
  await page.goto('/ustawienia');
  await page.getByRole('button', { name: 'Usuń wszystkie dane…' }).click();
  await page.getByLabel(/Wpisz USUŃ/).fill('usun');
  await page.getByLabel('Twoje hasło').fill(USERS.owner.password);
  await page.getByRole('button', { name: 'Usuń wszystko na zawsze' }).click();
  await expect(page.getByText('Wpisz USUŃ, żeby potwierdzić.')).toBeVisible();
  await page.getByLabel(/Wpisz USUŃ/).fill('USUŃ');
  await page.getByLabel('Twoje hasło').fill('zle-haslo');
  await page.getByRole('button', { name: 'Usuń wszystko na zawsze' }).click();
  await expect(page.getByText('Hasło jest nieprawidłowe.')).toBeVisible();
  await page.getByLabel('Twoje hasło').fill(USERS.owner.password);
  await page.getByRole('button', { name: 'Usuń wszystko na zawsze' }).click();
  await expect(page.getByText('Wszystkie dane zostały usunięte.')).toBeVisible();
  expect(errors).toEqual([]);
});
