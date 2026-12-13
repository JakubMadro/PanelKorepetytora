import {
  createLessonRequestSchema,
  updateLessonRequestSchema,
  type CreateLessonRequest,
  type EditScope,
  type Lesson,
  type UpdateLessonRequest,
} from '@panel/contracts';
import { isoWeekday, parsePLN } from '@panel/domain';
import type { z } from 'zod';

export interface LessonFormValues {
  studentId: string;
  subjectId: string;
  date: string;
  startTime: string;
  durationMinutes: string;
  manualPrice: boolean;
  price: string;
  repeat: boolean;
  interval: '1' | '2';
  weekdays: number[];
  endType: 'none' | 'until' | 'count';
  until: string;
  count: string;
  notes: string;
  scope: EditScope;
  ignoreConflicts: boolean;
}

/** Pola API → pola formularza (żeby błędy z serwera trafiały we właściwe miejsce). */
const FIELD_MAP: Record<string, keyof LessonFormValues> = {
  priceOverrideGr: 'price',
  'repeat.weekdays': 'weekdays',
  'repeat.end.until': 'until',
  'repeat.end.count': 'count',
};

export function formField(apiPath: string): keyof LessonFormValues | 'root' {
  if (apiPath in FIELD_MAP) return FIELD_MAP[apiPath]!;
  const first = apiPath.split('.')[0]!;
  return first in emptyValues() ? (first as keyof LessonFormValues) : 'root';
}

export function emptyValues(date = '', startTime = '16:00'): LessonFormValues {
  return {
    studentId: '',
    subjectId: '',
    date,
    startTime,
    durationMinutes: '60',
    manualPrice: false,
    price: '',
    repeat: false,
    interval: '1',
    weekdays: date ? [isoWeekday(date)] : [],
    endType: 'none',
    until: '',
    count: '10',
    notes: '',
    scope: 'one',
    ignoreConflicts: false,
  };
}

export function valuesFromLesson(l: Lesson): LessonFormValues {
  return {
    ...emptyValues(l.date, l.startTime),
    studentId: l.studentId,
    subjectId: l.subjectId,
    durationMinutes: String(l.durationMinutes),
    manualPrice: l.priceOverridden,
    price: l.priceOverridden ? (l.priceGr / 100).toFixed(2).replace('.', ',') : '',
    notes: l.notes ?? '',
  };
}

function common(v: LessonFormValues) {
  const minutes = /^\d+$/.test(v.durationMinutes) ? Number(v.durationMinutes) : NaN;
  return {
    subjectId: v.subjectId,
    date: v.date,
    startTime: v.startTime,
    durationMinutes: minutes,
    priceOverrideGr: v.manualPrice ? (parsePLN(v.price) ?? NaN) : null,
    notes: v.notes,
  };
}

export function toCreateRequest(v: LessonFormValues): CreateLessonRequest {
  return {
    studentId: v.studentId,
    ...common(v),
    repeat: v.repeat
      ? {
          interval: v.interval === '2' ? 2 : 1,
          weekdays: v.weekdays,
          end:
            v.endType === 'until'
              ? { type: 'until', until: v.until }
              : v.endType === 'count'
                ? { type: 'count', count: /^\d+$/.test(v.count) ? Number(v.count) : NaN }
                : { type: 'none' },
        }
      : null,
    ignoreConflicts: v.ignoreConflicts,
  };
}

export function toUpdateRequest(v: LessonFormValues, version: string): UpdateLessonRequest {
  return { version, scope: v.scope, ...common(v), ignoreConflicts: v.ignoreConflicts };
}

const MESSAGES: Partial<Record<keyof LessonFormValues, string>> = {
  studentId: 'Wybierz ucznia.',
  subjectId: 'Wybierz przedmiot.',
  date: 'Podaj datę.',
  startTime: 'Podaj godzinę.',
  durationMinutes: 'Podaj czas w minutach (15–480).',
  price: 'Podaj cenę, np. 150 albo 150,50.',
  until: 'Podaj ostatni dzień.',
  count: 'Podaj liczbę zajęć (1–200).',
};

/** Błędy walidacji (schemat z API) jako komunikaty pól formularza. */
export function validate(
  v: LessonFormValues,
  mode: 'create' | 'edit',
): Partial<Record<keyof LessonFormValues | 'root', string>> {
  const schema: z.ZodType =
    mode === 'create' ? createLessonRequestSchema : updateLessonRequestSchema;
  const result = schema.safeParse(mode === 'create' ? toCreateRequest(v) : toUpdateRequest(v, 'x'));
  const errors: Partial<Record<keyof LessonFormValues | 'root', string>> = {};
  // Reguła z superRefine w schemacie; sprawdzamy ją też tu, żeby pokazać wszystkie błędy naraz.
  if (mode === 'create' && v.repeat && v.endType === 'until' && v.until && v.until < v.date) {
    errors.until = 'Data końcowa nie może być wcześniejsza niż pierwsze zajęcia.';
  }
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const field = formField(issue.path.join('.'));
    // Własne, zrozumiałe komunikaty zamiast technicznych (np. „oczekiwano liczba”).
    errors[field] ??=
      issue.code === 'custom' || !(field in MESSAGES)
        ? issue.message
        : MESSAGES[field as keyof LessonFormValues];
  }
  return errors;
}
