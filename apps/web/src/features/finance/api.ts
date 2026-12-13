import type {
  AllocationInput,
  Charge,
  CreateChargeRequest,
  CreatePaymentRequest,
  CreateRefundRequest,
  FinanceSummary,
  Payment,
  Refund,
} from '@panel/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface FinanceFilter {
  from?: string | undefined;
  to?: string | undefined;
  studentId?: string | undefined;
}

const qs = (f: FinanceFilter) => {
  const p = new URLSearchParams();
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.studentId) p.set('studentId', f.studentId);
  const s = p.toString();
  return s ? `?${s}` : '';
};

const keys = {
  all: ['finance'] as const,
  summary: (from: string, to: string) => ['finance', 'summary', from, to] as const,
  charges: (f: FinanceFilter) => ['finance', 'charges', f.from, f.to, f.studentId] as const,
  payments: (f: FinanceFilter) => ['finance', 'payments', f.from, f.to, f.studentId] as const,
};

export function useFinanceSummary(from: string, to: string) {
  return useQuery({
    queryKey: keys.summary(from, to),
    placeholderData: keepPreviousData,
    queryFn: () => api<FinanceSummary>('GET', `finance/summary${qs({ from, to })}`),
  });
}

export function useCharges(f: FinanceFilter, enabled = true) {
  return useQuery({
    queryKey: keys.charges(f),
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () => (await api<{ charges: Charge[] }>('GET', `charges${qs(f)}`)).charges,
  });
}

export function usePayments(f: FinanceFilter) {
  return useQuery({
    queryKey: keys.payments(f),
    placeholderData: keepPreviousData,
    queryFn: () => api<{ payments: Payment[]; refunds: Refund[] }>('GET', `payments${qs(f)}`),
  });
}

/** Każda zmiana rozliczeń odświeża finanse i kalendarz (status opłacenia zajęć). */
function useFinanceMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
}

export const useCreatePayment = () =>
  useFinanceMutation(
    async (req: CreatePaymentRequest) =>
      (await api<{ payment: Payment }>('POST', 'payments', req)).payment,
  );

export const useSetAllocations = () =>
  useFinanceMutation(
    async ({ payment, allocations }: { payment: Payment; allocations: AllocationInput[] }) =>
      (
        await api<{ payment: Payment }>('POST', `payments/${payment.id}/allocations`, {
          version: payment.version,
          allocations,
        })
      ).payment,
  );

type Voidable = { id: string; version: string };
export type VoidKind = 'payments' | 'refunds' | 'charges';

export const useVoid = () =>
  useFinanceMutation(({ kind, item, reason }: { kind: VoidKind; item: Voidable; reason: string }) =>
    api<unknown>('POST', `${kind}/${item.id}/void`, { version: item.version, reason }),
  );

export const useCreateRefund = () =>
  useFinanceMutation(
    async (req: CreateRefundRequest) =>
      (await api<{ refund: Refund }>('POST', 'refunds', req)).refund,
  );

export const useCreateCharge = () =>
  useFinanceMutation(
    async (req: CreateChargeRequest) =>
      (await api<{ charge: Charge }>('POST', 'charges', req)).charge,
  );
