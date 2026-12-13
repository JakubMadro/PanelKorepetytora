/**
 * Pomiar obciążenia bazy (Etap 4): ile operacji Cosmos DB i jakiej wielkości robi każda
 * typowa akcja w aplikacji, na danych demonstracyjnych. Tylko na emulatorze: emulator nie
 * liczy RU, więc RU szacujemy z liczby i rozmiaru operacji (pesymistycznie, opis w
 * docs/ETAP4-testy.md).
 *
 *   pnpm --filter @panel/api measure:db        (MEASURE_YEARS=0: bez historii)
 */
import { CosmosClient, type CosmosClientOptions, type PluginConfig } from '@azure/cosmos';
import { CONTAINERS } from '../src/data/cosmos';
import { loadEnv } from './env';

loadEnv();
const endpoint = process.env.COSMOS_ENDPOINT ?? 'http://localhost:8081';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(endpoint)) {
  console.error('Pomiar uruchamiamy tylko na lokalnym emulatorze, nigdy na produkcji.');
  process.exit(1);
}

// --- licznik operacji na dokumentach ---
interface Tally {
  reads: number;
  queries: number;
  writes: number;
  readKb: number;
  writeKb: number;
}
let tally: Tally;
const reset = () => (tally = { reads: 0, queries: 0, writes: 0, readKb: 0, writeKb: 0 });
reset();
const kb = (x: unknown) =>
  x === undefined ? 0 : Buffer.byteLength(typeof x === 'string' ? x : JSON.stringify(x)) / 1024;

const counter: PluginConfig = {
  on: 'request',
  plugin: async (context, diag, next) => {
    const res = await next(context);
    if (context.resourceType !== 'docs') return res;
    const op = context.operationType;
    const body = res.result as { Documents?: unknown[] } | unknown;
    if (op === 'read') {
      tally.reads++;
      tally.readKb += Math.max(1, kb(body));
    } else if (op === 'query') {
      tally.queries++;
      tally.readKb += kb((body as { Documents?: unknown[] })?.Documents ?? []);
    } else if (op === 'batch') {
      const raw = context.body as unknown;
      const ops = (typeof raw === 'string' ? JSON.parse(raw) : (raw ?? [])) as {
        operationType: string;
        resourceBody?: unknown;
      }[];
      for (const o of ops) {
        if (o.operationType === 'Read') continue;
        tally.writes++;
        tally.writeKb += Math.max(1, kb(o.resourceBody));
      }
    } else {
      tally.writes++;
      tally.writeKb += Math.max(1, kb(context.body));
    }
    return res;
  },
};

/** Pesymistyczne stawki: odczyt 1 RU/KB, zapytanie 3 RU + 1 RU/KB, zapis 10 RU/KB. */
const estimateRu = (t: Tally) => Math.ceil(t.reads + t.queries * 3 + t.readKb + t.writeKb * 10);

// --- środowisko: osobna baza, te same trasy co API ---
const dbId = 'measure';
// `plugins` działa w SDK, ale nie ma go w publicznych typach
const client = new CosmosClient({
  endpoint,
  key: process.env.COSMOS_KEY!,
  plugins: [counter],
} as CosmosClientOptions);
await client
  .database(dbId)
  .delete()
  .catch(() => undefined);
const { database } = await client.databases.createIfNotExists({ id: dbId });
for (const def of Object.values(CONTAINERS)) {
  await database.containers.createIfNotExists({
    id: def.id,
    partitionKey: { paths: [def.partitionKey] },
    ...('defaultTtl' in def ? { defaultTtl: def.defaultTtl } : {}),
  });
}

