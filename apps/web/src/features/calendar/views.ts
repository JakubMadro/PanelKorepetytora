/** Widoki kalendarza w adresie URL (osobny plik, żeby trasa nie ładowała całego kalendarza). */
export const CALENDAR_VIEWS = ['dzien', 'tydzien', 'miesiac', 'lista'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];
