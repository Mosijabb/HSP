/**
 * Chart colour tokens. Every categorical set was validated with the dataviz skill's
 * `validate_palette.js` (all-pairs, light and dark):
 *
 * - RED classes good/borderline/poor (diverging poles + amber):
 *   light #257de0 #f2a600 #c43c8a, dark #338ced #d28e05 #e24d8b. Every hard gate passes
 *   in both modes; amber is < 3:1 on white, so the relief (legend + symbols + table view)
 *   is always present.
 * - Compare-mode membership uses categorical slots 1–3 (blue, orange, aqua) plus neutral
 *   gray. These pass all-pairs in both modes.
 *
 * Identity is never colour-only: RED classes also have symbols, and every chart has a
 * table view.
 *
 * Neutrals (surface, ink, grid, walls) follow the app's slate-tinted theme; the sphere uses
 * the brand cyan so it reads apart from the blue "good" points it contains.
 */
import type { REDClass } from '@/core';

export type Mode = 'light' | 'dark';

export interface ChartTokens {
  surface: string;
  ink: string;
  inkSecondary: string;
  grid: string;
  axis: string;
  /** Back-plane fill of the 3-D scene (gives depth). */
  wall: string;
  red: Record<REDClass, string>;
  /** Diverging colour scale for continuous RED (0 → 2, gray at RED = 1). */
  redScale: [number, string][];
  compare: { a: string; b: string; both: string; none: string; c: string };
  blend: string;
  target: string;
  sphere: string;
  highlight: string;
}

const LIGHT: ChartTokens = {
  surface: '#ffffff',
  ink: '#0f172a',
  inkSecondary: '#556072',
  grid: '#dfe5ee',
  axis: '#b8c2cf',
  wall: '#f3f6fa',
  red: { good: '#257de0', borderline: '#f2a600', poor: '#c43c8a' },
  redScale: [
    [0, '#0f4a96'],
    [0.25, '#519ced'],
    [0.5, '#d4d4d4'],
    [0.75, '#e48ab8'],
    [1, '#8f2464'],
  ],
  compare: { a: '#257de0', b: '#f47230', both: '#00b894', none: '#b5b5b5', c: '#6a4ce2' },
  blend: '#6a4ce2',
  target: '#0f172a',
  sphere: '#0e7490',
  highlight: '#0f172a',
};

const DARK: ChartTokens = {
  surface: '#111a2b',
  ink: '#e6edf5',
  inkSecondary: '#9aa8bb',
  grid: '#223049',
  axis: '#3a4a64',
  wall: '#0d1626',
  red: { good: '#338ced', borderline: '#d28e05', poor: '#e24d8b' },
  redScale: [
    [0, '#84b9f3'],
    [0.25, '#338ced'],
    [0.5, '#5a5a5a'],
    [0.75, '#c2457c'],
    [1, '#f08bb6'],
  ],
  compare: { a: '#338ced', b: '#e76624', both: '#00a888', none: '#5e5e5e', c: '#9887ef' },
  blend: '#9887ef',
  target: '#e6edf5',
  sphere: '#22b8cf',
  highlight: '#ffffff',
};

export function chartTokens(mode: Mode, publication = false): ChartTokens {
  // Publication figures are always printed on white.
  return publication || mode === 'light' ? LIGHT : DARK;
}

/** Marker symbols that double-encode the RED class (2-D and 3-D sets). */
export const RED_SYMBOL_2D: Record<REDClass, string> = {
  good: 'circle',
  borderline: 'diamond',
  poor: 'x',
};
// Plotly's 3-D 'x' ignores marker size, so poor solvents are small open circles in 3-D.
export const RED_SYMBOL_3D: Record<REDClass, string> = {
  good: 'circle',
  borderline: 'diamond',
  poor: 'circle-open',
};

export const RED_LABEL: Record<REDClass, string> = {
  good: 'Good (RED < 1)',
  borderline: 'Borderline (RED ≈ 1)',
  poor: 'Poor (RED > 1)',
};

/** Plotly colourscale range for continuous RED colouring. */
export const RED_SCALE_MAX = 2;
