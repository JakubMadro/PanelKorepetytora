import { wipeDataRequestSchema } from '@panel/contracts';
import { json } from '../http/respond';
import { readBody, type RouteContext, type RouteOptions } from '../http/route';
import { getAuthService, getTenantDataService } from '../services';

const tenant = (ctx: RouteContext) => ctx.auth!.user.tenantId!;

/** Ustawienia → Dane: eksport, dane demonstracyjne, usunięcie wszystkich danych. */
export const dataRoutes: RouteOptions[] = [
  {
    name: 'data-export',
    route: 'data/export',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => json(200, await getTenantDataService().exportAll(tenant(ctx))),
  },
  {
    name: 'demo-status',
    route: 'data/demo',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) =>
      json(200, { status: await getTenantDataService().demoStatus(tenant(ctx)) }),
  },
  {
    name: 'demo-load',
    route: 'data/demo',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) =>
      json(201, { status: await getTenantDataService().loadDemo(tenant(ctx)) }),
  },
  {
    name: 'demo-remove',
    route: 'data/demo/remove',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) =>
      json(200, { status: await getTenantDataService().removeDemo(tenant(ctx)) }),
  },
  {
    name: 'data-wipe',
    route: 'data/wipe',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, wipeDataRequestSchema);
      await getAuthService().confirmPassword(ctx.auth!, body.password);
      await getTenantDataService().wipe(tenant(ctx));
      return json(200, { ok: true });
    },
  },
];
