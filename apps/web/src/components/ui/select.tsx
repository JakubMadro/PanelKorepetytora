import { forwardRef, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/** Natywna lista wyboru: najlepsza obsługa na telefonach i czytnikach ekranu. */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, ...props }, ref) {
    return (
      <select
        ref={ref}
        className={cn(
          'min-h-10 w-full rounded-lg border border-border bg-surface px-3 text-[15px] text-fg',
          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
          'aria-invalid:border-danger-fg',
          className,
        )}
        {...props}
      />
    );
  },
);
