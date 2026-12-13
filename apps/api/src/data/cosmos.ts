import { CosmosClient, type Container, type Database } from '@azure/cosmos';
import { getConfig } from '../config';

export const CONTAINERS = {
  auth: { id: 'auth', partitionKey: '/pk', defaultTtl: -1 },
  tenantData: { id: 'tenantData', partitionKey: '/tenantId' },
} as const;

let client: CosmosClient | undefined;

export function getDatabase(): Database {
  const config = getConfig();
  client ??= new CosmosClient({ endpoint: config.cosmosEndpoint, key: config.cosmosKey });
  return client.database(config.cosmosDatabase);
}

export function getContainer(name: keyof typeof CONTAINERS): Container {
  return getDatabase().container(CONTAINERS[name].id);
}
