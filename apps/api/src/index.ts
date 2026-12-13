import { app } from '@azure/functions';
import { adminRoutes } from './functions/admin';
import { authRoutes } from './functions/auth';
import { healthRoutes } from './functions/health';
import { handleRequest } from './http/route';

export const allRoutes = [...healthRoutes, ...authRoutes, ...adminRoutes];

for (const opts of allRoutes) {
  app.http(opts.name, {
    route: opts.route,
    methods: opts.methods,
    authLevel: 'anonymous',
    handler: (req, log) => handleRequest(opts, req, log),
  });
}
