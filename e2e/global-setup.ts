import { execFileSync } from 'node:child_process';
import { CosmosClient } from '@azure/cosmos';
import { apiEnv, COSMOS, TEMP_PASSWORD, USERS } from './env';

/** Czysta baza testowa i konta (przez te same skrypty, którymi zakłada się konta na produkcji). */
export default async function globalSetup() {
  const client = new CosmosClient({ endpoint: COSMOS.endpoint, key: COSMOS.key });
  try {
    await client.database(COSMOS.database).delete();
  } catch (err) {
    if ((err as { code?: number }).code !== 404) throw err;
  }
  const env = { ...process.env, ...apiEnv, PANEL_TEMP_PASSWORD: TEMP_PASSWORD };
  const api = (...args: string[]) =>
    execFileSync('pnpm', ['--filter', '@panel/api', ...args], { env, stdio: 'pipe' });
  api('db:init');
  for (const [role, u] of Object.entries(USERS)) {
    api('create-user', '--', '--login', u.login, '--name', u.name, '--role', role);
  }
}
