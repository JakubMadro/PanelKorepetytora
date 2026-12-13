import { mkdirSync } from 'node:fs';
import { request, test as setup } from '@playwright/test';
import { BASE_URL, TEMP_PASSWORD, USERS } from '../env';
import { ADMIN_STATE, apiCall, OWNER_STATE } from './helpers';

/** Pierwsze logowanie kont z global-setup: zmiana hasła tymczasowego i zapis sesji. */
for (const [key, file] of [
  ['owner', OWNER_STATE],
  ['admin', ADMIN_STATE],
] as const) {
  setup(`sesja: ${key}`, async () => {
    const u = USERS[key];
    const ctx = await request.newContext({ baseURL: BASE_URL });
    await apiCall(ctx, 'POST', 'auth/login', { login: u.login, password: TEMP_PASSWORD });
    await apiCall(ctx, 'POST', 'auth/change-password', {
      currentPassword: TEMP_PASSWORD,
      newPassword: u.password,
    });
    mkdirSync('.auth', { recursive: true });
    await ctx.storageState({ path: file });
    await ctx.dispose();
  });
}
