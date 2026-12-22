/**
 * Blend explorer charts (spec §5.5):
 * - TernaryChart: RED as a colour heatmap over the composition triangle, with the RED = 1
 *   contour (the boundary of the RED < 1 region), the optimum and the current slider
 *   composition.
 * - BinaryRedChart: RED against volume fraction for two-component blends, with the
 *   RED < 1 intervals shaded and the optimum marked.
 * - EvaporationChart: RED along the legacy evaporation path (experimental).
 */
import { memo, useMemo } from 'react';
import type { Data, Layout, Shape } from 'plotly.js';
import type { HSP } from '@/core';
import { RED_SCALE_MAX, type ChartTokens } from './colors';
import { ThemedPlot } from './Plot';
import { axisStyle, baseLayout, escapeHtml } from './plotUtils';
import { binaryCurve, ternaryContour, ternaryGrid } from './ternary';

interface Common {
  tokens: ChartTokens;
  publication: boolean;
  onGraphDiv?: (gd: HTMLElement) => void;
}

const GRID_N = 50;

export const TernaryChart = memo(function TernaryChart({
  names,
  points,
  target,
  r0,
  optimum,
  current,
  lo,
  hi,
  tokens: t,
  publication,
  onGraphDiv,
}: Common & {
  names: [string, string, string];
  points: [HSP, HSP, HSP];
  target: HSP;
  r0: number;
  optimum: readonly number[];
  current: readonly number[];
  lo: readonly number[];
  hi: readonly number[];
}) {
  const grid = useMemo(
    () => ternaryGrid(points, target, r0, GRID_N, lo, hi),
    [points, target, r0, lo, hi],
  );
  const contour = useMemo(() => ternaryContour(grid, GRID_N, 1), [grid]);
  const data = useMemo<Data[]>(() => {
    const feasible = grid.filter((g) => g.feasible);
    const infeasible = grid.filter((g) => !g.feasible);
    const nodeTrace = (
      nodes: typeof grid,
      opacity: number,
      showscale: boolean,
      name: string,
    ): Data =>
      ({
        type: 'scatterternary',
        mode: 'markers',
        a: nodes.map((g) => g.a),
        b: nodes.map((g) => g.b),
        c: nodes.map((g) => g.c),
        marker: {
          symbol: 'hexagon',
          // wider than the grid step, so the cells join into a continuous map
          size: 11,
          opacity,
          color: nodes.map((g) => Math.min(g.red, RED_SCALE_MAX)),
          colorscale: t.redScale,
          cmin: 0,
          cmax: RED_SCALE_MAX,
          showscale,
          colorbar: showscale
            ? {
                title: { text: 'RED' },
                thickness: 12,
                len: 0.7,
                tickvals: [0, 0.5, 1, 1.5, 2],
                ticktext: ['0', '0.5', '1', '1.5', '≥2'],
              }
            : undefined,
          line: { width: 0 },
        },
        text: nodes.map(
          (g) =>
            `${(g.a * 100).toFixed(0)} / ${(g.b * 100).toFixed(0)} / ${(g.c * 100).toFixed(0)} vol%<br>RED ${g.red.toFixed(3)}`,
        ),
        hovertemplate: '%{text}<extra></extra>',
        name,
        showlegend: false,
      }) as Data;
    const traces: Data[] = [nodeTrace(feasible, 1, true, 'RED')];
    if (infeasible.length)
      traces.push(nodeTrace(infeasible, 0.2, false, 'Outside fraction limits'));
    traces.push({
      type: 'scatterternary',
      mode: 'lines',
      ...contour,
      line: { color: t.ink, width: 2 },
      name: 'RED = 1 boundary',
      hoverinfo: 'skip',
    } as Data);
    traces.push({
      type: 'scatterternary',
      mode: 'markers',
      a: [optimum[0]],
      b: [optimum[1]],
      c: [optimum[2]],
      marker: { symbol: 'star', size: 16, color: t.ink, line: { color: t.surface, width: 1.5 } },
      name: 'Optimum (min Ra)',
      hovertemplate: `Optimum<br>${optimum.map((v) => (v * 100).toFixed(1)).join(' / ')} vol%<extra></extra>`,
    } as Data);
    traces.push({
      type: 'scatterternary',
      mode: 'markers',
      a: [current[0]],
      b: [current[1]],
      c: [current[2]],
      marker: {
        symbol: 'diamond-open',
        size: 14,
        color: t.blend,
        line: { width: 3, color: t.blend },
      },
      name: 'Current (sliders)',
      hovertemplate: `Current<br>${current.map((v) => (v * 100).toFixed(1)).join(' / ')} vol%<extra></extra>`,
    } as Data);
    return traces;
  }, [grid, contour, optimum, current, t]);
  const layout = useMemo<Partial<Layout>>(() => {
    const ax = (title: string) => ({
      title: { text: escapeHtml(title), font: { size: publication ? 15 : 12, color: t.ink } },
      tickformat: '.0%',
      linecolor: t.axis,
      gridcolor: t.grid,
      tickfont: { color: t.inkSecondary, size: publication ? 12 : 10 },
      min: 0,
    });
    return {
      ...baseLayout(t, publication),
      margin: { l: 70, r: 70, t: 48, b: 80 },
      ternary: {
        sum: 1,
        aaxis: ax(names[0]),
        baxis: ax(names[1]),
        caxis: ax(names[2]),
        bgcolor: t.surface,
      },
      legend: {
        orientation: 'h',
        y: -0.18,
        x: 0.5,
        xanchor: 'center',
        font: { color: t.inkSecondary },
      },
      showlegend: true,
    } as Partial<Layout>;
  }, [names, t, publication]);
  return (
    <ThemedPlot
      ariaLabel={`Ternary map of RED over compositions of ${names.join(', ')}. The line is RED = 1; the star is the optimum.`}
      data={data}
      layout={layout}
      publication={publication}
      {...(onGraphDiv ? { onGraphDiv } : {})}
    />
  );
});

