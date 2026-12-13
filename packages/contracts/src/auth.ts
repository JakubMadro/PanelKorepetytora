import { z } from 'zod';

export const LOGIN_PATTERN = /^[a-z0-9._-]{3,32}$/;

/** Login jest porównywany bez wielkości liter i bez spacji na brzegach. */
export const loginSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(LOGIN_PATTERN, 'Login: 3–32 znaki, małe litery, cyfry, kropka, myślnik lub podkreślnik.');

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

/** Hasło przy logowaniu: tylko ograniczenie długości (bez zdradzania zasad). */
export const loginRequestSchema = z.object({
  login: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(PASSWORD_MAX),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** Nowe hasło: zasady NIST SP 800-63B (długość, bez wymuszania znaków specjalnych). */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN, `Hasło musi mieć co najmniej ${PASSWORD_MIN} znaków.`)
  .max(PASSWORD_MAX, `Hasło może mieć najwyżej ${PASSWORD_MAX} znaków.`);

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: newPasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const roleSchema = z.enum(['admin', 'owner']);
export type Role = z.infer<typeof roleSchema>;

export const userStatusSchema = z.enum(['active', 'disabled']);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const createUserRequestSchema = z.object({
  login: loginSchema,
  displayName: z.string().trim().min(1).max(80),
  role: roleSchema,
  temporaryPassword: newPasswordSchema,
});
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const resetPasswordRequestSchema = z.object({
  temporaryPassword: newPasswordSchema,
});

export const setUserStatusRequestSchema = z.object({
  status: userStatusSchema,
});

/** Dane użytkownika zwracane do przeglądarki (bez hasha hasła i liczników). */
export interface PublicUser {
  login: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface SessionInfo {
  id: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  userAgent: string | null;
}

/** Kody błędów API, na które reaguje interfejs. */
export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'TOO_MANY_ATTEMPTS',
  'FORBIDDEN',
  'PASSWORD_CHANGE_REQUIRED',
  'NOT_FOUND',
  'CONFLICT',
  'SCHEDULE_CONFLICT',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiError {
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
  };
}
