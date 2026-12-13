import { dashboardQuerySchema, reportQuerySchema } from '@panel/contracts';
import { json } from '../http/respond';
import { parseWith, type RouteOptions } from '../http/route';
import { getDashboardService, getReportsService } from '../services';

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
  {
    name: 'reports',
    route: 'reports',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) => {
      const q = parseWith(reportQuerySchema, { year: ctx.req.query.get('year') ?? undefined });
      return json(200, await getReportsService().get(ctx.auth!.user.tenantId!, q.year));
    },
  },
];