export const BinaryRedChart = memo(function BinaryRedChart({
  names,
  points,
  target,
  r0,
  optimum,
  current,
  lo,
  hi,
  tokens: t,
  publication,
  onGraphDiv,
}: Common & {
  names: [string, string];
  points: [HSP, HSP];
  target: HSP;
  r0: number;
  optimum: readonly number[];
  current: readonly number[];
  lo: readonly number[];
  hi: readonly number[];
}) {
  const curve = useMemo(() => binaryCurve(points, target, r0), [points, target, r0]);
  const data = useMemo<Data[]>(() => {
    const at = (x: number) => {
      const i = Math.round(x * (curve.phi1.length - 1));
      return curve.red[i]!;
    };
    return [
      {
        type: 'scatter',
        mode: 'lines',
        x: curve.phi1,
        y: curve.red,
        line: { color: t.red.good, width: 2 },
        name: 'RED',
        hovertemplate: `φ(${escapeHtml(names[0])}) %{x:.3f}<br>RED %{y:.3f}<extra></extra>`,
      },
      {
        type: 'scatter',
        mode: 'markers',
        x: [optimum[0]],
        y: [at(optimum[0]!)],
        marker: { symbol: 'star', size: 15, color: t.ink },
        name: 'Optimum (min Ra)',
      },
      {
        type: 'scatter',
        mode: 'markers',
        x: [current[0]],
        y: [at(current[0]!)],
        marker: {
          symbol: 'diamond-open',
          size: 13,
          color: t.blend,
          line: { width: 3, color: t.blend },
        },
        name: 'Current (sliders)',
      },
    ] as Data[];
  }, [curve, optimum, current, names, t]);
  const layout = useMemo<Partial<Layout>>(() => {
    // feasible φ1 range from bounds: lo1 ≤ φ1 ≤ hi1 and lo2 ≤ 1 − φ1 ≤ hi2
    const fLo = Math.max(lo[0]!, 1 - hi[1]!);
    const fHi = Math.min(hi[0]!, 1 - lo[1]!);
    const shapes: Partial<Shape>[] = curve.inside.map(([x0, x1]) => ({
      type: 'rect',
      x0,
      x1,
      yref: 'paper',
      y0: 0,
      y1: 1,
      fillcolor: t.red.good,
      opacity: 0.1,
      line: { width: 0 },
      layer: 'below',
    }));
    shapes.push({
      type: 'line',
      xref: 'paper',
      x0: 0,
      x1: 1,
      y0: 1,
      y1: 1,
      line: { color: t.ink, width: 1.5 },
    });
    if (fLo > 0)
      shapes.push({
        type: 'rect',
        x0: 0,
        x1: fLo,
        yref: 'paper',
        y0: 0,
        y1: 1,
        fillcolor: t.inkSecondary,
        opacity: 0.12,
        line: { width: 0 },
      });
    if (fHi < 1)
      shapes.push({
        type: 'rect',
        x0: fHi,
        x1: 1,
        yref: 'paper',
        y0: 0,
        y1: 1,
        fillcolor: t.inkSecondary,
        opacity: 0.12,
        line: { width: 0 },
      });
    return {
      ...baseLayout(t, publication),
      margin: { l: 56, r: 16, t: 16, b: 70 },
      xaxis: {
        ...axisStyle(
          t,
          `Volume fraction of ${escapeHtml(names[0])} (rest ${escapeHtml(names[1])})`,
          publication,
        ),
        range: [0, 1],
      },
      yaxis: { ...axisStyle(t, 'RED = Ra / R0', publication), rangemode: 'tozero' },
      shapes: shapes as Layout['shapes'],
      annotations: [
        {
          xref: 'paper',
          x: 1,
          y: 1,
          text: 'RED = 1',
          showarrow: false,
          xanchor: 'right',
          yanchor: 'bottom',
          font: { size: 10, color: t.inkSecondary },
        },
      ],
      legend: { orientation: 'h', y: -0.3, x: 0, font: { color: t.inkSecondary } },
      showlegend: true,
    } as Partial<Layout>;
  }, [curve, names, lo, hi, t, publication]);
  return (
    <ThemedPlot
      ariaLabel={`RED of ${names[0]} / ${names[1]} blends against volume fraction; shaded where RED < 1.`}
      data={data}
      layout={layout}
      publication={publication}
      {...(onGraphDiv ? { onGraphDiv } : {})}
    />
  );
});

