import type { PublicUser } from '@panel/contracts';
import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Navigate,
  Outlet,
} from '@tanstack/react-router';
import { AccountPage } from '@/features/account/AccountPage';
import { UsersPage } from '@/features/admin/UsersPage';
import { useMe } from '@/features/auth/api';
import { ForcedPasswordChangePage } from '@/features/auth/ForcedPasswordChangePage';
import { LoginPage } from '@/features/auth/LoginPage';
import { CALENDAR_VIEWS } from '@/features/calendar/views';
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

function HomeRedirect() {
  const me = useMe();
  // Pulpit korepetytora pojawi się w module „Pulpit”; do tego czasu kalendarz.
  return me.data?.role === 'admin' ? (
    <Navigate to="/uzytkownicy" replace />
  ) : (
    <Navigate to="/kalendarz" replace />
  );
}

const homeRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: HomeRedirect,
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
const calendarRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/kalendarz',
  validateSearch: calendarSearchSchema,
  // Kalendarz (FullCalendar) ładowany dopiero przy wejściu, żeby logowanie było szybkie.
  component: only(
    'owner',
    lazyRouteComponent(() => import('@/features/calendar/CalendarPage'), 'CalendarPage'),
  ),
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
    settingsRoute,
  ]),
]);

export const router = createRouter({ routeTree, defaultPreload: 'intent' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
