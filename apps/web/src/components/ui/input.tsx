import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          'min-h-10 w-full rounded-lg border border-border bg-surface px-3 text-[15px] text-fg',
          'placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
          'aria-invalid:border-danger-fg',
          className,
        )}
        {...props}
      />
    );
  },
);
