import { z } from 'zod';
import {
  hexColorSchema,
  idSchema,
  isoDateSchema,
  localTimeSchema,
  optionalText,
  positiveGroszeSchema,
} from './common';

// --- Przedmioty ---

export const subjectInputSchema = z.object({
  name: z.string().trim().min(1, 'Podaj nazwę przedmiotu.').max(60, 'Maksymalnie 60 znaków.'),
  color: hexColorSchema,
});
export type SubjectInput = z.infer<typeof subjectInputSchema>;

export interface Subject extends SubjectInput {
  id: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  version: string;
}

export const updateSubjectRequestSchema = z.object({
  version: z.string().min(1),
  subject: subjectInputSchema.extend({ archived: z.boolean() }),
});

/** Paleta domyślnych kolorów przedmiotów (różna jasność, czytelna w obu motywach). */
export const SUBJECT_COLORS = [
  '#4F46E5',
  '#0D9488',
  '#EA580C',
  '#DB2777',
  '#2563EB',
  '#CA8A04',
  '#7C3AED',
  '#16A34A',
] as const;

// --- Uczniowie ---

export const LESSON_MINUTES_MIN = 15;
export const LESSON_MINUTES_MAX = 480;

export const lessonMinutesSchema = z
  .number()
  .int()
  .min(LESSON_MINUTES_MIN, `Co najmniej ${LESSON_MINUTES_MIN} minut.`)
  .max(LESSON_MINUTES_MAX, `Najwyżej ${LESSON_MINUTES_MAX} minut.`);

export const subjectRateSchema = z.object({
  subjectId: idSchema,
  hourlyRateGr: positiveGroszeSchema.max(10_000_00, 'Stawka jest zbyt wysoka.'),
  defaultLessonMinutes: lessonMinutesSchema,
});
export type SubjectRate = z.infer<typeof subjectRateSchema>;

export const preferredSlotSchema = z
  .object({
    weekday: z.number().int().min(1).max(7),
    from: localTimeSchema,
    to: localTimeSchema,
  })
  .refine((s) => s.from < s.to, { message: 'Godzina „do” musi być późniejsza.', path: ['to'] });
export type PreferredSlot = z.infer<typeof preferredSlotSchema>;

export const studentStatusSchema = z.enum(['active', 'inactive']);
export type StudentStatus = z.infer<typeof studentStatusSchema>;

const phoneSchema = z
  .string()
  .trim()
  .max(30, 'Maksymalnie 30 znaków.')
  .refine((v) => v === '' || /^\+?[0-9 ()-]{6,}$/.test(v), 'Niepoprawny numer telefonu.');

export const studentInputSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Podaj imię.').max(60, 'Maksymalnie 60 znaków.'),
    lastName: z.string().trim().max(80, 'Maksymalnie 80 znaków.').default(''),
    phone: phoneSchema
      .optional()
      .nullable()
      .transform((v) => (v ? v : null)),
    email: z
      .union([z.literal(''), z.string().trim().email('Niepoprawny adres e-mail.').max(254)])
      .optional()
      .nullable()
      .transform((v) => (v ? v.toLowerCase() : null)),
    subjectRates: z
      .array(subjectRateSchema)
      .min(1, 'Dodaj co najmniej jeden przedmiot ze stawką.')
      .max(20),
    defaultSubjectId: idSchema.nullable().optional(),
    preferredSlots: z.array(preferredSlotSchema).max(21).default([]),
    startDate: isoDateSchema,
    status: studentStatusSchema.default('active'),
    notes: optionalText(5000),
  })
  .superRefine((s, ctx) => {
    const ids = s.subjectRates.map((r) => r.subjectId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['subjectRates'], message: 'Przedmiot powtarza się.' });
    }
    if (s.defaultSubjectId && !ids.includes(s.defaultSubjectId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultSubjectId'],
        message: 'Domyślny przedmiot musi być na liście przedmiotów ucznia.',
      });
    }
  });
export type StudentInput = z.input<typeof studentInputSchema>;
export type StudentInputParsed = z.output<typeof studentInputSchema>;

export interface RateHistoryEntry {
  subjectId: string;
  hourlyRateGr: number;
  validFrom: string;
}

export interface Student {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  subjectRates: SubjectRate[];
  defaultSubjectId: string | null;
  preferredSlots: PreferredSlot[];
  startDate: string;
  status: StudentStatus;
  notes: string | null;
  rateHistory: RateHistoryEntry[];
  archivedAt: string | null;
  anonymizedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Wersja do kontroli współbieżności (przekazywana z powrotem przy zapisie). */
  version: string;
}

export const studentListFilterSchema = z.object({
  view: z.enum(['active', 'inactive', 'archived', 'all']).default('active'),
});

export const updateStudentRequestSchema = z.object({
  version: z.string().min(1),
  student: studentInputSchema,
});

export const anonymizeStudentRequestSchema = z.object({
  /** Potwierdzenie: imię ucznia wpisane przez użytkownika. */
  confirmFirstName: z.string().trim().min(1),
});

export function studentFullName(s: Pick<Student, 'firstName' | 'lastName'>): string {
  return [s.firstName, s.lastName].filter(Boolean).join(' ');
}
