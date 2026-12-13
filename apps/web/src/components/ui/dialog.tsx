import * as RD from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/** Panel boczny (desktop) / arkusz od dołu (telefon), zgodnie z docs/ETAP2 (zasada 4). */
export function SidePanel({
  open,
  onOpenChange,
  title,
  description,
  wide = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Szerszy panel dla dłuższych formularzy (np. uczeń). */
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <RD.Content
          className={cn(
            'fixed z-50 flex flex-col gap-4 overflow-y-auto bg-surface p-6 shadow-xl inset-x-0 bottom-0 max-h-[90vh] rounded-t-2xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:rounded-none md:border-l md:border-border',
            wide ? 'md:w-[600px]' : 'md:w-[420px]',
          )}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <div className="flex items-start justify-between gap-3">
            <RD.Title className="m-0 text-lg font-semibold">{title}</RD.Title>
            <RD.Close
              className="inline-flex size-9 items-center justify-center rounded-lg border border-border text-muted-2 hover:bg-surface-2"
              aria-label={t('common.close')}
            >
              <X size={16} aria-hidden />
            </RD.Close>
          </div>
          {description && (
            <RD.Description className="m-0 text-sm text-muted">{description}</RD.Description>
          )}
          {children}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