const { setConfigForTests } = await import('../src/config');
const ORIGIN = 'https://panel.example.pl';
setConfigForTests({
  cosmosEndpoint: endpoint,
  cosmosKey: process.env.COSMOS_KEY!,
  cosmosDatabase: dbId,
  appOrigins: [ORIGIN],
  cookieSameSite: 'Strict',
});
const { AuthService } = await import('../src/auth/service');
const { CosmosAuthStore } = await import('../src/data/cosmosAuthStore');
const { CosmosTenantStore } = await import('../src/data/tenantStore');
const services = await import('../src/services');
const { call, cookieOf } = await import('../test/http');

const authStore = new CosmosAuthStore(database.container('auth'));
const auth = new AuthService({ store: authStore });
services.setAuthServiceForTests(auth);
services.setTenantStoreForTests(new CosmosTenantStore(database.container('tenantData')));

const TEMP = 'Haslo-tymczasowe-pomiar-1';
const PASS = 'Haslo-docelowe-pomiar-2';
await auth.createUser({
  login: 'licznik',
  displayName: 'Pomiar',
  role: 'owner',
  temporaryPassword: TEMP,
});
const first = cookieOf(await call('auth-login', { body: { login: 'licznik', password: TEMP } }));
const cookie = cookieOf(
  await call('auth-change-password', {
    cookie: first,
    body: { currentPassword: TEMP, newPassword: PASS },
  }),
);

// --- scenariusze ---
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
const month = today.slice(0, 7);
const rows: { action: string; t: Tally; ms: number }[] = [];
async function measure(action: string, fn: () => Promise<{ status?: number }>) {
  reset();
  const start = performance.now();
  const res = await fn();
  const ms = Math.round(performance.now() - start);
  if ((res.status ?? 200) >= 400) throw new Error(`${action}: HTTP ${res.status}`);
  rows.push({ action, t: { ...tally }, ms });
}

await measure('Wczytanie danych demo (jednorazowo)', () => call('demo-load', { cookie }));
const students = (await call('students-list', { cookie })).jsonBody as {
  students: { id: string }[];
};
const lessons = (await call('lessons-list', { cookie, query: { from: `${month}-01`, to: today } }))
  .jsonBody as { lessons: { id: string; version: string; status: string; date: string }[] };
const feed = (await call('calendar-feed-generate', { cookie })).jsonBody as { token: string };

// Rozliczona historia z poprzednich lat (MEASURE_YEARS, domyślnie 3): ~20 zajęć tygodniowo,
// każda należność opłacona, jedna płatność na 4 należności. Wstawiana bezpośrednio do bazy,
// żeby sprawdzić, które akcje zwalniają wraz z rosnącą historią.
const years = Number(process.env.MEASURE_YEARS ?? 3);
{
  const tid = (await authStore.getUser('licznik'))!.tenantId!;
  const docs: Record<string, unknown>[] = [];
  const at = new Date(`${today}T12:00:00Z`);
  const ids = students.students.map((x) => x.id);
  for (let i = 0, d = 7 * 10; i < years * 52 * 20; i++) {
    if (i % 20 === 0) d += 7; // starsze niż dane demo
    const date = new Date(at.getTime() - (d - (i % 5)) * 86_400_000).toISOString();
    const studentId = ids[i % ids.length]!;
    const charge = {
      id: `hist-c-${i}`,
      tenantId: tid,
      type: 'charge',
      studentId,
      lessonId: null,
      subjectId: null,
      source: 'manual',
      description: 'Historia (pomiar)',
      amountGr: 15000,
      paidGr: 15000,
      accrualDate: date.slice(0, 10),
      voidedAt: null,
      voidReason: null,
      createdAt: date,
      updatedAt: date,
    };
    docs.push(charge);
    if (i % 4 === 3) {
      docs.push({
        id: `hist-p-${i}`,
        tenantId: tid,
        type: 'payment',
        studentId,
        amountGr: 60000,
        receivedOn: date.slice(0, 10),
        method: 'transfer',
        note: null,
        allocations: [0, 1, 2, 3].map((k) => ({ chargeId: `hist-c-${i - k}`, amountGr: 15000 })),
        refundedGr: 0,
        voidedAt: null,
        voidReason: null,
        createdAt: date,
        updatedAt: date,
      });
    }
  }
  const c = database.container('tenantData');
  for (let i = 0; i < docs.length; i += 100) {
    await c.items.batch(
      docs.slice(i, i + 100).map((resourceBody) => ({
        operationType: 'Create' as const,
        resourceBody: resourceBody as never,
      })),
      tid,
    );
  }
}

