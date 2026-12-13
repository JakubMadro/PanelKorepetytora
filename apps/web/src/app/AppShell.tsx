import type { PublicUser } from '@panel/contracts';
import { Link, Navigate, Outlet, useNavigate } from '@tanstack/react-router';
import {
  CalendarDays,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Moon,
  Settings,
  Sun,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLogout, useMe } from '@/features/auth/api';
import { useTheme } from '@/lib/theme';
import { FullPageLoader } from './FullPageLoader';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** Pozycje menu pojawiają się w miarę dodawania modułów (Etap 3). */
function navFor(user: PublicUser, t: (k: string) => string): NavItem[] {
  const items: NavItem[] = [];
  if (user.role === 'admin') items.push({ to: '/uzytkownicy', label: t('nav.users'), icon: Users });
  if (user.role === 'owner') {
    items.push(
      { to: '/', label: t('nav.dashboard'), icon: LayoutDashboard },
      { to: '/kalendarz', label: t('nav.calendar'), icon: CalendarDays },
      { to: '/uczniowie', label: t('nav.students'), icon: GraduationCap },
      { to: '/finanse', label: t('nav.finance'), icon: Wallet },
      { to: '/ustawienia', label: t('nav.settings'), icon: Settings },
    );
  }
  items.push({ to: '/konto', label: t('nav.account'), icon: UserRound });
  return items;
}

const linkClass =
  'flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-muted-2 hover:bg-surface-2 hover:text-fg';
const activeClass = 'bg-accent-soft text-accent-text hover:bg-accent-soft hover:text-accent-text';

export function AppShell() {
  const { t } = useTranslation();
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();

  if (me.isPending) return <FullPageLoader />;
  if (me.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-sm text-danger-fg">
        {t('errors.generic')}
      </div>
    );
  }
  if (!me.data) return <Navigate to="/logowanie" />;
  if (me.data.mustChangePassword) return <Navigate to="/zmiana-hasla" />;

  const user = me.data;
  const items = navFor(user, t);
  const doLogout = async () => {
    await logout.mutateAsync().catch(() => undefined);
    await navigate({ to: '/logowanie' });
  };
  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  return (
    <div className="flex min-h-screen flex-col bg-bg md:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col gap-5 border-r border-border bg-surface-2 px-3 py-4 md:flex">
        <div className="flex items-center gap-2.5 px-2">
          <div className="flex size-7 items-center justify-center rounded-lg bg-accent text-sm font-bold text-accent-fg">
            K
          </div>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold">{t('app.name')}</span>
            <span className="truncate text-xs text-muted">{user.displayName}</span>
          </div>
        </div>
        <nav aria-label={t('nav.main')} className="flex flex-col gap-0.5">
          {items.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={linkClass}
              activeProps={{ className: activeClass }}
              activeOptions={{ exact: to === '/' }}
            >
              <Icon size={16} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5">
          <button type="button" className={linkClass} onClick={toggle}>
            <ThemeIcon size={16} aria-hidden />
            {theme === 'dark' ? t('nav.themeLight') : t('nav.themeDark')}
          </button>
          <button type="button" className={linkClass} onClick={doLogout}>
            <LogOut size={16} aria-hidden />
            {t('nav.logout')}
          </button>
        </div>
      </aside>

      <header className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2 md:hidden">
        <span className="text-sm font-semibold">{t('app.name')}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggle}
            aria-label={theme === 'dark' ? t('nav.themeLight') : t('nav.themeDark')}
            className="inline-flex size-11 items-center justify-center rounded-lg text-muted-2 hover:bg-surface-2"
          >
            <ThemeIcon size={18} aria-hidden />
          </button>
          <button
            type="button"
            onClick={doLogout}
            aria-label={t('nav.logout')}
            className="inline-flex size-11 items-center justify-center rounded-lg text-muted-2 hover:bg-surface-2"
          >
            <LogOut size={18} aria-hidden />
          </button>
        </div>
      </header>

      <main className="min-w-0 flex-1 px-4 pb-24 pt-5 md:px-8 md:pb-10 md:pt-7">
        <div className="mx-auto max-w-[1200px]">
          <Outlet />
        </div>
      </main>

      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] text-muted"
            activeProps={{ className: 'text-accent-text' }}
          >
            <Icon size={20} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
