import { z } from 'zod';
import {
  groszeSchema,
  idSchema,
  isoDateSchema,
  localTimeSchema,
  optionalText,
  positiveGroszeSchema,
} from './common';
import { lessonMinutesSchema } from './students';

export const lessonStatusSchema = z.enum(['planned', 'completed', 'cancelled', 'no_show']);
export type LessonStatus = z.infer<typeof lessonStatusSchema>;

/** Decyzja o płatności za odwołane / niezrealizowane zajęcia (podejmowana za każdym razem). */
export const billingSchema = z.discriminatedUnion('billable', [
  z.object({ billable: z.literal(false) }),
  z.object({ billable: z.literal(true), amountGr: positiveGroszeSchema }),
]);
export type Billing = z.infer<typeof billingSchema>;

export const MAX_SERIES_COUNT = 200;

export const repeatSchema = z.object({
  interval: z.union([z.literal(1), z.literal(2)]),
  weekdays: z
    .array(z.number().int().min(1).max(7))
    .min(1, 'Wybierz co najmniej jeden dzień.')
    .max(7)
    .transform((d) => [...new Set(d)].sort()),
  end: z.discriminatedUnion('type', [
    z.object({ type: z.literal('none') }),
    z.object({ type: z.literal('until'), until: isoDateSchema }),
    z.object({
      type: z.literal('count'),
      count: z
        .number()
        .int()
        .min(1, 'Co najmniej 1 zajęcia.')
        .max(MAX_SERIES_COUNT, `Najwyżej ${MAX_SERIES_COUNT} zajęć.`),
    }),
  ]),
});
export type Repeat = z.infer<typeof repeatSchema>;

/** Cena ręczna: 0 zł dozwolone (np. zajęcia gratis). null = cena ze stawki. */
const priceOverrideSchema = groszeSchema.min(0, 'Cena nie może być ujemna.').nullable();

const lessonFields = {
  subjectId: idSchema,
  date: isoDateSchema,
  startTime: localTimeSchema,
  durationMinutes: lessonMinutesSchema,
  priceOverrideGr: priceOverrideSchema.default(null),
  notes: optionalText(2000),
};

export const createLessonRequestSchema = z
  .object({
    studentId: idSchema,
    ...lessonFields,
    repeat: repeatSchema.nullable().default(null),
    ignoreConflicts: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.repeat?.end.type === 'until' && v.repeat.end.until < v.date) {
      ctx.addIssue({
        code: 'custom',
        path: ['repeat', 'end', 'until'],
        message: 'Data końcowa nie może być wcześniejsza niż pierwsze zajęcia.',
      });
    }
  });
export type CreateLessonRequest = z.input<typeof createLessonRequestSchema>;

export const editScopeSchema = z.enum(['one', 'following']);
export type EditScope = z.infer<typeof editScopeSchema>;

export const updateLessonRequestSchema = z.object({
  version: z.string().min(1),
  scope: editScopeSchema.default('one'),
  ...lessonFields,
  ignoreConflicts: z.boolean().default(false),
});
export type UpdateLessonRequest = z.input<typeof updateLessonRequestSchema>;

/** Sprawdzenie przed zapisem: cena, liczba wystąpień i konflikty (bez zapisu). */
export const checkLessonRequestSchema = z.object({
  studentId: idSchema,
  ...lessonFields,
  repeat: repeatSchema.nullable().default(null),
  /** Przy edycji: zajęcia, które zmieniamy (nie kolidują same ze sobą). */
  lessonId: idSchema.nullable().default(null),
  scope: editScopeSchema.default('one'),
});
export type CheckLessonRequest = z.input<typeof checkLessonRequestSchema>;

export const setLessonStatusRequestSchema = z
  .object({
    version: z.string().min(1),
    status: lessonStatusSchema,
    billing: billingSchema.nullable().default(null),
    cancelledBy: z.enum(['student', 'tutor']).nullable().default(null),
    statusNote: optionalText(500),
  })
  .superRefine((v, ctx) => {
    const needsDecision = v.status === 'cancelled' || v.status === 'no_show';
    if (needsDecision && !v.billing) {
      ctx.addIssue({
        code: 'custom',
        path: ['billing'],
        message: 'Zdecyduj, czy te zajęcia są płatne.',
      });
    }
  });
export type SetLessonStatusRequest = z.input<typeof setLessonStatusRequestSchema>;

export const deleteLessonRequestSchema = z.object({
  version: z.string().min(1),
  scope: editScopeSchema.default('one'),
});

export const MAX_RANGE_DAYS = 62;

export const lessonRangeSchema = z
  .object({ from: isoDateSchema, to: isoDateSchema, studentId: idSchema.optional() })
  .refine((v) => v.from <= v.to, { message: 'Niepoprawny zakres dat.', path: ['to'] });

export interface Lesson {
  id: string;
  studentId: string;
  subjectId: string;
  seriesId: string | null;
  /** Data i godzina lokalna (Europe/Warsaw). */
  date: string;
  startTime: string;
  endTime: string;
  /** Te same chwile w UTC (ISO). */
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  hourlyRateGr: number;
  priceGr: number;
  priceOverridden: boolean;
  status: LessonStatus;
  billing: Billing | null;
  cancelledBy: 'student' | 'tutor' | null;
  statusNote: string | null;
  /** Wystąpienie serii zmienione ręcznie: zmiany serii go nie nadpisują. */
  detached: boolean;
  notes: string | null;
  /** Należność powstała z tych zajęć (przeprowadzone albo płatne odwołanie). */
  chargeId: string | null;
  createdAt: string;
  updatedAt: string;
  version: string;
}

export interface Series {
  id: string;
  studentId: string;
  subjectId: string;
  interval: 1 | 2;
  weekdays: number[];
  startDate: string;
  until: string | null;
  count: number | null;
  rrule: string;
  startTime: string;
  durationMinutes: number;
  priceOverrideGr: number | null;
  generatedUntil: string;
}

export interface ScheduleConflict {
  lessonId: string;
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
}

export interface LessonCheckResult {
  hourlyRateGr: number;
  priceGr: number;
  /** Daty zajęć, które powstaną od razu (dla serii: w horyzoncie), i łączna liczba, gdy seria ma koniec. */
  dates: string[];
  totalCount: number | null;
  conflicts: ScheduleConflict[];
}
