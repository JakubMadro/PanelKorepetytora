import { z } from 'zod';
import { idSchema, isoDateSchema, optionalText, positiveGroszeSchema } from './common';

export const paymentMethodSchema = z.enum(['transfer', 'cash', 'blik', 'other']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const allocationSchema = z.object({ chargeId: idSchema, amountGr: positiveGroszeSchema });
export type AllocationInput = z.infer<typeof allocationSchema>;

const MAX_AMOUNT = 1_000_000_00; // 1 mln zł: ochrona przed literówką

export const createPaymentRequestSchema = z.object({
  studentId: idSchema,
  amountGr: positiveGroszeSchema.max(MAX_AMOUNT, 'Kwota jest zbyt wysoka.'),
  receivedOn: isoDateSchema,
  method: paymentMethodSchema,
  note: optionalText(500),
  /** null = automatycznie od najstarszych należności (FIFO). */
  allocations: z.array(allocationSchema).max(90).nullable().default(null),
});
export type CreatePaymentRequest = z.input<typeof createPaymentRequestSchema>;

export const setAllocationsRequestSchema = z.object({
  version: z.string().min(1),
  allocations: z.array(allocationSchema).max(90),
});

export const voidRequestSchema = z.object({
  version: z.string().min(1),
  reason: optionalText(300),
});

export const createRefundRequestSchema = z.object({
  studentId: idSchema,
  amountGr: positiveGroszeSchema.max(MAX_AMOUNT, 'Kwota jest zbyt wysoka.'),
  refundedOn: isoDateSchema,
  method: paymentMethodSchema,
  note: optionalText(500),
});
export type CreateRefundRequest = z.input<typeof createRefundRequestSchema>;

export const createChargeRequestSchema = z.object({
  studentId: idSchema,
  amountGr: positiveGroszeSchema.max(MAX_AMOUNT, 'Kwota jest zbyt wysoka.'),
  accrualDate: isoDateSchema,
  description: z.string().trim().min(1, 'Podaj, za co jest należność.').max(200),
});
export type CreateChargeRequest = z.input<typeof createChargeRequestSchema>;

export const financeRangeSchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    studentId: idSchema.optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: 'Niepoprawny zakres dat.',
    path: ['to'],
  });

export type ChargeSource = 'lesson_completed' | 'lesson_cancelled' | 'lesson_no_show' | 'manual';
export type ChargeStatus = 'unpaid' | 'partial' | 'paid';

export interface Charge {
  id: string;
  studentId: string;
  lessonId: string | null;
  subjectId: string | null;
  source: ChargeSource;
  description: string | null;
  amountGr: number;
  paidGr: number;
  status: ChargeStatus;
  accrualDate: string;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  version: string;
}

export interface Payment {
  id: string;
  studentId: string;
  amountGr: number;
  receivedOn: string;
  method: PaymentMethod;
  note: string | null;
  allocations: AllocationInput[];
  /** Część zwrócona uczniowi (zwroty przedpłaty). */
  refundedGr: number;
  /** Niewykorzystana część = przedpłata. */
  unallocatedGr: number;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  version: string;
}

export interface Refund {
  id: string;
  studentId: string;
  amountGr: number;
  refundedOn: string;
  method: PaymentMethod;
  note: string | null;
  sources: { paymentId: string; amountGr: number }[];
  voidedAt: string | null;
  createdAt: string;
  version: string;
}

export interface StudentBalance {
  studentId: string;
  /** Suma nieopłaconych części należności. */
  debtGr: number;
  /** Przedpłata: niewykorzystane wpłaty. */
  creditGr: number;
  unpaidCount: number;
  oldestUnpaid: string | null;
}

export interface FinanceSummary {
  from: string;
  to: string;
  /** Przychód naliczony: należności z datą w okresie. */
  accruedGr: number;
  /** Wpływy: wpłaty otrzymane w okresie minus zwroty w okresie. */
  receivedGr: number;
  refundedGr: number;
  /** Stan na dziś (niezależny od okresu). */
  debtGr: number;
  creditGr: number;
  balances: StudentBalance[];
}
