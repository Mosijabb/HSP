/**
 * Three linked 2-D projections, δD–δP, δD–δH and δP–δH (spec §5.2). The sphere's
 * projection is drawn exactly:
 * - a circle of radius R0 in the "true Ra-scaled" view (δD axis plotted as 2δD);
 * - an ellipse with δD semi-axis R0/2 in the plain view.
 * Axes use equal scaling so the shapes are not distorted. Point colours come from the 3-D
 * RED: a point that falls inside a projected disk can still lie outside the sphere.
 */
import { memo, useMemo } from 'react';
import type { Data, Layout } from 'plotly.js';
import { RED_LABEL, RED_SCALE_MAX, RED_SYMBOL_2D, type ChartTokens } from './colors';
import { axisTitle, PLANES, plotCoords, projectionOutline, type Plane } from './geometry';
import type { GroupStyle, PointDatum, SphereOverlay } from './HansenSpace3D';
import { ThemedPlot } from './Plot';
import { axisStyle, baseLayout, escapeHtml, type PlotEvent } from './plotUtils';

interface Props {
  points: PointDatum[];
  spheres: SphereOverlay[];
  scaled: boolean;
  colorBy: 'red' | 'class' | 'group';
  groups?: GroupStyle[];
  hoveredId: string | null;
  selectedId: string | null;
  tokens: ChartTokens;
  publication: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  onGraphDiv?: (gd: HTMLElement) => void;
}

const PLANE_ORDER: Plane[] = ['DP', 'DH', 'PH'];

