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

export interface Mesh3D {
  x: number[];
  y: number[];
  z: number[];
  i: number[];
  j: number[];
  k: number[];
}

/**
 * Triangulated ellipsoid/sphere surface for Plotly `mesh3d`.
 * Semi-axes: (R0/2, R0, R0) in plain coordinates; (R0, R0, R0) in scaled coordinates.
 */
export function sphereMesh(center: HSP, r0: number, scaled: boolean, nLat = 24, nLon = 40): Mesh3D {
  const [cx, cy, cz] = plotCoords(center, scaled);
  const ax = scaled ? r0 : r0 / 2;
  const x: number[] = [];
  const y: number[] = [];
  const z: number[] = [];
  for (let a = 0; a <= nLat; a++) {
    const theta = (a / nLat) * Math.PI;
    for (let b = 0; b < nLon; b++) {
      const phi = (b / nLon) * 2 * Math.PI;
      x.push(cx + ax * Math.sin(theta) * Math.cos(phi));
      y.push(cy + r0 * Math.sin(theta) * Math.sin(phi));
      z.push(cz + r0 * Math.cos(theta));
    }
  }
  const i: number[] = [];
  const j: number[] = [];
  const k: number[] = [];
  for (let a = 0; a < nLat; a++) {
    for (let b = 0; b < nLon; b++) {
      const p = a * nLon + b;
      const q = a * nLon + ((b + 1) % nLon);
      const r = (a + 1) * nLon + b;
      const s = (a + 1) * nLon + ((b + 1) % nLon);
      i.push(p, q);
      j.push(r, r);
      k.push(q, s);
    }
  }
  return { x, y, z, i, j, k };
}

/** Wireframe rings (3 orthogonal great ellipses) as one line trace with NaN breaks. */
export function sphereRings(
  center: HSP,
  r0: number,
  scaled: boolean,
  n = 90,
): { x: number[]; y: number[]; z: number[] } {
  const [cx, cy, cz] = plotCoords(center, scaled);
  const ax = scaled ? r0 : r0 / 2;
  const x: number[] = [];
  const y: number[] = [];
  const z: number[] = [];
  const push = (
    fx: (t: number) => number,
    fy: (t: number) => number,
    fz: (t: number) => number,
  ) => {
    for (let s = 0; s <= n; s++) {
      const t = (s / n) * 2 * Math.PI;
      x.push(fx(t));
      y.push(fy(t));
      z.push(fz(t));
    }
    x.push(Number.NaN);
    y.push(Number.NaN);
    z.push(Number.NaN);
  };
  push(
    (t) => cx + ax * Math.cos(t),
    (t) => cy + r0 * Math.sin(t),
    () => cz,
  );
  push(
    (t) => cx + ax * Math.cos(t),
    () => cy,
    (t) => cz + r0 * Math.sin(t),
  );
  push(
    () => cx,
    (t) => cy + r0 * Math.cos(t),
    (t) => cz + r0 * Math.sin(t),
  );
  return { x, y, z };
}

export const PLANES: Record<Plane, { x: 0 | 1 | 2; y: 0 | 1 | 2; xLabel: string; yLabel: string }> =
  {
    DP: { x: 0, y: 1, xLabel: 'δD', yLabel: 'δP' },
    DH: { x: 0, y: 2, xLabel: 'δD', yLabel: 'δH' },
    PH: { x: 1, y: 2, xLabel: 'δP', yLabel: 'δH' },
  };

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
