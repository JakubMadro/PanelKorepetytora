import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { apiCall, OWNER_STATE, wipeOwnerData } from './helpers';

test.use({ storageState: OWNER_STATE });

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: OWNER_STATE });
  await wipeOwnerData(ctx.request);
  await apiCall(ctx.request, 'POST', 'data/demo');
  await ctx.close();
});

const PAGES = [
  '/',
  '/kalendarz',
  '/uczniowie',
  '/finanse',
  '/finanse?zakladka=platnosci',
  '/finanse?zakladka=salda',
  '/raporty',
  '/ustawienia',
  '/konto',
];

async function audit(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = result.violations.map(
    (v) =>
      `${label} [${v.impact}] ${v.id}: ${v.help} → ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  );
  return summary;
}

for (const scheme of ['light', 'dark'] as const) {
  test(`dostępność (WCAG 2.2 AA, axe): strony i formularze, motyw ${scheme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });
    const problems: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      problems.push(...(await audit(page, path)));
    }
    // panele z formularzami
    const dialogs: [string, string][] = [
      ['/uczniowie', 'Dodaj ucznia'],
      ['/kalendarz', 'Dodaj zajęcia'],
      ['/finanse', 'Zarejestruj płatność'],
    ];
    for (const [path, button] of dialogs) {
      await page.goto(path);
      await page.getByRole('button', { name: button }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      problems.push(...(await audit(page, `${path} → ${button}`)));
    }
    expect(problems).toEqual([]);
  });
}