function Projections2DImpl(props: Props) {
  const { points, spheres, scaled, tokens: t, publication } = props;

  const data = useMemo(() => {
    const traces: Data[] = [];
    PLANE_ORDER.forEach((plane, pi) => {
      const ax = pi === 0 ? '' : String(pi + 1);
      const xa = `x${ax}`;
      const ya = `y${ax}`;
      const { x: ix, y: iy } = PLANES[plane];
      const first = pi === 0;
      for (const s of spheres) {
        const o = projectionOutline(s.center, s.r0, plane, scaled);
        traces.push({
          type: 'scatter',
          mode: 'lines',
          x: o.x,
          y: o.y,
          xaxis: xa,
          yaxis: ya,
          line: { color: s.color, width: 1.5 },
          fill: 'toself',
          fillcolor: `${s.color}14`,
          name: `${s.name} (R0 ${s.r0.toFixed(2)})`,
          legendgroup: `sphere-${s.name}`,
          showlegend: first,
          hoverinfo: 'skip',
        } as Data);
        const c = plotCoords(s.center, scaled);
        traces.push({
          type: 'scatter',
          mode: 'markers',
          x: [c[ix]],
          y: [c[iy]],
          xaxis: xa,
          yaxis: ya,
          marker: { symbol: 'cross-thin', size: 10, line: { width: 2, color: s.color } },
          legendgroup: `sphere-${s.name}`,
          showlegend: false,
          hovertemplate: `<b>${escapeHtml(s.name)}</b> centre<extra></extra>`,
        } as Data);
      }
      const add = (
        pts: PointDatum[],
        name: string,
        marker: Record<string, unknown>,
        group: string,
      ) => {
        if (!pts.length) return;
        const c = pts.map((p) => plotCoords(p.hsp, scaled));
        traces.push({
          type: 'scatter',
          mode: 'markers',
          x: c.map((v) => v[ix]),
          y: c.map((v) => v[iy]),
          xaxis: xa,
          yaxis: ya,
          customdata: pts.map((p) => p.id),
          text: pts.map(
            (p) =>
              `<b>${escapeHtml(p.name)}</b><br>δD ${p.hsp[0].toFixed(1)} · δP ${p.hsp[1].toFixed(1)} · δH ${p.hsp[2].toFixed(1)}<br>Ra ${p.ra.toFixed(2)}${p.red !== undefined ? ` · RED ${p.red.toFixed(3)}` : ''}`,
          ),
          hovertemplate: '%{text}<extra></extra>',
          marker: { size: 7, line: { width: 1, color: t.surface }, ...marker },
          name,
          legendgroup: group,
          showlegend: first,
        } as Data);
      };
      if (props.colorBy === 'red') {
        add(
          points,
          'Solvents (colour = RED)',
          {
            color: points.map((p) => Math.min(p.red ?? 0, RED_SCALE_MAX)),
            colorscale: t.redScale,
            cmin: 0,
            cmax: RED_SCALE_MAX,
            symbol: points.map((p) => RED_SYMBOL_2D[p.cls ?? 'poor']),
            showscale: first,
            colorbar: first
              ? {
                  title: { text: 'RED' },
                  thickness: 10,
                  len: 0.8,
                  tickvals: [0, 1, 2],
                  ticktext: ['0', '1', '≥2'],
                }
              : undefined,
          },
          'red',
        );
      } else if (props.colorBy === 'group' && props.groups) {
        for (const g of props.groups)
          add(
            points.filter((p) => p.group === g.key),
            g.label,
            { color: g.color },
            g.key,
          );
      } else {
        for (const cls of ['poor', 'borderline', 'good'] as const) {
          add(
            points.filter((p) => (p.cls ?? 'poor') === cls),
            RED_LABEL[cls],
            { color: t.red[cls], symbol: RED_SYMBOL_2D[cls], opacity: cls === 'poor' ? 0.7 : 1 },
            cls,
          );
        }
      }
      // highlight
      const ids = [props.selectedId, props.hoveredId].filter((v): v is string => !!v);
      const hl = ids
        .map((id) => points.find((p) => p.id === id))
        .filter((p): p is PointDatum => !!p);
      if (hl.length) {
        const c = hl.map((p) => plotCoords(p.hsp, scaled));
        traces.push({
          type: 'scatter',
          mode: 'markers+text',
          x: c.map((v) => v[ix]),
          y: c.map((v) => v[iy]),
          xaxis: xa,
          yaxis: ya,
          text: hl.map((p) => escapeHtml(p.name)),
          textposition: 'top center',
          textfont: { color: t.ink, size: publication ? 13 : 11 },
          marker: { size: 16, color: 'rgba(0,0,0,0)', line: { width: 2.5, color: t.highlight } },
          hoverinfo: 'skip',
          showlegend: false,
        } as Data);
      }
    });
    return traces;
  }, [
    points,
    spheres,
    scaled,
    props.colorBy,
    props.groups,
    props.hoveredId,
    props.selectedId,
    t,
    publication,
  ]);

  const layout = useMemo<Partial<Layout>>(() => {
    const l: Partial<Layout> & Record<string, unknown> = {
      ...baseLayout(t, publication),
      grid: { rows: 1, columns: 3, pattern: 'independent', xgap: 0.12 },
      margin: { l: 56, r: 16, t: 28, b: 52 },
      showlegend: true,
      legend: {
        orientation: 'h',
        y: -0.22,
        x: 0,
        font: { color: t.inkSecondary, size: publication ? 14 : 11 },
      },
      uirevision: `proj-${scaled}`,
    };
    PLANE_ORDER.forEach((plane, pi) => {
      const ax = pi === 0 ? '' : String(pi + 1);
      const { x: ix, y: iy } = PLANES[plane];
      l[`xaxis${ax}`] = { ...axisStyle(t, axisTitle(ix, scaled), publication) };
      l[`yaxis${ax}`] = {
        ...axisStyle(t, axisTitle(iy, scaled), publication),
        scaleanchor: `x${ax}`,
        scaleratio: 1,
      };
    });
    return l;
  }, [t, publication, scaled]);

  return (
    <ThemedPlot
      ariaLabel="Three 2-D projections of Hansen space (δD–δP, δD–δH, δP–δH) with the projected solubility sphere."
      data={data}
      layout={layout}
      publication={publication}
      onGraphDiv={props.onGraphDiv}
      onHover={(e: PlotEvent) => {
        const id = e.points[0]?.customdata;
        if (typeof id === 'string') props.onHover?.(id);
      }}
      onUnhover={() => props.onHover?.(null)}
      onClick={(e: PlotEvent) => {
        const id = e.points[0]?.customdata;
        if (typeof id === 'string') props.onSelect?.(id);
      }}
    />
  );
}

export const Projections2D = memo(Projections2DImpl);
