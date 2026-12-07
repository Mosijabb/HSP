/**
 * RED bar chart for the top-N solvents (spec §5.4), with a reference line at RED = 1.
 * Bars are coloured by class; the class name is also in the legend, and the exact values
 * are in the ranking table.
 */
import { memo, useMemo } from 'react';
import type { Data, Layout } from 'plotly.js';
import { RED_LABEL, type ChartTokens } from './colors';
import type { PointDatum } from './HansenSpace3D';
import { ThemedPlot } from './Plot';
import { axisStyle, baseLayout, escapeHtml, type PlotEvent } from './plotUtils';

interface Props {
  points: PointDatum[]; // already sorted by RED ascending
  topN: number;
  hoveredId: string | null;
  selectedId: string | null;
  tokens: ChartTokens;
  publication: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  onGraphDiv?: (gd: HTMLElement) => void;
}

function RedBarChartImpl({ points, topN, tokens: t, publication, ...p }: Props) {
  const top = useMemo(
    () => points.filter((x) => x.red !== undefined).slice(0, topN),
    [points, topN],
  );
  const data = useMemo<Data[]>(() => {
    const traces: Data[] = [];
    for (const cls of ['good', 'borderline', 'poor'] as const) {
      const pts = top.filter((x) => x.cls === cls);
      if (!pts.length) continue;
      traces.push({
        type: 'bar',
        orientation: 'h',
        x: pts.map((x) => x.red),
        y: pts.map((x) => x.name),
        customdata: pts.map((x) => x.id),
        text: pts.map((x) => x.red!.toFixed(2)),
        textposition: 'outside',
        cliponaxis: false,
        textfont: { color: t.inkSecondary, size: publication ? 13 : 10 },
        hovertemplate: pts.map(
          (x) =>
            `<b>${escapeHtml(x.name)}</b><br>RED ${x.red!.toFixed(3)} · Ra ${x.ra.toFixed(2)}<extra></extra>`,
        ),
        marker: {
          color: t.red[cls],
          line: {
            color: pts.map((x) =>
              x.id === p.selectedId || x.id === p.hoveredId ? t.highlight : t.surface,
            ),
            width: pts.map((x) => (x.id === p.selectedId || x.id === p.hoveredId ? 2 : 1)),
          },
        },
        name: RED_LABEL[cls],
      } as Data);
    }
    return traces;
  }, [top, t, publication, p.selectedId, p.hoveredId]);

  const layout = useMemo<Partial<Layout>>(() => {
    const maxRed = Math.max(1.2, ...top.map((x) => x.red ?? 0)) * 1.12;
    return {
      ...baseLayout(t, publication),
      barmode: 'overlay',
      bargap: 0.25,
      margin: { l: 8, r: 28, t: 22, b: 44 },
      xaxis: { ...axisStyle(t, 'RED = Ra / R0', publication), range: [0, maxRed] },
      yaxis: {
        ...axisStyle(t, '', publication),
        automargin: true,
        categoryorder: 'array',
        categoryarray: top.map((x) => x.name).reverse(),
        showgrid: false,
        ticks: '',
      },
      shapes: [
        {
          type: 'line',
          x0: 1,
          x1: 1,
          yref: 'paper',
          y0: 0,
          y1: 1,
          line: { color: t.ink, width: 1.5 },
        },
      ],
      annotations: [
        {
          x: 1,
          y: 1.0,
          yref: 'paper',
          text: 'RED = 1',
          showarrow: false,
          xanchor: 'left',
          yanchor: 'bottom',
          font: { size: 10, color: t.inkSecondary },
        },
      ],
      legend: { orientation: 'h', y: -0.16, x: 0, font: { color: t.inkSecondary } },
      showlegend: true,
    } as Partial<Layout>;
  }, [t, publication, top]);

  return (
    <ThemedPlot
      ariaLabel={`Bar chart of RED for the ${top.length} best solvents; the line marks RED = 1.`}
      data={data}
      layout={layout}
      publication={publication}
      onGraphDiv={p.onGraphDiv}
      onHover={(e: PlotEvent) => {
        const id = e.points[0]?.customdata;
        if (typeof id === 'string') p.onHover?.(id);
      }}
      onUnhover={() => p.onHover?.(null)}
      onClick={(e: PlotEvent) => {
        const id = e.points[0]?.customdata;
        if (typeof id === 'string') p.onSelect?.(id);
      }}
    />
  );
}

export const RedBarChart = memo(RedBarChartImpl);
