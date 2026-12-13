import { adminRoutes } from './functions/admin';
import { authRoutes } from './functions/auth';
import { calendarFeedRoutes } from './functions/calendarFeed';
import { dataRoutes } from './functions/data';
import { dashboardRoutes } from './functions/dashboard';
import { financeRoutes } from './functions/finance';
import { healthRoutes } from './functions/health';
import { lessonRoutes } from './functions/lessons';
import { studentRoutes } from './functions/students';
import type { RouteOptions } from './http/route';

/** Wszystkie trasy API (rejestrowane w src/index.ts i w lokalnym serwerze deweloperskim). */
export const allRoutes: RouteOptions[] = [
  ...healthRoutes,
  ...authRoutes,
  ...adminRoutes,
  ...studentRoutes,
  ...lessonRoutes,
  ...financeRoutes,
  ...dashboardRoutes,
  ...calendarFeedRoutes,
  ...dataRoutes,
];
