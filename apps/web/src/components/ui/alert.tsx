import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const tones = {
  info: 'bg-accent-soft text-accent-text border-accent/30',
  warn: 'bg-warn-bg text-warn-fg border-warn-fg/30',
  danger: 'bg-danger-bg text-danger-fg border-danger-fg/30',
  ok: 'bg-ok-bg text-ok-fg border-ok-fg/30',
} as const;

export function Alert({
  tone = 'info',
  children,
  className,
}: {
  tone?: keyof typeof tones;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('rounded-lg border px-3.5 py-2.5 text-sm', tones[tone], className)}
    >
      {children}
    </div>
  );
}
