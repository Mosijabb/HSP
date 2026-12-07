import { useState, type ReactNode } from 'react';
import { Download, FileImage } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { exportChart } from '@/charts/plotUtils';
import { cn } from '@/lib/utils';

interface Props {
  title: string;
  subtitle?: ReactNode;
  /** Base filename for exports (no extension). */
  filename: string;
  children: (onGraphDiv: (gd: HTMLElement) => void) => ReactNode;
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
}

/** Card frame for a chart, with PNG (2×) and SVG export buttons. */
export function ChartCard({
  title,
  subtitle,
  filename,
  children,
  actions,
  className,
  bodyClassName,
}: Props) {
  const [gd, setGd] = useState<HTMLElement | null>(null);
  const doExport = async (format: 'png' | 'svg') => {
    if (!gd) return;
    try {
      await exportChart(gd, format, filename);
    } catch (e) {
      toast.error(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  return (
    <section
      className={cn('flex min-w-0 flex-col rounded-lg border bg-card', className)}
      aria-label={title}
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2 chrome">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{title}</h2>
          {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        {actions}
        <Button
          variant="ghost"
          size="sm"
          disabled={!gd}
          onClick={() => doExport('png')}
          title="Export PNG (2× resolution)"
        >
          <FileImage className="size-4" aria-hidden /> PNG
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!gd}
          onClick={() => doExport('svg')}
          title="Export SVG"
        >
          <Download className="size-4" aria-hidden /> SVG
        </Button>
      </header>
      <div className={cn('min-h-0 flex-1 p-1', bodyClassName)}>{children(setGd)}</div>
    </section>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children ? <div className="max-w-md text-sm text-muted-foreground">{children}</div> : null}
      {action}
    </div>
  );
}
