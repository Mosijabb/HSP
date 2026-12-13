/**
 * Geometry for drawing Hansen spheres in plain (δD) or Ra-scaled (2δD) coordinates.
 *
 * In Ra-scaled coordinates (2δD, δP, δH) the solubility region is a true sphere of radius
 * R0. In plain coordinates (δD, δP, δH) the same region is an ellipsoid with semi-axes
 * (R0/2, R0, R0), because of the factor 4 on the dispersion term. Every shape here is
 * exact in the chosen coordinates (Hansen 2007, ch. 1).
 */
import type { HSP } from '@/core';

export type Plane = 'DP' | 'DH' | 'PH';

/** x/y/z plot coordinate of an HSP point. */
export function plotCoords(h: HSP, scaled: boolean): [number, number, number] {
  return [scaled ? 2 * h[0] : h[0], h[1], h[2]];
}

export const PLANES: Record<Plane, { x: 0 | 1 | 2; y: 0 | 1 | 2; xLabel: string; yLabel: string }> =
  {
    DP: { x: 0, y: 1, xLabel: 'δD', yLabel: 'δP' },
    DH: { x: 0, y: 2, xLabel: 'δD', yLabel: 'δH' },
    PH: { x: 1, y: 2, xLabel: 'δP', yLabel: 'δH' },
  };

/** Short axis label of a plane coordinate, e.g. "2δD" on Ra-scaled axes. */
export function planeAxisLabel(component: 0 | 1 | 2, scaled: boolean): string {
  return component === 0 ? (scaled ? '2δD' : 'δD') : component === 1 ? 'δP' : 'δH';
}

/** Axis title with units, honouring the Ra-scaled δD axis. */
export function axisTitle(component: 0 | 1 | 2, scaled: boolean): string {
  if (component === 0) return scaled ? '2δD (MPa½)' : 'δD (MPa½)';
  return component === 1 ? 'δP (MPa½)' : 'δH (MPa½)';
}

/**
 * Outline of the sphere's projection onto a coordinate plane. In scaled coordinates it is
 * a circle of radius R0. In plain coordinates the δD semi-axis is R0/2.
 */
export function projectionOutline(
  center: HSP,
  r0: number,
  plane: Plane,
  scaled: boolean,
  n = 160,
): { x: number[]; y: number[] } {
  const { x: ix, y: iy } = PLANES[plane];
  const c = plotCoords(center, scaled);
  const rx = ix === 0 && !scaled ? r0 / 2 : r0;
  const ry = r0; // y axis is never δD
  const x: number[] = [];
  const y: number[] = [];
  for (let s = 0; s <= n; s++) {
    const t = (s / n) * 2 * Math.PI;
    x.push(c[ix] + rx * Math.cos(t));
    y.push(c[iy] + ry * Math.sin(t));
  }
  return { x, y };
}
