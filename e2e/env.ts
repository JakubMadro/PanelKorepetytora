/** Wspólne ustawienia testów end-to-end (osobna baza i porty, żeby nie ruszać danych dev). */
export const API_PORT = Number(process.env.E2E_API_PORT ?? 7072);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);
export const BASE_URL = `http://localhost:${WEB_PORT}`;

export const COSMOS = {
  endpoint: process.env.COSMOS_TEST_ENDPOINT ?? 'http://localhost:8081',
  // publiczny, stały klucz emulatora Cosmos DB (nie jest sekretem)
  key:
    process.env.COSMOS_TEST_KEY ??
    'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==',
  database: process.env.E2E_DATABASE ?? 'e2e',
};

export const TEMP_PASSWORD = 'Tymczasowe-haslo-e2e-1';
export const USERS = {
  admin: { login: 'e2e-admin', name: 'Admin E2E', password: 'Haslo-administratora-e2e' },
  owner: { login: 'e2e-marek', name: 'Marek Testowy', password: 'Haslo-korepetytora-e2e' },
} as const;

export const apiEnv = {
  COSMOS_ENDPOINT: COSMOS.endpoint,
  COSMOS_KEY: COSMOS.key,
  COSMOS_DATABASE: COSMOS.database,
  APP_ORIGIN: BASE_URL,
  API_PORT: String(API_PORT),
};
