import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** KPI tile: small label, prominent value, one line of context and an optional meter. */
export function StatTile({
  label,
  value,
  sub,
  icon,
  meter,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  /** 0–1 fill of a thin meter under the value. */
  meter?: number;
  className?: string;
}) {
  return (
    <div className={cn('panel flex min-w-0 flex-col gap-1 px-4 py-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow truncate">{label}</p>
        {icon ? (
          <span aria-hidden className="text-muted-foreground [&_svg]:size-4">
            {icon}
          </span>
        ) : null}
      </div>
      <div className="truncate text-xl font-semibold tracking-tight tabular-nums">{value}</div>
      {meter !== undefined ? (
        <div aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${Math.round(Math.min(1, Math.max(0, meter)) * 100)}%` }}
          />
        </div>
      ) : null}
      {sub ? <div className="truncate text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}
