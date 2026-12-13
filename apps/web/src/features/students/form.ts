import { studentInputSchema, type Student, type StudentInput } from '@panel/contracts';
import { parsePLN, todayLocal } from '@panel/domain';
import { z } from 'zod';

/**
 * Wartości formularza ucznia trzymamy jako tekst (tak jak w polach), a do API wysyłamy
 * StudentInput. Nazwy pól są takie same jak w API, więc błędy z serwera trafiają do właściwych pól.
 */
export interface StudentFormValues {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  subjectRates: { subjectId: string; hourlyRateGr: string; defaultLessonMinutes: string }[];
  defaultSubjectId: string;
  preferredSlots: { weekday: string; from: string; to: string }[];
  startDate: string;
  status: 'active' | 'inactive';
  notes: string;
}

const RATE_MESSAGE = 'Podaj stawkę za godzinę, np. 180 albo 180,50.';
const MINUTES_MESSAGE = 'Podaj liczbę minut.';

const rawSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string(),
  email: z.string(),
  subjectRates: z.array(
    z.object({ subjectId: z.string(), hourlyRateGr: z.string(), defaultLessonMinutes: z.string() }),
  ),
  defaultSubjectId: z.string(),
  preferredSlots: z.array(z.object({ weekday: z.string(), from: z.string(), to: z.string() })),
  startDate: z.string(),
  status: z.enum(['active', 'inactive']),
  notes: z.string(),
});

/** Zamiana tekstu z pól na dane API. Niepoprawne liczby zastępuje bezpieczną wartością (błąd zgłaszamy osobno). */
function convert(v: z.infer<typeof rawSchema>): StudentInput {
  return {
    ...v,
    subjectRates: v.subjectRates.map((r) => ({
      subjectId: r.subjectId,
      hourlyRateGr: parsePLN(r.hourlyRateGr) ?? 1,
      defaultLessonMinutes: /^\d+$/.test(r.defaultLessonMinutes)
        ? Number(r.defaultLessonMinutes)
        : 60,
    })),
    // Usunięty z listy przedmiot przestaje być domyślnym.
    defaultSubjectId:
      v.defaultSubjectId && v.subjectRates.some((r) => r.subjectId === v.defaultSubjectId)
        ? v.defaultSubjectId
        : null,
    preferredSlots: v.preferredSlots.map((s) => ({ ...s, weekday: Number(s.weekday) })),
  };
}

/**
 * Walidacja w jednym przebiegu: wszystkie błędy (pola tekstowe i reguły API) pokazują się naraz,
 * a komunikaty i reguły pochodzą z tego samego schematu co na serwerze.
 */
export const studentFormSchema = rawSchema
  .superRefine((v, ctx) => {
    v.subjectRates.forEach((r, i) => {
      if (!r.subjectId) {
        ctx.addIssue({
          code: 'custom',
          path: ['subjectRates', i, 'subjectId'],
          message: 'Wybierz przedmiot.',
        });
      }
      if ((parsePLN(r.hourlyRateGr) ?? 0) <= 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['subjectRates', i, 'hourlyRateGr'],
          message: RATE_MESSAGE,
        });
      }
      if (!/^\d+$/.test(r.defaultLessonMinutes)) {
        ctx.addIssue({
          code: 'custom',
          path: ['subjectRates', i, 'defaultLessonMinutes'],
          message: MINUTES_MESSAGE,
        });
      }
    });
    const result = studentInputSchema.safeParse(convert(v));
    if (result.success) return;
    for (const issue of result.error.issues) {
      // Puste id przedmiotu zgłosiliśmy wyżej po polsku.
      if (issue.path.at(-1) === 'subjectId' && issue.path[0] === 'subjectRates') continue;
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
  })
  .transform((v) => studentInputSchema.parse(convert(v)));

/** Kwota w groszach jako tekst do pola formularza ("180" albo "180,50"). */
export function groszeToInput(gr: number): string {
  const zl = Math.trunc(gr / 100);
  const rest = gr % 100;
  return rest === 0 ? String(zl) : `${zl},${String(rest).padStart(2, '0')}`;
}

export function toFormValues(student?: Student): StudentFormValues {
  if (!student) {
    return {
      firstName: '',
      lastName: '',
      phone: '',
      email: '',
      subjectRates: [{ subjectId: '', hourlyRateGr: '', defaultLessonMinutes: '60' }],
      defaultSubjectId: '',
      preferredSlots: [],
      startDate: todayLocal(),
      status: 'active',
      notes: '',
    };
  }
  return {
    firstName: student.firstName,
    lastName: student.lastName,
    phone: student.phone ?? '',
    email: student.email ?? '',
    subjectRates: student.subjectRates.map((r) => ({
      subjectId: r.subjectId,
      hourlyRateGr: groszeToInput(r.hourlyRateGr),
      defaultLessonMinutes: String(r.defaultLessonMinutes),
    })),
    defaultSubjectId: student.defaultSubjectId ?? '',
    preferredSlots: student.preferredSlots.map((s) => ({ ...s, weekday: String(s.weekday) })),
    startDate: student.startDate,
    status: student.status,
    notes: student.notes ?? '',
  };
}
