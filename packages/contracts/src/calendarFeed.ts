import { z } from 'zod';

/** Stan kalendarza dla iPhone'a. Samego adresu nie da się odczytać ponownie (w bazie jest skrót). */
export interface CalendarFeedStatus {
  active: boolean;
  createdAt: string | null;
  /** Pełne nazwisko ucznia zamiast inicjału. */
  fullName: boolean;
  /** Notatki zajęć w opisie wydarzenia. */
  notes: boolean;
  version: string | null;
}

/** Odpowiedź po wygenerowaniu: token pokazujemy tylko raz. */
export interface CalendarFeedCreated {
  token: string;
  status: CalendarFeedStatus;
}

export const calendarFeedOptionsSchema = z.object({
  version: z.string().min(1),
  fullName: z.boolean(),
  notes: z.boolean(),
});

/** Token w adresie: 32 losowe bajty w base64url. */
export const FEED_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
