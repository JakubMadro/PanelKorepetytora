import { calendarFeedOptionsSchema } from '@panel/contracts';
import { isIpBlocked, registerIpFailure } from '../auth/throttle';
import { HttpError, notFound } from '../http/errors';
import { BASE_HEADERS, json } from '../http/respond';
import { readBody, type RouteContext, type RouteOptions } from '../http/route';
import { getAuthService, getCalendarFeedService } from '../services';

const tenant = (ctx: RouteContext) => ctx.auth!.user.tenantId!;
const FEED_SCOPE = 'feed';

export const calendarFeedRoutes: RouteOptions[] = [
  {
    name: 'calendar-feed-status',
    route: 'calendar-feed',
    methods: ['GET'],
    access: 'owner',
    handler: async (ctx) =>
      json(200, { status: await getCalendarFeedService().status(tenant(ctx)) }),
  },
  {
    name: 'calendar-feed-generate',
    route: 'calendar-feed',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) =>
      json(201, await getCalendarFeedService().generate(tenant(ctx), ctx.auth!.user.login)),
  },
  {
    name: 'calendar-feed-options',
    route: 'calendar-feed/options',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) => {
      const body = await readBody(ctx.req, calendarFeedOptionsSchema);
      return json(200, { status: await getCalendarFeedService().setOptions(tenant(ctx), body) });
    },
  },
  {
    name: 'calendar-feed-disable',
    route: 'calendar-feed/disable',
    methods: ['POST'],
    access: 'owner',
    handler: async (ctx) =>
      json(200, { status: await getCalendarFeedService().disable(tenant(ctx)) }),
  },
  {
    // Jedyny publiczny adres z danymi: chroniony sekretnym tokenem (docs/ETAP1, 7.5).
    name: 'calendar-ics',
    route: 'calendar/{file}',
    methods: ['GET'],
    access: 'public',
    handler: async (ctx) => {
      const store = getAuthService().authStore();
      const now = new Date();
      if (await isIpBlocked(store, ctx.ip, now, FEED_SCOPE)) {
        throw new HttpError('TOO_MANY_ATTEMPTS', 'Zbyt wiele prób. Spróbuj później.');
      }
      const file = ctx.req.params.file ?? '';
      const result = file.endsWith('.ics')
        ? await getCalendarFeedService().render(file.slice(0, -4))
        : null;
      if (!result) {
        await registerIpFailure(store, ctx.ip, now, FEED_SCOPE);
        throw notFound('Kalendarz');
      }
      const headers = {
        ...BASE_HEADERS,
        'Cache-Control': 'private, no-cache',
        ETag: result.etag,
      };
      if (ctx.req.headers.get('if-none-match') === result.etag) return { status: 304, headers };
      return {
        status: 200,
        body: result.body,
        headers: {
          ...headers,
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'inline; filename="korepetycje.ics"',
        },
      };
    },
  },
];
