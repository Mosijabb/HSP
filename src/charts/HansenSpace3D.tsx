/**
 * 3-D Hansen space (spec §5.1). Solvents are points coloured by RED (continuous, with a
 * diverging scale centred at RED = 1) or by class (good/borderline/poor, also encoded by
 * symbol). The solubility sphere is a semi-transparent mesh: a true sphere in Ra-scaled
 * axes (2δD), an ellipsoid with δD semi-axis R0/2 in plain axes. Optional overlays:
 * blends with tie-lines to their components, and several material spheres (compare mode).
 */
import { memo, useMemo } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { BlendResult, HSP, REDClass, Sphere } from '@/core';
import { RED_LABEL, RED_SCALE_MAX, RED_SYMBOL_3D, type ChartTokens } from './colors';
import { axisTitle, plotCoords, sphereMesh, sphereRings } from './geometry';
import { ThemedPlot } from './Plot';
import { baseLayout, escapeHtml, type PlotEvent } from './plotUtils';

export interface PointDatum {
  id: string;
  name: string;
  hsp: HSP;
  ra: number;
  red?: number;
  cls?: REDClass;
  /** Compare-mode membership label. */
  group?: string;
}

export interface SphereOverlay extends Sphere {
  name: string;
  color: string;
}

export interface GroupStyle {
  key: string;
  label: string;
  color: string;
}

interface Props {
  points: PointDatum[];
  spheres: SphereOverlay[];
  scaled: boolean;
  colorBy: 'red' | 'class' | 'group';
  groups?: GroupStyle[];
  sphereOpacity: number;
  showLabels: boolean;
  blends?: BlendResult[];
  hoveredId: string | null;
  selectedId: string | null;
  tokens: ChartTokens;
  publication: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  onGraphDiv?: (gd: HTMLElement) => void;
  /** Legend labels per class (e.g. test scores on the Fit page). */
  classLabels?: Record<REDClass, string>;
  /** Points to mark with a ring, e.g. misclassified solvents. */
  ringIds?: string[];
  ringLabel?: string;
}

const fmt = (v: number) => v.toFixed(2);

function hoverText(p: PointDatum): string {
  const red = p.red === undefined ? '' : `<br>RED ${p.red.toFixed(3)}`;
  return `<b>${escapeHtml(p.name)}</b><br>δD ${fmt(p.hsp[0])} · δP ${fmt(p.hsp[1])} · δH ${fmt(p.hsp[2])}<br>Ra ${p.ra.toFixed(2)} MPa½${red}`;
}

function pointTrace(
  pts: PointDatum[],
  scaled: boolean,
  extra: Partial<Data> & Record<string, unknown>,
): Data {
  const c = pts.map((p) => plotCoords(p.hsp, scaled));
  return {
    type: 'scatter3d',
    mode: 'markers',
    x: c.map((v) => v[0]),
    y: c.map((v) => v[1]),
    z: c.map((v) => v[2]),
    customdata: pts.map((p) => p.id),
    text: pts.map(hoverText),
    hovertemplate: '%{text}<extra></extra>',
    ...extra,
  } as Data;
}

