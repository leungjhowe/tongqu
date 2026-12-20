import * as React from 'react';
import { cn } from '../lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
  hint?: string;
  block?: boolean;
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, block = true, id, ...props }, ref) => {
    const reactId = React.useId();
    const inputId = id ?? reactId;
    const describedBy = error || hint ? `${inputId}-desc` : undefined;

    return (
      <div className={cn('flex flex-col gap-1.5', block && 'w-full')}>
        {label && (
          <label
            htmlFor={inputId}
            className="text-caption font-medium text-foreground select-none"
          >
            {label}
          </label>
        )}
        <input
          id={inputId}
          ref={ref}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'ui-input',
            error && 'border-destructive',
            className,
          )}
          {...props}
        />
        {(error || hint) && (
          <span
            id={describedBy}
            role={error ? "alert" : undefined}
            className={cn(
              'text-caption',
              error ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {error || hint}
          </span>
        )}
      </div>
    );
  },
);
Input.displayName = 'Input';