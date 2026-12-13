import { z } from 'zod';
import { isoDateSchema } from './common';
import type { FinanceSummary, Payment } from './finance';
import type { Lesson } from './lessons';

/** Okres pulpitu i okres porównawczy (np. poprzedni miesiąc). */
export const dashboardQuerySchema = z
  .object({
    from: isoDateSchema,
    to: isoDateSchema,
    prevFrom: isoDateSchema,
    prevTo: isoDateSchema,
  })
  .refine((v) => v.from <= v.to && v.prevFrom <= v.prevTo, {
    message: 'Niepoprawny zakres dat.',
    path: ['to'],
  })
  .refine((v) => Number(v.to.slice(0, 4)) - Number(v.from.slice(0, 4)) <= 1, {
    message: 'Okres może obejmować najwyżej dwa lata kalendarzowe.',
    path: ['to'],
  });
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

export interface LessonStats {
  completed: number;
  completedMinutes: number;
  /** Zaplanowane w okresie (także te, które już minęły bez statusu). */
  planned: number;
  cancelled: number;
  /** Odwołane i niezrealizowane, za które uczeń płaci. */
  cancelledBillable: number;
  noShow: number;
}

export interface MonthPoint {
  /** RRRR-MM */
  month: string;
  accruedGr: number;
  receivedGr: number;
}

export interface Dashboard {
  finance: FinanceSummary;
  /** Naliczone w okresie porównawczym. */
  prevAccruedGr: number;
  lessons: LessonStats;
  activeStudents: number;
  /** Zajęcia, które się skończyły, a wciąż są „Zaplanowane” (najstarsze najpierw, do 20). */
  unmarked: Lesson[];
  unmarkedCount: number;
  /** Najbliższe zaplanowane zajęcia (5). */
  upcoming: Lesson[];
  /** Cena zaplanowanych zajęć w ciągu 4 tygodni od teraz (to nie jest przychód). */
  forecastGr: number;
  forecastTo: string;
  /** Rok kalendarzowy końca okresu, miesiąc po miesiącu. */
  year: number;
  monthly: MonthPoint[];
  recentPayments: Payment[];
}
