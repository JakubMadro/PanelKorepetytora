import { expect, test } from '@playwright/test';
import { USERS } from '../env';
import { ADMIN_STATE, login, OWNER_STATE, trackErrors } from './helpers';

test.describe('konta i logowanie', () => {
  test('administrator zakłada konto, korepetytor przy pierwszym logowaniu zmienia hasło', async ({
    browser,
  }) => {
    const admin = await browser.newContext({ storageState: ADMIN_STATE });
    const page = await admin.newPage();
    const errors = trackErrors(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/uzytkownicy/);
    await page.getByRole('button', { name: 'Dodaj konto' }).click();
    const panel = page.getByRole('dialog');
    await panel.getByLabel('Login').fill('e2e-ewa');
    await panel.getByLabel('Nazwa wyświetlana').fill('Ewa Testowa');
    const temp = await panel.getByLabel('Hasło tymczasowe').inputValue();
    expect(temp.length).toBeGreaterThanOrEqual(12);
    await panel.getByRole('button', { name: 'Utwórz konto' }).click();
    await expect(page.getByText('Konto e2e-ewa zostało utworzone.')).toBeVisible();
    await expect(page.getByRole('row', { name: /e2e-ewa/ })).toContainText('czeka na zmianę hasła');
    expect(errors).toEqual([]);
    await admin.close();

    const ewa = await browser.newContext();
    const p = await ewa.newPage();
    await login(p, 'e2e-ewa', temp);
    await expect(p).toHaveURL(/\/zmiana-hasla/);
    // bez zmiany hasła nie da się wejść dalej
    await p.goto('/uczniowie');
    await expect(p).toHaveURL(/\/zmiana-hasla/);
    await p.getByLabel('Obecne hasło').fill(temp);
    await p.getByLabel('Nowe hasło', { exact: true }).fill('Nowe-haslo-Ewy-2026');
    await p.getByLabel('Powtórz nowe hasło').fill('Nowe-haslo-Ewy-2026');
    await p.getByRole('button', { name: 'Zapisz hasło' }).click();
    await expect(p.getByText(/Dzień dobry/)).toBeVisible();
    await ewa.close();
  });

  test('błędne hasło, wylogowanie i brak dostępu bez sesji', async ({ page }) => {
    await page.goto('/finanse');
    await expect(page).toHaveURL(/\/logowanie/);
    await page.getByLabel('Login').fill(USERS.owner.login);
    await page.getByLabel('Hasło').fill('to-nie-jest-haslo');
    await page.getByRole('button', { name: 'Zaloguj' }).click();
    await expect(page.getByText('Nieprawidłowy login lub hasło.')).toBeVisible();

    await login(page, USERS.owner.login, USERS.owner.password);
    await expect(page.getByText(/Dzień dobry/)).toBeVisible();
    await page.getByRole('button', { name: 'Wyloguj' }).click();
    await expect(page).toHaveURL(/\/logowanie/);
    await page.goto('/uczniowie');
    await expect(page).toHaveURL(/\/logowanie/);
  });

  test('korepetytor nie wejdzie do panelu administratora, administrator nie widzi danych', async ({
    browser,
  }) => {
    const owner = await browser.newContext({ storageState: OWNER_STATE });
    const op = await owner.newPage();
    await op.goto('/uzytkownicy');
    await expect(op).not.toHaveURL(/\/uzytkownicy/);
    const res = await op.request.get('/api/admin/users');
    expect(res.status()).toBe(403);
    await owner.close();

    const admin = await browser.newContext({ storageState: ADMIN_STATE });
    const res2 = await admin.request.get('/api/students');
    expect(res2.status()).toBe(403);
    await admin.close();
  });
});
