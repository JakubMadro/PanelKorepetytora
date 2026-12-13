import { argon2id, argon2Verify } from 'hash-wasm';
import { randomBytes } from 'node:crypto';
import { COMMON_PASSWORDS } from './commonPasswords';

/**
 * Argon2id z parametrami minimalnymi zalecanymi przez OWASP
 * (19 MiB pamięci, 2 iteracje, równoległość 1). Implementacja w WebAssembly,
 * bez modułów natywnych, więc działa w zarządzanych Functions bez kompilacji.
 */
const PARAMS = { parallelism: 1, iterations: 2, memorySize: 19 * 1024, hashLength: 32 } as const;

export async function hashPassword(password: string): Promise<string> {
  return argon2id({ ...PARAMS, password, salt: randomBytes(16), outputType: 'encoded' });
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  try {
    return await argon2Verify({ password, hash: encodedHash });
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Wykonuje tyle samo pracy co prawdziwa weryfikacja, gdy konto nie istnieje,
 * żeby czas odpowiedzi nie zdradzał, które loginy istnieją.
 */
export async function burnVerification(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(password, await dummyHash);
}

/** Zwraca komunikat błędu albo null, gdy hasło spełnia zasady. */
export function checkPasswordPolicy(password: string, login: string): string | null {
  const normalized = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalized)) {
    return 'To hasło jest zbyt popularne. Wybierz inne.';
  }
  if (normalized.includes(login.toLowerCase())) {
    return 'Hasło nie może zawierać loginu.';
  }
  if (/^(.)\1+$/.test(password)) {
    return 'Hasło nie może składać się z jednego powtarzanego znaku.';
  }
  return null;
}
