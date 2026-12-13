import type { ApiErrorCode } from '@panel/contracts';

const STATUS: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  TOO_MANY_ATTEMPTS: 429,
  FORBIDDEN: 403,
  PASSWORD_CHANGE_REQUIRED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SCHEDULE_CONFLICT: 409,
  INTERNAL_ERROR: 500,
};

export class HttpError extends Error {
  readonly status: number;
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const unauthenticated = () =>
  new HttpError('UNAUTHENTICATED', 'Sesja wygasła lub nie jesteś zalogowany.');
export const forbidden = () => new HttpError('FORBIDDEN', 'Brak uprawnień do tej operacji.');
export const notFound = (what = 'Zasób') => new HttpError('NOT_FOUND', `${what} nie istnieje.`);