function HansenSpace3DImpl(props: Props) {
  const { points, spheres, scaled, colorBy, tokens: t, publication } = props;

  const staticTraces = useMemo(() => {
    const traces: Data[] = [];
    // spheres
    spheres.forEach((s) => {
      const m = sphereMesh(s.center, s.r0, scaled);
      traces.push({
        type: 'mesh3d',
        ...m,
        color: s.color,
        opacity: props.sphereOpacity,
        hoverinfo: 'skip',
        name: `${s.name} sphere`,
        showlegend: false,
        flatshading: false,
        lighting: { ambient: 0.85, diffuse: 0.3, specular: 0.05 },
      } as Data);
      const r = sphereRings(s.center, s.r0, scaled);
      traces.push({
        type: 'scatter3d',
        mode: 'lines',
        ...r,
        line: { color: s.color, width: 2 },
        hoverinfo: 'skip',
        name: `${s.name} (R0 ${s.r0.toFixed(2)})`,
        showlegend: true,
      } as Data);
      const cc = plotCoords(s.center, scaled);
      traces.push({
        type: 'scatter3d',
        mode: 'markers',
        x: [cc[0]],
        y: [cc[1]],
        z: [cc[2]],
        marker: { symbol: 'cross', size: 7, color: s.color },
        name: `${s.name} centre`,
        showlegend: false,
        hovertemplate: `<b>${escapeHtml(s.name)}</b> centre<br>δD ${fmt(s.center[0])} · δP ${fmt(s.center[1])} · δH ${fmt(s.center[2])}<br>R0 ${s.r0.toFixed(2)}<extra></extra>`,
      } as Data);
    });

    // solvent points
    if (colorBy === 'red') {
      traces.push(
        pointTrace(points, scaled, {
          name: 'Solvents (RED)',
          showlegend: false,
          marker: {
            size: points.map((p) => (p.cls === 'poor' ? 3 : 4.5)),
            color: points.map((p) => Math.min(p.red ?? 0, RED_SCALE_MAX)),
            colorscale: t.redScale,
            cmin: 0,
            cmax: RED_SCALE_MAX,
            symbol: points.map((p) => RED_SYMBOL_3D[p.cls ?? 'poor']),
            colorbar: {
              title: { text: 'RED', side: 'right' },
              thickness: 12,
              len: 0.6,
              tickvals: [0, 0.5, 1, 1.5, 2],
              ticktext: ['0', '0.5', '1', '1.5', '≥2'],
              tickfont: { color: t.inkSecondary },
            },
          },
        }),
      );
    } else if (colorBy === 'group' && props.groups) {
      for (const g of props.groups) {
        const pts = points.filter((p) => p.group === g.key);
        if (!pts.length) continue;
        traces.push(
          pointTrace(pts, scaled, {
            name: `${g.label} (${pts.length})`,
            marker: { size: 5, color: g.color },
          }),
        );
      }
    } else {
      for (const cls of ['good', 'borderline', 'poor'] as const) {
        const pts = points.filter((p) => (p.cls ?? 'poor') === cls);
        if (!pts.length) continue;
        traces.push(
          pointTrace(pts, scaled, {
            name: `${(props.classLabels ?? RED_LABEL)[cls]} (${pts.length})`,
            marker: {
              size: cls === 'poor' ? 3 : 4.5,
              color: t.red[cls],
              symbol: RED_SYMBOL_3D[cls],
              opacity: cls === 'poor' ? 0.8 : 1,
            },
          }),
        );
      }
    }

    // selective labels: good solvents when there are few of them
    const good = points.filter((p) => p.cls === 'good');
    if (props.showLabels && good.length > 0 && good.length <= 15) {
      const c = good.map((p) => plotCoords(p.hsp, scaled));
      traces.push({
        type: 'scatter3d',
        mode: 'text',
        x: c.map((v) => v[0]),
        y: c.map((v) => v[1]),
        z: c.map((v) => v[2]),
        text: good.map((p) => escapeHtml(p.name)),
        textposition: 'top center',
        textfont: { size: publication ? 12 : 10, color: t.inkSecondary },
        hoverinfo: 'skip',
        showlegend: false,
      } as Data);
    }

    // blends with tie-lines to their components
    if (props.blends?.length) {
      const bc = props.blends.map((b) => plotCoords(b.hsp, scaled));
      const lx: number[] = [];
      const ly: number[] = [];
      const lz: number[] = [];
      props.blends.forEach((b, i) => {
        for (const comp of b.components) {
          const cc = plotCoords(comp.hsp, scaled);
          lx.push(bc[i]![0], cc[0], Number.NaN);
          ly.push(bc[i]![1], cc[1], Number.NaN);
          lz.push(bc[i]![2], cc[2], Number.NaN);
        }
      });
      traces.push({
        type: 'scatter3d',
        mode: 'lines',
        x: lx,
        y: ly,
        z: lz,
        line: { color: t.blend, width: 2 },
        opacity: 0.5,
        hoverinfo: 'skip',
        name: 'Tie-lines',
        showlegend: false,
      } as Data);
      traces.push({
        type: 'scatter3d',
        mode: 'markers',
        x: bc.map((v) => v[0]),
        y: bc.map((v) => v[1]),
        z: bc.map((v) => v[2]),
        marker: { symbol: 'diamond', size: 6, color: t.blend },
        name: `Blends (${props.blends.length})`,
        text: props.blends.map(
          (b) =>
            `<b>Blend</b><br>${b.components.map((c) => `${escapeHtml(c.name)} ${(c.fraction * 100).toFixed(1)}%`).join('<br>')}<br>Ra ${b.ra.toFixed(3)}${b.red !== undefined ? ` · RED ${b.red.toFixed(3)}` : ''}`,
        ),
        hovertemplate: '%{text}<extra></extra>',
      } as Data);
    }
    // ring markers (e.g. misclassified solvents in a fit)
    if (props.ringIds?.length) {
      const ring = points.filter((p) => props.ringIds!.includes(p.id));
      const c = ring.map((p) => plotCoords(p.hsp, scaled));
      traces.push({
        type: 'scatter3d',
        mode: 'markers',
        x: c.map((v) => v[0]),
        y: c.map((v) => v[1]),
        z: c.map((v) => v[2]),
        marker: { symbol: 'square-open', size: 10, color: t.ink, line: { width: 2, color: t.ink } },
        name: `${props.ringLabel ?? 'Marked'} (${ring.length})`,
        customdata: ring.map((p) => p.id),
        text: ring.map(hoverText),
        hovertemplate: '%{text}<extra></extra>',
      } as Data);
    }
    return traces;
  }, [
    points,
    spheres,
    scaled,
    colorBy,
    props.groups,
    props.sphereOpacity,
    props.showLabels,
    props.blends,
    props.classLabels,
    props.ringIds,
    props.ringLabel,
    t,
    publication,
  ]);

  const highlight = useMemo(() => {
    const ids = [props.selectedId, props.hoveredId].filter((x): x is string => !!x);
    const pts = ids
      .map((id) => points.find((p) => p.id === id))
      .filter((p): p is PointDatum => !!p);
    if (!pts.length) return [];
    const c = pts.map((p) => plotCoords(p.hsp, scaled));
    return [
      {
        type: 'scatter3d',
        mode: 'markers+text',
        x: c.map((v) => v[0]),
        y: c.map((v) => v[1]),
        z: c.map((v) => v[2]),
        text: pts.map((p) => escapeHtml(p.name)),
        textposition: 'top center',
        textfont: { color: t.ink, size: publication ? 13 : 11 },
        marker: {
          symbol: 'circle-open',
          size: 12,
          color: t.highlight,
          line: { width: 3, color: t.highlight },
        },
        hoverinfo: 'skip',
        showlegend: false,
      } as Data,
    ];
  }, [props.selectedId, props.hoveredId, points, scaled, t, publication]);

  const layout = useMemo<Partial<Layout>>(() => {
    const axis = (k: 0 | 1 | 2) => ({
      title: { text: axisTitle(k, scaled), font: { color: t.inkSecondary } },
      gridcolor: t.grid,
      zerolinecolor: t.axis,
      linecolor: t.axis,
      backgroundcolor: t.surface,
      showbackground: false,
      tickfont: { color: t.inkSecondary },
    });
    return {
      ...baseLayout(t, publication),
      margin: { l: 0, r: 0, t: 8, b: 0 },
      uirevision: `hansen3d-${scaled}`,
      showlegend: true,
      legend: {
        x: 0,
        y: 1,
        font: { color: t.inkSecondary, size: publication ? 14 : 11 },
        bgcolor: `${t.surface}cc`,
      },
      scene: {
        xaxis: axis(0),
        yaxis: axis(1),
        zaxis: axis(2),
        aspectmode: 'data',
        camera: { eye: { x: 1.3, y: 1.15, z: 0.85 } },
      },
    } as Partial<Layout>;
  }, [t, publication, scaled]);

  const data = useMemo(() => [...staticTraces, ...highlight], [staticTraces, highlight]);

  return (
    <ThemedPlot
      ariaLabel="Three-dimensional Hansen space with solvent points and the solubility sphere. The ranking table gives the same data as text."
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

export const HansenSpace3D = memo(HansenSpace3DImpl);
