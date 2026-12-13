import { expect, test } from '@playwright/test';
import { apiCall, OWNER_STATE, trackErrors, wipeOwnerData } from './helpers';

test.use({ storageState: OWNER_STATE, colorScheme: 'dark' });

// strony sprawdzamy na pełnych danych (tabele, wykresy, długie nazwiska)
test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: OWNER_STATE });
  await wipeOwnerData(ctx.request);
  await apiCall(ctx.request, 'POST', 'data/demo');
  await ctx.close();
});

const PAGES = ['/', '/kalendarz', '/uczniowie', '/finanse', '/raporty', '/ustawienia', '/konto'];

test('telefon: dolny pasek, „Więcej” i strony bez poziomego przewijania', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  const nav = page.getByRole('navigation').last();
  await expect(nav.getByRole('link')).toHaveCount(4);
  await nav.getByRole('button', { name: 'Więcej' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Ustawienia' }).click();
  await expect(page).toHaveURL(/\/ustawienia/);

  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    // szerokość treści nie może wychodzić poza ekran (wykresy przewijają się w swoim pudełku)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `poziomy scroll na ${path}`).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
});
