import { AuthService } from './auth/service';
import { CosmosAuthStore } from './data/cosmosAuthStore';
import { getContainer } from './data/cosmos';
import { CosmosTenantStore, type TenantStore } from './data/tenantStore';
import { StudentsService } from './students/service';

let authService: AuthService | undefined;
let tenantStore: TenantStore | undefined;
let studentsService: StudentsService | undefined;

export function getAuthService(): AuthService {
  authService ??= new AuthService({ store: new CosmosAuthStore(getContainer('auth')) });
  return authService;
}

function getTenantStore(): TenantStore {
  tenantStore ??= new CosmosTenantStore(getContainer('tenantData'));
  return tenantStore;
}

export function getStudentsService(): StudentsService {
  studentsService ??= new StudentsService({ store: getTenantStore() });
  return studentsService;
}

/** Tylko dla testów: podmiana serwisów (np. na magazyny w pamięci). */
export function setAuthServiceForTests(service: AuthService): void {
  authService = service;
}

export function setTenantStoreForTests(store: TenantStore): void {
  tenantStore = store;
  studentsService = new StudentsService({ store });
}
