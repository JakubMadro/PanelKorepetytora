import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
} from '@tanstack/react-router';
import { AccountPage } from '@/features/account/AccountPage';
import { UsersPage } from '@/features/admin/UsersPage';
import { useMe } from '@/features/auth/api';
import { ForcedPasswordChangePage } from '@/features/auth/ForcedPasswordChangePage';
import { LoginPage } from '@/features/auth/LoginPage';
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
  // Pulpit korepetytora pojawi się w module „Pulpit”; do tego czasu strona konta.
  return <Navigate to={me.data?.role === 'admin' ? '/uzytkownicy' : '/konto'} replace />;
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

function AdminOnly() {
  const me = useMe();
  if (me.data?.role !== 'admin') return <Navigate to="/" replace />;
  return <UsersPage />;
}
const usersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/uzytkownicy',
  component: AdminOnly,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  changePasswordRoute,
  shellRoute.addChildren([homeRoute, accountRoute, usersRoute]),
]);

export const router = createRouter({ routeTree, defaultPreload: 'intent' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
