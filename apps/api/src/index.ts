import { app } from '@azure/functions';
import { handleRequest } from './http/route';
import { allRoutes } from './routes';

for (const opts of allRoutes) {
  app.http(opts.name, {
    route: opts.route,
    methods: opts.methods,
    authLevel: 'anonymous',
    handler: (req, log) => handleRequest(opts, req, log),
  });
}
