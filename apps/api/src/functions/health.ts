import type { RouteOptions } from '../http/route';
import { json } from '../http/respond';

// Nie dotyka bazy: zewnętrzny monitoring nie zużywa RU.
// `ipHeader` mówi tylko, z którego nagłówka API bierze adres klienta do limitów prób
// (sprawdzenie po wdrożeniu, docs/ETAP5-wdrozenie.md); sam adres nie jest zwracany.

export const healthRoutes: RouteOptions[] = [
  {
    name: 'health',
    route: 'health',
    methods: ['GET'],
    access: 'public',
    handler: async ({ req }) =>
      json(200, {
        status: 'ok',
        ipHeader: req.headers.has('x-azure-clientip')
          ? 'x-azure-clientip'
          : req.headers.has('x-forwarded-for')
            ? 'x-forwarded-for'
            : 'none',
      }),
  },
];
