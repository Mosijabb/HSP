import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Download, FileImage, Maximize2, Minimize2 } from 'lucide-react';
import { toast } from 'sonner';
import { IconButton } from '@/components/IconButton';
import { exportChart } from '@/charts/plotUtils';
import { cn } from '@/lib/utils';

interface Props {
  title: string;
  subtitle?: ReactNode;
  /** Base filename for exports (no extension). */
  filename: string;
  children: (onGraphDiv: (gd: HTMLElement) => void) => ReactNode;
  /** Extra header content. */
  actions?: ReactNode;
  /** Controls that need the rendered chart (e.g. 3-D camera presets), floated over it. */
  controls?: (gd: HTMLElement | null) => ReactNode;
  /** Small icon shown before the title. */
  icon?: ReactNode;
  /** Offer a full-screen button. */
  expandable?: boolean;
  className?: string;
  bodyClassName?: string;
}

function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [ref]);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen().catch(() => undefined);
  };
  const supported = typeof document !== 'undefined' && document.fullscreenEnabled;
  return { full, toggle, supported };
}

/** Card frame for a chart, with PNG (2×) and SVG export and optional full screen. */
export function ChartCard({
  title,
  subtitle,
  filename,
  children,
  actions,
  controls,
  icon,
  expandable,
  className,
  bodyClassName,
}: Props) {
  const [gd, setGd] = useState<HTMLElement | null>(null);
  const ref = useRef<HTMLElement>(null);
  const fs = useFullscreen(ref);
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
      ref={ref}
      className={cn('chart-card panel flex min-w-0 flex-col overflow-hidden', className)}
      aria-label={title}
    >
      <header className="chrome flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5">
        {icon ? (
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground [&_svg]:size-4"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold tracking-tight">{title}</h2>
          {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        {actions}
        <div
          role="group"
          aria-label={`${title}: export`}
          className="flex items-center gap-0.5 rounded-lg border bg-muted/50 p-0.5"
        >
          <IconButton
            label="Export PNG (2× resolution)"
            disabled={!gd}
            onClick={() => doExport('png')}
          >
            <FileImage aria-hidden />
          </IconButton>
          <IconButton label="Export SVG" disabled={!gd} onClick={() => doExport('svg')}>
            <Download aria-hidden />
          </IconButton>
          {expandable && fs.supported ? (
            <IconButton
              label={fs.full ? 'Exit full screen' : 'Full screen'}
              aria-pressed={fs.full}
              onClick={fs.toggle}
            >
              {fs.full ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            </IconButton>
          ) : null}
        </div>
      </header>
      <div className={cn('chart-body relative min-h-0 p-1', bodyClassName)}>
        {children(setGd)}
        {controls ? (
          <div className="chrome absolute right-3 bottom-3 z-10">{controls(gd)}</div>
        ) : null}
      </div>
    </section>
  );
}

export function EmptyState({
  title,
  children,
  action,
  icon,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-6 text-center">
      {icon ? (
        <span
          aria-hidden
          className="mb-1 grid size-10 place-items-center rounded-full bg-accent text-accent-foreground [&_svg]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <p className="text-sm font-semibold">{title}</p>
      {children ? <div className="max-w-md text-sm text-muted-foreground">{children}</div> : null}
      {action}
    </div>
  );
}
