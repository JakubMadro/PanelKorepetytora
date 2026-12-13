import { z } from 'zod';

// Domyślne komunikaty walidacji po polsku (tam, gdzie schemat nie podaje własnego).
z.config(z.locales.pl());

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isoDateSchema = z
  .string()
  .regex(DATE_RE, 'Niepoprawna data.')
  .refine((v) => {
    const [y, m, d] = v.split('-').map(Number) as [number, number, number];
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Niepoprawna data.');

export const localTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Godzina w formacie GG:MM.');

export const idSchema = z.string().uuid('Niepoprawny identyfikator.');

/** Kwota w groszach: liczba całkowita. */
export const groszeSchema = z.number().int('Kwota musi być w pełnych groszach.');
export const positiveGroszeSchema = groszeSchema.positive('Kwota musi być większa od zera.');

/** Tekst z obciętymi spacjami; pusty → null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Maksymalnie ${max} znaków.`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Kolor w formacie #RRGGBB.');
