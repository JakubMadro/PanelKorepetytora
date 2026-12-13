import { defineConfig, devices } from '@playwright/test';
import { API_PORT, apiEnv, BASE_URL, WEB_PORT } from './env';

/**
 * Testy end-to-end: prawdziwa przeglądarka, prawdziwe API (ten sam kod co na produkcji)
 * i emulator Cosmos DB. Uruchomienie: pnpm e2e (emulator musi działać na :8081).
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    trace: 'off',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } },
      dependencies: ['setup'],
      testIgnore: /mobile\.spec\.ts/,
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      dependencies: ['setup'],
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @panel/api exec tsx scripts/dev-server.ts',
      url: `http://localhost:${API_PORT}/api/health`,
      env: apiEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // build produkcyjny z nagłówkami jak na Azure (CSP), żeby testy łapały też ich naruszenia
      command: `pnpm --filter @panel/web exec sh -c "vite build && vite preview --port ${WEB_PORT} --strictPort"`,
      url: BASE_URL,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
