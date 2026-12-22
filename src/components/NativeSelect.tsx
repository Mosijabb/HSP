import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

interface Props extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  children: ReactNode;
}

/** Styled native <select>: keyboard-accessible and screen-reader-friendly by default. */
export function NativeSelect({ label, className, children, id, ...rest }: Props) {
  const auto = useId();
  const sid = id ?? auto;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {label ? (
        <label htmlFor={sid} className="text-xs font-medium text-muted-foreground">
          {label}
        </label>
      ) : null}
      <select
        id={sid}
        className={cn(
          'h-8 w-full min-w-0 rounded-md border border-input bg-card px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
    </div>
  );
}
