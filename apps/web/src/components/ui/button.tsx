import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg border-accent hover:bg-accent-hover hover:border-accent-hover',
  secondary: 'bg-surface text-fg border-border hover:bg-surface-2',
  ghost: 'bg-transparent border-transparent text-muted-2 hover:bg-surface-2 hover:text-fg',
  danger: 'bg-surface text-danger-fg border-border hover:bg-danger-bg',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md';
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg border font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:pointer-events-none disabled:opacity-50',
        size === 'md' ? 'min-h-10 px-3.5 text-sm' : 'min-h-8 px-2.5 text-[13px]',
        variants[variant],
        className,
      )}
      {...props}
    />
  );
});