export const EvaporationChart = memo(function EvaporationChart({
  path,
  tokens: t,
  publication,
  onGraphDiv,
}: Common & { path: { t: number; red: number }[] }) {
  const data = useMemo<Data[]>(
    () => [
      {
        type: 'scatter',
        mode: 'lines',
        x: path.map((p) => p.t),
        y: path.map((p) => p.red),
        line: { color: t.blend, width: 2 },
        name: 'RED along the evaporation path',
        hovertemplate: 't %{x:.2f}<br>RED %{y:.3f}<extra></extra>',
      },
    ],
    [path, t],
  );
  const layout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout(t, publication),
      margin: { l: 56, r: 16, t: 16, b: 48 },
      xaxis: axisStyle(t, 'Evaporation progress t (0 = wet → 1 = dry)', publication),
      yaxis: { ...axisStyle(t, 'RED', publication), rangemode: 'tozero' },
      shapes: [
        {
          type: 'line',
          xref: 'paper',
          x0: 0,
          x1: 1,
          y0: 1,
          y1: 1,
          line: { color: t.ink, width: 1.5 },
        },
      ],
      showlegend: false,
    }),
    [t, publication],
  );
  return (
    <ThemedPlot
      ariaLabel="RED of the remaining liquid against evaporation progress (legacy first-order model)."
      data={data}
      layout={layout}
      publication={publication}
      {...(onGraphDiv ? { onGraphDiv } : {})}
    />
  );
});
