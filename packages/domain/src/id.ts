import { v7 } from 'uuid';

/** Identyfikator sortowalny w czasie (UUID v7). */
export function newId(): string {
  return v7();
}
