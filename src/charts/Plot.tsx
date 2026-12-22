/**
 * Lazy-loaded Plotly wrapper with consistent theming. Export helpers live in plotUtils.ts.
 * Uses react-plotly.js/factory with the cartesian Plotly bundle (docs/DECISIONS.md E3).
 */
import { lazy, Suspense, useCallback, useRef, type ComponentType, type CSSProperties } from 'react';
import type { Config, Data, Layout } from 'plotly.js';
import { registerPlotly, type PlotEvent } from './plotUtils';

interface PlotProps {
  data: Data[];
  layout: Partial<Layout>;
  config?: Partial<Config>;
  style?: CSSProperties;
  className?: string;
  useResizeHandler?: boolean;
  onInitialized?: (figure: unknown, gd: HTMLElement) => void;
  onUpdate?: (figure: unknown, gd: HTMLElement) => void;
  onClick?: (e: PlotEvent) => void;
  onHover?: (e: PlotEvent) => void;
  onUnhover?: (e: PlotEvent) => void;
}

const LazyPlot = lazy(async () => {
  const [{ default: createPlotlyComponent }, P] = await Promise.all([
    import('react-plotly.js/factory'),
    import('plotly.js-cartesian-dist-min'),
  ]);
  registerPlotly(P.default);
  return { default: createPlotlyComponent(P.default) as unknown as ComponentType<PlotProps> };
});

interface ThemedPlotProps extends PlotProps {
  publication: boolean;
  /** Called with the graph div once rendered (for export). */
  onGraphDiv?: (gd: HTMLElement) => void;
  ariaLabel: string;
}

export function ThemedPlot({
  publication,
  onGraphDiv,
  ariaLabel,
  config,
  style,
  ...rest
}: ThemedPlotProps) {
  const last = useRef<HTMLElement | null>(null);
  const capture = useCallback(
    (_f: unknown, gd: HTMLElement) => {
      if (last.current !== gd) {
        last.current = gd;
        onGraphDiv?.(gd);
      }
    },
    [onGraphDiv],
  );
  return (
    <div role="figure" aria-label={ariaLabel} className="h-full w-full">
      <Suspense
        fallback={
          <div className="grid h-full place-items-center text-sm text-muted-foreground">
            Loading chart…
          </div>
        }
      >
        <LazyPlot
          {...rest}
          style={{ width: '100%', height: '100%', ...style }}
          useResizeHandler
          onInitialized={capture}
          onUpdate={capture}
          config={{
            displaylogo: false,
            responsive: true,
            displayModeBar: publication ? false : 'hover',
            modeBarButtonsToRemove: ['toImage', 'lasso2d', 'select2d'],
            ...config,
          }}
        />
      </Suspense>
    </div>
  );
}
