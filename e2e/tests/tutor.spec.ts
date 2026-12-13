import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { BASE_URL } from '../env';
import { localDate, OWNER_STATE, plDate, trackErrors, wipeOwnerData } from './helpers';

test.use({ storageState: OWNER_STATE });

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: OWNER_STATE });
  await wipeOwnerData(ctx.request);
  await ctx.close();
});

/**
 * Główny scenariusz korepetytora: uczeń → zajęcia → oznaczenie → należność → płatność
 * (z przedpłatą) → pulpit, finanse, raport CSV → kalendarz na iPhone'a.
 */
test('od ucznia do rozliczenia i kalendarza na iPhone', async ({ page }) => {
  const errors = trackErrors(page);
  const past = localDate(-7);

  // 1. uczeń z nowym przedmiotem i stawką
  await page.goto('/uczniowie');
  await expect(page.getByText('Nie masz jeszcze uczniów')).toBeVisible();
  await page.getByRole('button', { name: 'Dodaj ucznia' }).first().click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Imię').fill('Ola');
  await panel.getByLabel('Nazwisko').fill('Kowalska');
  await panel.getByLabel('Nowy przedmiot').fill('Chemia');
  await panel.getByRole('button', { name: 'Utwórz' }).click();
  await panel.getByLabel('Stawka (zł/h)').first().fill('200');
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Dodano ucznia Ola Kowalska.')).toBeVisible();

  // 2. zajęcia tydzień temu i za tydzień
  for (const [date, msg] of [
    [past, /Dodano 1 zajęcia/],
    [localDate(7), /Dodano 1 zajęcia/],
  ] as const) {
    await page.goto(`/kalendarz?widok=tydzien&data=${date}`);
    await page.getByRole('button', { name: 'Dodaj zajęcia' }).click();
    await panel.getByLabel('Uczeń').selectOption({ label: 'Ola Kowalska' });
    await panel.getByLabel('Data').fill(date);
    await panel.getByLabel('Godzina').fill('16:00');
    await panel.getByRole('button', { name: 'Zapisz' }).click();
    await expect(page.getByText(msg)).toBeVisible();
  }

  // 3. pulpit przypomina o nieoznaczonych zajęciach; oznaczenie tworzy należność
  await page.goto('/');
  await expect(page.getByText('Jedne zajęcia z przeszłości nie mają statusu')).toBeVisible();
  await expect(page.getByText(plDate(past) + ', 16:00')).toBeVisible();
  await page.getByRole('button', { name: 'Przeprowadzone', exact: true }).click();
  await expect(page.getByText('Oznaczono zajęcia: Ola Kowalska.')).toBeVisible();

  // 4. płatność 300 zł: 200 zł pokrywa należność (FIFO), 100 zł zostaje jako przedpłata
  await page.getByRole('button', { name: 'Zarejestruj płatność' }).first().click();
  await panel.getByLabel('Uczeń').selectOption({ label: 'Ola Kowalska' });
  await panel.getByLabel('Kwota (zł)').fill('300');
  await expect(panel.getByText('Rozliczenie')).toBeVisible();
  await panel.getByRole('button', { name: 'Zapisz płatność' }).click();
  await expect(page.getByText('Zapisano płatność 300,00 zł.')).toBeVisible();

  await page.goto('/finanse?zakladka=salda');
  const balances = page.getByRole('main');
  await expect(balances).toContainText('Ola Kowalska');
  await expect(balances).toContainText('100,00 zł');
  const consistency = await page.request.get('/api/finance/consistency');
  expect((await consistency.json()).ok).toBe(true);

  // 5. raport roczny i eksport CSV
  await page.goto('/raporty');
  await expect(page.getByText(/Według przedmiotów/)).toBeVisible();
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Eksport CSV' }).click(),
  ]);
  const content = readFileSync((await csv.path())!, 'utf8');
  expect(content).toContain('Chemia;200');

  // 6. kalendarz na iPhone'a: adres działa i pokazuje zajęcia z inicjałem nazwiska
  await page.goto('/ustawienia');
  await page.getByRole('button', { name: 'Podłącz kalendarz' }).click();
  const url = await page.locator('#feed-url').inputValue();
  expect(url).toMatch(/^https:\/\/localhost:\d+\/api\/calendar\/[\w-]{43}\.ics$/);
  const ics = await page.request.get(url.replace(/^https:\/\/[^/]+/, BASE_URL));
  expect(ics.headers()['content-type']).toContain('text/calendar');
  const body = await ics.text();
  expect(body).toContain('SUMMARY:Chemia: Ola K.');
  expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(errors).toEqual([]);
});
