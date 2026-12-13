import type { RouteOptions } from '../http/route';
import { classifyIp, type IpKind } from '../http/clientIp';
import { json } from '../http/respond';

// Nie dotyka bazy: zewnętrzny monitoring nie zużywa RU.
//
// Diagnostyka adresu klienta (docs/ETAP5-wdrozenie.md, krok 6): dla nagłówków, które mogą nieść
// IP, zwracamy tylko rodzaj każdej pozycji: 'test' (pula 198.51.100.0/24, którą smoke wysyła jako
// podróbkę), 'private', 'public' albo 'invalid'. Żaden prawdziwy adres nie jest zwracany.
const IP_HEADERS = ['x-azure-clientip', 'x-azure-socketip', 'x-forwarded-for', 'x-client-ip'];

export const healthRoutes: RouteOptions[] = [
  {
    name: 'health',
    route: 'health',
    methods: ['GET'],
    access: 'public',
    handler: async ({ req }) => {
      const ip: Record<string, IpKind[]> = {};
      for (const name of IP_HEADERS) {
        const value = req.headers.get(name);
        if (value) ip[name] = value.split(',').map((part) => classifyIp(part));
      }
      return json(200, { status: 'ok', ip });
    },
  },
];
