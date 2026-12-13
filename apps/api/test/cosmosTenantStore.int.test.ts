/** Test integracyjny CosmosTenantStore z emulatorem (gdy ustawiono COSMOS_TEST_ENDPOINT). */
import { CosmosClient } from '@azure/cosmos';
import { studentInputSchema } from '@panel/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CosmosTenantStore } from '../src/data/tenantStore';
import { StudentsService } from '../src/students/service';

const endpoint = process.env.COSMOS_TEST_ENDPOINT;
const key =
  process.env.COSMOS_TEST_KEY ??
  'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';

describe.skipIf(!endpoint)('CosmosTenantStore (emulator)', () => {
  const dbId = `test-tenant-${Date.now()}`;
  let client: CosmosClient;
  let service: StudentsService;

  beforeAll(async () => {
    client = new CosmosClient({ endpoint: endpoint!, key });
    const { database } = await client.databases.createIfNotExists({ id: dbId });
    const { container } = await database.containers.createIfNotExists({
      id: 'tenantData',
      partitionKey: { paths: ['/tenantId'] },
    });
    service = new StudentsService({ store: new CosmosTenantStore(container) });
  });

  afterAll(async () => {
    await client?.database(dbId).delete();
  });

  it('zapisuje ucznia w partycji najemcy, wykrywa konflikt wersji i izoluje najemców', async () => {
    const subject = await service.createSubject('t1', { name: 'Chemia', color: '#2563EB' });
    const input = studentInputSchema.parse({
      firstName: 'Ola',
      subjectRates: [{ subjectId: subject.id, hourlyRateGr: 22000, defaultLessonMinutes: 90 }],
      startDate: '2026-09-01',
    });
    const s = await service.createStudent('t1', input);
    expect(s._etag).toBeTruthy();
    const u = await service.updateStudent('t1', s.id, s._etag!, { ...input, firstName: 'Ala' });
    expect(u.firstName).toBe('Ala');
    await expect(service.updateStudent('t1', s.id, s._etag!, input)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await service.listStudents('t1', 'all')).map((x) => x.id)).toEqual([s.id]);
    expect(await service.listStudents('t2', 'all')).toEqual([]);
    await expect(service.getStudent('t2', s.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
