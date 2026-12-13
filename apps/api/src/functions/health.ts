import type { RouteOptions } from '../http/route';
import { json } from '../http/respond';

// Nie dotyka bazy: zewnętrzny monitoring nie zużywa RU.

export const healthRoutes: RouteOptions[] = [
  {
    name: 'health',
    route: 'health',
    methods: ['GET'],
    access: 'public',
    handler: async () => json(200, { status: 'ok' }),
  },
];
