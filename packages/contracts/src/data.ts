import { z } from 'zod';
import type { Charge, Payment, Refund } from './finance';
import type { Lesson, Series } from './lessons';
import type { Student, Subject } from './students';

type Exported<T> = Omit<T, 'version'>;

/** Pełna kopia danych korepetytora (plik JSON do pobrania). */
export interface DataExport {
  app: 'panel-korepetytora';
  formatVersion: 1;
  exportedAt: string;
  subjects: Exported<Subject>[];
  students: Exported<Student>[];
  series: Series[];
  lessons: Exported<Lesson>[];
  charges: Exported<Charge>[];
  payments: Exported<Payment>[];
  refunds: Exported<Refund>[];
}

export interface DemoStatus {
  /** Są dane oznaczone jako demonstracyjne. */
  hasDemo: boolean;
  /** Konto jest puste, więc można wczytać dane demo. */
  canLoad: boolean;
}

/** Słowo, które trzeba wpisać, żeby usunąć wszystkie dane. */
export const WIPE_CONFIRMATION = 'USUŃ';

export const wipeDataRequestSchema = z.object({
  password: z.string().min(1, 'Podaj hasło.').max(256),
  confirm: z.literal(WIPE_CONFIRMATION, `Wpisz ${WIPE_CONFIRMATION}, żeby potwierdzić.`),
});
export type WipeDataRequest = z.infer<typeof wipeDataRequestSchema>;

export const deleteUserRequestSchema = z.object({
  /** Login wpisany ponownie jako potwierdzenie. */
  confirmLogin: z.string().min(1).max(64),
});
