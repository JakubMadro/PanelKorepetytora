import type { PublicUser } from '@panel/contracts';
import { freshImport } from '@/lib/freshImport';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
} from '@tanstack/react-router';
import { lazy } from 'react';
import { AccountPage } from '@/features/account/AccountPage';
import { UsersPage } from '@/features/admin/UsersPage';
import { useMe } from '@/features/auth/api';
import { ForcedPasswordChangePage } from '@/features/auth/ForcedPasswordChangePage';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { PERIODS } from '@/features/dashboard/period';
import { CALENDAR_VIEWS } from '@/features/calendar/views';
import { FINANCE_TABS, FinancePage } from '@/features/finance/FinancePage';
import { REPORT_MEASURES, ReportsPage } from '@/features/reports/ReportsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { StudentPage } from '@/features/students/StudentPage';
import { StudentsPage } from '@/features/students/StudentsPage';
import { z } from 'zod';
import { AppShell } from './AppShell';

const rootRoute = createRootRoute({ component: Outlet });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/logowanie',
  component: LoginPage,
});
const changePasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/zmiana-hasla',
  component: ForcedPasswordChangePage,
});

const shellRoute = createRoute({ getParentRoute: () => rootRoute, id: 'app', component: AppShell });

/** Strona startowa: administrator trafia do kont, korepetytor na pulpit. */
function Home() {
  const me = useMe();
  return me.data?.role === 'admin' ? <Navigate to="/uzytkownicy" replace /> : <DashboardPage />;
}

const homeSearchSchema = z.object({
  okres: z.enum(PERIODS).optional().catch(undefined),
  od: z.iso.date().optional().catch(undefined),
  do: z.iso.date().optional().catch(undefined),
});
const homeRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  validateSearch: homeSearchSchema,
  component: Home,
});
const accountRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/konto',
  component: AccountPage,
});

/** Ekran tylko dla danej roli; inni wracają na stronę startową (API i tak odmówi dostępu). */
function only(role: PublicUser['role'], Page: React.ElementType) {
  return function RoleGuard() {
    const me = useMe();
    if (me.data?.role !== role) return <Navigate to="/" replace />;
    return <Page />;
  };
}

const usersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/uzytkownicy',
  component: only('admin', UsersPage),
});

const studentViews = ['active', 'inactive', 'archived', 'all'] as const;
const studentsSearchSchema = z.object({
  widok: z.enum(studentViews).catch('active'),
  przedmiot: z.string().uuid().optional().catch(undefined),
});
const studentsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/uczniowie',
  validateSearch: studentsSearchSchema,
  component: only('owner', StudentsPage),
});
const studentRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/uczniowie/$id',
  component: only('owner', StudentPage),
});
const calendarSearchSchema = z.object({
  widok: z.enum(CALENDAR_VIEWS).optional().catch(undefined),
  data: z.iso.date().optional().catch(undefined),
});
// Kalendarz (FullCalendar) ładowany dopiero przy wejściu, żeby logowanie było szybkie.
// React.lazy zamiast lazyRouteComponent: ten drugi w React 19 wywołuje ostrzeżenie o use().
const loadCalendar = () => freshImport(() => import('@/features/calendar/CalendarPage'));
const CalendarPage = lazy(() => loadCalendar().then((m) => ({ default: m.CalendarPage })));
const calendarRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/kalendarz',
  validateSearch: calendarSearchSchema,
  // wczytanie pakietu już przy najechaniu na link (defaultPreload: 'intent'), bez czekania
  loader: () => {
    void loadCalendar();
  },
  component: only('owner', CalendarPage),
});
const financeSearchSchema = z.object({
  zakladka: z.enum(FINANCE_TABS).catch('naleznosci'),
  pokaz: z.enum(['otwarte', 'miesiac']).catch('otwarte'),
  miesiac: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
  uczen: z.string().uuid().optional().catch(undefined),
});
const financeRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/finanse',
  validateSearch: financeSearchSchema,
  component: only('owner', FinancePage),
});
const reportsSearchSchema = z.object({
  rok: z.coerce.number().int().min(2000).max(2100).optional().catch(undefined),
  miara: z.enum(REPORT_MEASURES).catch('naliczony'),
  miesiac: z.coerce.number().int().min(1).max(12).optional().catch(undefined),
});
const reportsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/raporty',
  validateSearch: reportsSearchSchema,
  component: only('owner', ReportsPage),
});
const settingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/ustawienia',
  component: only('owner', SettingsPage),
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  changePasswordRoute,
  shellRoute.addChildren([
    homeRoute,
    accountRoute,
    usersRoute,
    studentsRoute,
    studentRoute,
    calendarRoute,
    financeRoute,
    reportsRoute,
    settingsRoute,
  ]),
]);

export const router = createRouter({ routeTree, defaultPreload: 'intent' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
