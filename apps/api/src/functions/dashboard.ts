import { dashboardQuerySchema } from '@panel/contracts';
import { json } from '../http/respond';
import { parseWith, type RouteOptions } from '../http/route';
import { getDashboardService } from '../services';

export const dashboardRoutes: RouteOptions[] = [
  {
    name: 'dashboard',
    route: 'dashboard',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const get = (k: string) => ctx.req.query.get(k) ?? undefined;
      const q = parseWith(dashboardQuerySchema, {
        from: get('from'),
        to: get('to'),
        prevFrom: get('prevFrom'),
        prevTo: get('prevTo'),
      });
      return json(200, await getDashboardService().get(ctx.auth!.user.tenantId!, q));
    },
  },
];
