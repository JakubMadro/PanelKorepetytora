/**
 * Tworzy bazę i kontenery (idempotentnie).
 *   pnpm --filter @panel/api db:init                    (emulator / dev)
 *   pnpm --filter @panel/api db:init -- --throughput 1000  (produkcja, Free Tier)
 *
 * Produkcja: przepustowość jest ustawiana NA BAZIE (współdzielona), na sztywno
 * (bez autoscale), w granicy darmowego limitu 1000 RU/s. Kontenery nie dostają
 * własnej przepustowości, więc nie ma ryzyka dodatkowych opłat.
 */
import { CosmosClient } from '@azure/cosmos';
import { arg, loadEnv } from './env';
import { CONTAINERS } from '../src/data/cosmos';

loadEnv();
const throughputArg = arg('throughput');
const throughput = throughputArg ? Number(throughputArg) : undefined;
if (throughput !== undefined && (!Number.isInteger(throughput) || throughput > 1000)) {
  console.error('Przepustowość musi być liczbą całkowitą ≤ 1000 RU/s (darmowy limit).');
  process.exit(1);
}

const client = new CosmosClient({
  endpoint: process.env.COSMOS_ENDPOINT!,
  key: process.env.COSMOS_KEY!,
});
const dbId = process.env.COSMOS_DATABASE ?? 'panel';
const { database } = await client.databases.createIfNotExists({
  id: dbId,
  ...(throughput ? { throughput } : {}),
});
console.log(`Baza: ${dbId}${throughput ? ` (${throughput} RU/s współdzielone)` : ''}`);

for (const def of Object.values(CONTAINERS)) {
  await database.containers.createIfNotExists({
    id: def.id,
    partitionKey: { paths: [def.partitionKey] },
    ...('defaultTtl' in def ? { defaultTtl: def.defaultTtl } : {}),
  });
  console.log(`Kontener: ${def.id} (${def.partitionKey})`);
}
