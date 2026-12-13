import { z } from 'zod';

export const reportQuerySchema = z.object({
  year: z.coerce.number().int().min(2000, 'Niepoprawny rok.').max(2100, 'Niepoprawny rok.'),
});

/** Należność (przychód naliczony) w rozbiciu na miesiąc, ucznia i przedmiot. */
export interface AccruedFact {
  year: number;
  /** 1–12 */
  month: number;
  studentId: string;
  /** null dla należności ręcznych */
  subjectId: string | null;
  amountGr: number;
}

/** Wpływ: wpłata (dodatnia) albo zwrot (ujemny). Płatności nie mają przedmiotu. */
export interface CashFact {
  year: number;
  month: number;
  studentId: string;
  amountGr: number;
}

/** Zajęcia z ustalonym statusem (zaplanowane nie wchodzą do raportów). */
export interface LessonFact {
  year: number;
  month: number;
  studentId: string;
  subjectId: string;
  status: 'completed' | 'cancelled' | 'no_show';
  billable: boolean;
  minutes: number;
}

/** Dane raportu za rok i rok poprzedni; agregacje liczy domena (`buildReport`). */
export interface ReportData {
  year: number;
  accrued: AccruedFact[];
  cash: CashFact[];
  lessons: LessonFact[];
}
