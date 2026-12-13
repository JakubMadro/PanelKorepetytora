import { AuthService } from './auth/service';
import { CosmosAuthStore } from './data/cosmosAuthStore';
import { getContainer } from './data/cosmos';
import { CosmosTenantStore, type TenantStore } from './data/tenantStore';
import { CalendarService } from './calendar/service';
import { StudentsService } from './students/service';

let authService: AuthService | undefined;
let tenantStore: TenantStore | undefined;
let studentsService: StudentsService | undefined;
let calendarService: CalendarService | undefined;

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
  studentsService.hooks = {
    ratesChanged: (tenantId, student, subjectIds) =>
      calendar.repriceForStudent(tenantId, student, subjectIds),
    anonymized: (tenantId, studentId) => calendar.clearNotesForStudent(tenantId, studentId),
  };
  calendarService = calendar;
}

export function getStudentsService(): StudentsService {
  if (!studentsService) wire(getTenantStore());
  return studentsService!;
}

export function getCalendarService(): CalendarService {
  if (!calendarService) wire(getTenantStore());
  return calendarService!;
}

/** Tylko dla testów: podmiana serwisów (np. na magazyny w pamięci). */
export function setAuthServiceForTests(service: AuthService): void {
  authService = service;
}

export function setTenantStoreForTests(store: TenantStore, now?: () => Date): void {
  tenantStore = store;
  wire(store, now);
}
