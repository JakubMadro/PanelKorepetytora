import type { Payment } from '@panel/contracts';
import { useTranslation } from 'react-i18next';
import { SidePanel } from '@/components/ui/dialog';
import type { VoidKind } from './api';
import { ChargeForm, PaymentForm, ReallocateForm, RefundForm, VoidForm } from './forms';

export type FinancePanelState =
  | { kind: 'pay'; studentId?: string }
  | { kind: 'charge'; studentId?: string }
  | { kind: 'refund'; studentId: string; creditGr: number }
  | { kind: 'realloc'; payment: Payment }
  | { kind: 'void'; voidKind: VoidKind; item: { id: string; version: string } }
  | null;

const TITLES = {
  pay: 'finance.newPayment',
  charge: 'finance.newCharge',
  refund: 'finance.newRefund',
  realloc: 'finance.realloc',
  void: 'finance.voidTitle',
} as const;

/** Wszystkie formularze finansów w jednym panelu bocznym (docs/ETAP2, zasada 4). */
export function FinancePanel({
  state,
  onClose,
  onDone,
}: {
  state: FinancePanelState;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const done = (message: string) => {
    onClose();
    onDone(message);
  };
  return (
    <SidePanel
      open={state !== null}
      onOpenChange={(open) => !open && onClose()}
      title={state ? t(TITLES[state.kind]) : ''}
      wide={state?.kind === 'pay' || state?.kind === 'realloc'}
    >
      {state?.kind === 'pay' && <PaymentForm studentId={state.studentId ?? ''} onDone={done} />}
      {state?.kind === 'charge' && <ChargeForm studentId={state.studentId ?? ''} onDone={done} />}
      {state?.kind === 'refund' && (
        <RefundForm studentId={state.studentId} creditGr={state.creditGr} onDone={done} />
      )}
      {state?.kind === 'realloc' && <ReallocateForm payment={state.payment} onDone={done} />}
      {state?.kind === 'void' && <VoidForm kind={state.voidKind} item={state.item} onDone={done} />}
    </SidePanel>
  );
}
