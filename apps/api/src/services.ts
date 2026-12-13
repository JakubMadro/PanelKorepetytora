import { AuthService } from './auth/service';
import { CosmosAuthStore } from './data/cosmosAuthStore';
import { getContainer } from './data/cosmos';

let authService: AuthService | undefined;

export function getAuthService(): AuthService {
  authService ??= new AuthService({ store: new CosmosAuthStore(getContainer('auth')) });
  return authService;
}

/** Tylko dla testów: podmiana serwisu (np. na magazyn w pamięci). */
export function setAuthServiceForTests(service: AuthService): void {
  authService = service;
}
