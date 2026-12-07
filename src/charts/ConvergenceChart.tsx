/** Convergence trace of the sphere fit: best objective per DE generation, then the polish. */
import { memo, useMemo } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { ChartTokens } from './colors';
import { ThemedPlot } from './Plot';
import { axisStyle, baseLayout } from './plotUtils';

interface Props {
  trace: readonly { step: number; value: number; phase: 'DE' | 'NM' }[];
  yLabel: string;
  tokens: ChartTokens;
  publication: boolean;
  onGraphDiv?: (gd: HTMLElement) => void;
}

function ConvergenceChartImpl({ trace, yLabel, tokens: t, publication, onGraphDiv }: Props) {
  const data = useMemo<Data[]>(() => {
    const de = trace.filter((p) => p.phase === 'DE');
    const nm = trace.filter((p) => p.phase === 'NM');
    return [
      {
        type: 'scatter',
        mode: 'lines',
        x: de.map((p) => p.step),
        y: de.map((p) => p.value),
        line: { color: t.red.good, width: 2, shape: 'hv' },
        name: 'Differential evolution (best)',
        hovertemplate: 'Generation %{x}<br>%{y:.6f}<extra></extra>',
      },
      {
        type: 'scatter',
        mode: 'markers',
        x: nm.map((p) => p.step),
        y: nm.map((p) => p.value),
        marker: { color: t.ink, size: 9, symbol: 'diamond' },
        name: 'After Nelder–Mead polish',
        hovertemplate: 'Final %{y:.6f}<extra></extra>',
      },
    ] as Data[];
  }, [trace, t]);
  const layout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout(t, publication),
      margin: { l: 64, r: 16, t: 12, b: 48 },
      xaxis: axisStyle(t, 'Generation', publication),
      yaxis: { ...axisStyle(t, yLabel, publication), tickformat: '.4f' },
      legend: { orientation: 'h', y: -0.25, x: 0, font: { color: t.inkSecondary } },
      showlegend: true,
    }),
    [t, publication, yLabel],
  );
  return (
    <ThemedPlot
      ariaLabel={`Fit convergence: ${yLabel} against differential evolution generation.`}
      data={data}
      layout={layout}
      publication={publication}
      {...(onGraphDiv ? { onGraphDiv } : {})}
    />
  );
}

export const ConvergenceChart = memo(ConvergenceChartImpl);
