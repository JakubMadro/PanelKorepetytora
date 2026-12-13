/**
 * Zakłada konto bezpośrednio w bazie. Jedyna droga utworzenia pierwszego administratora:
 * API nie ma publicznej rejestracji.
 *
 *   pnpm --filter @panel/api create-admin -- --login kuba --name "Kuba"
 *   pnpm --filter @panel/api create-user -- --login marek --name "Marek Nowak" --role owner
 *
 * Hasło tymczasowe: zmienna PANEL_TEMP_PASSWORD albo pytanie w terminalu.
 * Przy pierwszym logowaniu trzeba je zmienić.
 */
import { createInterface } from 'node:readline/promises';
import { createUserRequestSchema } from '@panel/contracts';
import { arg, loadEnv } from './env';

loadEnv();
const { AuthService } = await import('../src/auth/service');
const { CosmosAuthStore } = await import('../src/data/cosmosAuthStore');
const { getContainer } = await import('../src/data/cosmos');
const { HttpError } = await import('../src/http/errors');

async function askPassword(): Promise<string> {
  if (process.env.PANEL_TEMP_PASSWORD) return process.env.PANEL_TEMP_PASSWORD;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Hasło tymczasowe (min. 12 znaków): ');
  rl.close();
  return answer;
}

process.env.APP_ORIGIN ??= 'http://localhost';
const parsed = createUserRequestSchema.safeParse({
  login: arg('login'),
  displayName: arg('name') ?? arg('login'),
  role: arg('role') ?? 'owner',
  temporaryPassword: await askPassword(),
});
if (!parsed.success) {
  for (const issue of parsed.error.issues)
    console.error(`${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

const service = new AuthService({ store: new CosmosAuthStore(getContainer('auth')) });
try {
  const user = await service.createUser(parsed.data);
  console.log(
    `Utworzono konto "${user.login}" (${user.role}). Przy pierwszym logowaniu wymagana zmiana hasła.`,
  );
} catch (err) {
  if (err instanceof HttpError) {
    console.error(err.message, err.fields ?? '');
    process.exit(1);
  }
  throw err;
}
