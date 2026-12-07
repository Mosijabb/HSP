/** Plotly helpers shared by the chart components (no React components here). */
import { useMemo } from 'react';
import type * as PlotlyNS from 'plotly.js';
import type { Layout, PlotlyHTMLElement } from 'plotly.js';
import { chartTokens, type ChartTokens, type Mode } from './colors';

type PlotlyStatic = typeof PlotlyNS;
let plotlyRef: PlotlyStatic | null = null;

/** Called by the lazy loader once plotly.js-dist-min is available. */
export function registerPlotly(p: unknown): void {
  plotlyRef = p as PlotlyStatic;
}

export type ExportFormat = 'png' | 'svg';

/** Exports a rendered chart: PNG at 2× scale or SVG (3-D scenes are rasterised by Plotly). */
export async function exportChart(
  gd: HTMLElement,
  format: ExportFormat,
  filename: string,
): Promise<void> {
  if (!plotlyRef) throw new Error('Chart library not loaded yet.');
  await plotlyRef.downloadImage(gd as PlotlyHTMLElement, {
    format,
    filename,
    scale: format === 'png' ? 2 : 1,
    width: gd.clientWidth || 900,
    height: gd.clientHeight || 600,
  });
}

/** Renders a chart to a PNG data URL (used by the PDF report). */
export async function chartToDataURL(gd: HTMLElement, width = 1000, height = 650): Promise<string> {
  if (!plotlyRef) throw new Error('Chart library not loaded yet.');
  return plotlyRef.toImage(gd as PlotlyHTMLElement, { format: 'png', width, height, scale: 2 });
}

/** Plotly gets the app's own (self-hosted) typeface, with system fallbacks for exports. */
export const CHART_FONT =
  '"Geist Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Applies a layout update (e.g. a camera move) to a rendered chart. */
export function relayoutChart(gd: HTMLElement, update: Record<string, unknown>): void {
  if (!plotlyRef) return;
  void plotlyRef.relayout(gd as PlotlyHTMLElement, update as Partial<Layout>);
}

let webgl: boolean | null = null;
/** True when the browser can create a WebGL context (needed for the 3-D charts). */
export function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    webgl = false;
  }
  return webgl;
}

export function baseLayout(t: ChartTokens, publication: boolean): Partial<Layout> {
  const size = publication ? 16 : 12;
  return {
    paper_bgcolor: t.surface,
    plot_bgcolor: t.surface,
    font: { family: CHART_FONT, size, color: t.ink },
    margin: { l: 56, r: 16, t: 24, b: 48 },
    hoverlabel: {
      bgcolor: t.surface,
      bordercolor: t.axis,
      font: { family: CHART_FONT, color: t.ink, size: 12 },
      align: 'left',
    },
    legend: { font: { color: t.inkSecondary, size: size - 1 }, bgcolor: 'rgba(0,0,0,0)' },
    colorway: [t.red.good, t.red.poor, t.red.borderline],
  };
}

export function axisStyle(
  t: ChartTokens,
  title: string,
  publication: boolean,
): Partial<Layout['xaxis']> {
  return {
    title: { text: title, font: { color: publication ? t.ink : t.inkSecondary } },
    gridcolor: t.grid,
    linecolor: t.axis,
    zerolinecolor: t.axis,
    tickcolor: t.axis,
    tickfont: { color: publication ? t.ink : t.inkSecondary },
    showline: true,
    mirror: publication,
    ticks: 'outside',
  };
}

export function useChartTokens(mode: Mode, publication: boolean): ChartTokens {
  return useMemo(() => chartTokens(mode, publication), [mode, publication]);
}

/** Names come from user data: escape before Plotly renders them as HTML-like text. */
export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

export interface PlotEvent {
  points: {
    customdata?: unknown;
    pointIndex?: number;
    curveNumber?: number;
    data?: { name?: string };
  }[];
}