await measure('Sprawdzenie sesji (każde żądanie)', () => call('auth-me', { cookie }));
await measure('Pulpit (miesiąc)', () =>
  call('dashboard', {
    cookie,
    query: {
      from: `${month}-01`,
      to: `${month}-31`,
      prevFrom: `${month}-01`,
      prevTo: `${month}-31`,
    },
  }),
);
await measure('Kalendarz: tydzień', () =>
  call('lessons-list', { cookie, query: { from: today, to: today } }),
);
await measure('Kalendarz: miesiąc', () =>
  call('lessons-list', { cookie, query: { from: `${month}-01`, to: `${month}-31` } }),
);
await measure('Lista uczniów', () => call('students-list', { cookie }));
await measure('Profil ucznia', () =>
  call('students-get', { cookie, params: { id: students.students[0]!.id } }),
);
await measure('Finanse: podsumowanie miesiąca', () =>
  call('finance-summary', { cookie, query: { from: `${month}-01`, to: `${month}-31` } }),
);
await measure('Należności ucznia (cała historia ucznia)', () =>
  call('charges-list', { cookie, query: { studentId: students.students[0]!.id } }),
);
const planned = lessons.lessons.find((l) => l.status === 'planned' && l.date < today);
if (planned) {
  await measure('Oznaczenie zajęć jako przeprowadzone', () =>
    call('lessons-status', {
      cookie,
      params: { id: planned.id },
      body: { version: planned.version, status: 'completed' },
    }),
  );
}
await measure('Płatność (FIFO)', () =>
  call('payments-create', {
    cookie,
    body: {
      studentId: students.students[0]!.id,
      amountGr: 20000,
      receivedOn: today,
      method: 'blik',
    },
  }),
);
await measure('Raport roczny', () =>
  call('reports', { cookie, query: { year: today.slice(0, 4) } }),
);
const ics = () => call('calendar-ics', { params: { file: `${feed.token}.ics` }, origin: null });
// pierwsze pobranie dogenerowuje serie na dłuższy horyzont, kolejne już tylko czytają
await measure('Kalendarz iPhone (.ics, pierwsze pobranie)', ics);
await measure('Kalendarz iPhone (.ics, kolejne odświeżenie)', ics);
await measure('Pełna kopia JSON', () => call('data-export', { cookie }));

const all = await database.container('tenantData').items.query('SELECT * FROM c').fetchAll();
const byType = new Map<string, { n: number; kb: number }>();
for (const d of all.resources as { type: string }[]) {
  const e = byType.get(d.type) ?? { n: 0, kb: 0 };
  e.n++;
  e.kb += kb(d);
  byType.set(d.type, e);
}
console.log(`Dokumenty po wczytaniu demo: ${all.resources.length}`);
for (const [type, e] of byType)
  console.log(`- ${type}: ${e.n} szt., śr. ${((e.kb / e.n) * 1024).toFixed(0)} B`);
console.log('');
console.log(
  '| Akcja | Odczyty | Zapytania | Zapisy | Dane odczytane | RU (szac.) | Czas (emulator) |',
);
console.log('|---|---:|---:|---:|---:|---:|---:|');
for (const r of rows) {
  console.log(
    `| ${r.action} | ${r.t.reads} | ${r.t.queries} | ${r.t.writes} | ${r.t.readKb.toFixed(1)} KB | ${estimateRu(r.t)} | ${r.ms} ms |`,
  );
}
await client.database(dbId).delete();
