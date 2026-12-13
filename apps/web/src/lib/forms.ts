import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiRequestError } from './api';

/** Przenosi błędy pól z API do formularza; zwraca komunikat ogólny. */
export function applyApiErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
  fallback: string,
): string {
  if (err instanceof ApiRequestError) {
    for (const [field, message] of Object.entries(err.fields)) {
      setError(field as Path<T>, { message });
    }
    return err.message;
  }
  return fallback;
}
