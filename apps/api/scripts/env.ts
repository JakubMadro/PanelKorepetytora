import { existsSync, readFileSync } from 'node:fs';

/**
 * Skrypty uruchamiane lokalnie czytają konfigurację ze zmiennych środowiskowych,
 * a gdy ich brak, z apps/api/local.settings.json (sekcja Values).
 */
export function loadEnv(): void {
  const path = new URL('../local.settings.json', import.meta.url);
  if (!existsSync(path)) return;
  const values = (JSON.parse(readFileSync(path, 'utf8')) as { Values?: Record<string, string> })
    .Values;
  for (const [k, v] of Object.entries(values ?? {})) process.env[k] ??= v;
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
