import type { RouteOptions } from '../http/route';
import { json } from '../http/respond';

// Nie dotyka bazy: zewnętrzny monitoring nie zużywa RU.
//
// Diagnostyka adresu klienta (docs/ETAP5-wdrozenie.md, krok 6): dla nagłówków, które mogą nieść
// IP, zwracamy tylko liczbę pozycji i to, które z nich należą do dokumentacyjnej puli
// 198.51.100.0/24 (TEST-NET-2). Skrypt smoke wysyła takie adresy jako podróbki i sprawdza, czy
// platforma je nadpisuje, dopisuje prawdziwy adres na końcu, czy przepuszcza bez zmian.
// Żaden prawdziwy adres nie jest zwracany.
const IP_HEADERS = ['x-azure-clientip', 'x-azure-socketip', 'x-forwarded-for', 'x-client-ip'];
const TEST_NET = /^198\.51\.100\.\d{1,3}(:\d+)?$/;

export const healthRoutes: RouteOptions[] = [
  {
    name: 'health',
    route: 'health',
    methods: ['GET'],
    access: 'public',
    handler: async ({ req }) => {
      const ip: Record<string, boolean[]> = {};
      for (const name of IP_HEADERS) {
        const value = req.headers.get(name);
        if (value) ip[name] = value.split(',').map((part) => TEST_NET.test(part.trim()));
      }
      return json(200, { status: 'ok', ip });
    },
  },
];
