export interface AppConfig {
  cosmosEndpoint: string;
  cosmosKey: string;
  cosmosDatabase: string;
  /** Dozwolony nagłówek Origin dla żądań zmieniających dane (np. https://panel.example.pl). */
  appOrigins: string[];
  /** Atrybut SameSite ciasteczka sesji; "omit" to wariant zapasowy opisany w docs/ETAP1 (9.1). */
  cookieSameSite: 'Strict' | 'Lax' | 'omit';
}

let cached: AppConfig | undefined;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Brak wymaganej zmiennej środowiskowej ${name}`);
  return value;
}

export function getConfig(): AppConfig {
  if (cached) return cached;
  const sameSite = process.env.COOKIE_SAMESITE ?? 'Strict';
  if (sameSite !== 'Strict' && sameSite !== 'Lax' && sameSite !== 'omit') {
    throw new Error('COOKIE_SAMESITE musi mieć wartość Strict, Lax lub omit');
  }
  cached = {
    cosmosEndpoint: required('COSMOS_ENDPOINT'),
    cosmosKey: required('COSMOS_KEY'),
    cosmosDatabase: process.env.COSMOS_DATABASE ?? 'panel',
    appOrigins: required('APP_ORIGIN')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    cookieSameSite: sameSite,
  };
  return cached;
}

/** Tylko dla testów. */
export function setConfigForTests(config: AppConfig): void {
  cached = config;
}
