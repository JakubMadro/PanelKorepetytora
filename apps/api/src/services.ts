import { AuthService } from './auth/service';
import { CosmosAuthStore } from './data/cosmosAuthStore';
import { getContainer } from './data/cosmos';
import { CosmosTenantStore, type TenantStore } from './data/tenantStore';
import { CalendarService } from './calendar/service';
import { CalendarFeedService } from './calendarFeed/service';
import { DashboardService } from './dashboard/service';
import { FinanceService } from './finance/service';
import { ReportsService } from './reports/service';
import { StudentsService } from './students/service';
import { TenantDataService } from './tenantData/service';

let authService: AuthService | undefined;
let tenantStore: TenantStore | undefined;
let studentsService: StudentsService | undefined;
let calendarService: CalendarService | undefined;
let financeService: FinanceService | undefined;
let dashboardService: DashboardService | undefined;
let reportsService: ReportsService | undefined;
let calendarFeedService: CalendarFeedService | undefined;
let tenantDataService: TenantDataService | undefined;

export function getAuthService(): AuthService {
  authService ??= new AuthService({ store: new CosmosAuthStore(getContainer('auth')) });
  return authService;
}

function getTenantStore(): TenantStore {
  tenantStore ??= new CosmosTenantStore(getContainer('tenantData'));
  return tenantStore;
}

/** Uczniowie i kalendarz są powiązane: zmiana stawki przelicza zaplanowane zajęcia. */
function wire(store: TenantStore, now?: () => Date) {
  studentsService = new StudentsService({ store, ...(now ? { now } : {}) });
  const calendar = new CalendarService({
    store,
    students: studentsService,
    ...(now ? { now } : {}),
  });
  const finance = new FinanceService({ store, students: studentsService, ...(now ? { now } : {}) });
  calendar.finance = finance;
  studentsService.hooks = {
    ratesChanged: (tenantId, student, subjectIds) =>
      calendar.repriceForStudent(tenantId, student, subjectIds),
    anonymized: async (tenantId, studentId) => {
      await calendar.clearNotesForStudent(tenantId, studentId);
      await finance.clearNotesForStudent(tenantId, studentId);
    },
  };
  calendarService = calendar;
  financeService = finance;
  reportsService = new ReportsService(store);
  calendarFeedService = new CalendarFeedService({
    store,
    authStore: () => getAuthService().authStore(),
    calendar,
    students: studentsService,
    ...(now ? { now } : {}),
  });
  tenantDataService = new TenantDataService({
    store,
    authStore: () => getAuthService().authStore(),
    students: studentsService,
    calendar,
    finance,
    ...(now ? { now } : {}),
  });
  dashboardService = new DashboardService({
    store,
    students: studentsService,
    calendar,
    finance,
    ...(now ? { now } : {}),
  });
}

export function getStudentsService(): StudentsService {
  if (!studentsService) wire(getTenantStore());
  return studentsService!;
}

export function getCalendarService(): CalendarService {
  if (!calendarService) wire(getTenantStore());
  return calendarService!;
}

export function getFinanceService(): FinanceService {
  if (!financeService) wire(getTenantStore());
  return financeService!;
}

export function getDashboardService(): DashboardService {
  if (!dashboardService) wire(getTenantStore());
  return dashboardService!;
}

export function getReportsService(): ReportsService {
  if (!reportsService) wire(getTenantStore());
  return reportsService!;
}

export function getCalendarFeedService(): CalendarFeedService {
  if (!calendarFeedService) wire(getTenantStore());
  return calendarFeedService!;
}

export function getTenantDataService(): TenantDataService {
  if (!tenantDataService) wire(getTenantStore());
  return tenantDataService!;
}

/** Tylko dla testów: podmiana serwisów (np. na magazyny w pamięci). */
export function setAuthServiceForTests(service: AuthService): void {
  authService = service;
}

export function setTenantStoreForTests(store: TenantStore, now?: () => Date): void {
  tenantStore = store;
  wire(store, now);
}
