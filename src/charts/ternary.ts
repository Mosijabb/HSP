/**
 * Composition-space helpers for the blend explorer (spec §5.5).
 *
 * - Ternary: RED evaluated on a regular lattice over the composition triangle
 *   (φ1 + φ2 + φ3 = 1). The RED = 1 boundary is extracted by marching triangles with
 *   linear interpolation along the lattice edges.
 * - Binary: RED along φ1 ∈ [0, 1], with the intervals where RED < 1.
 */
import { raSquared, type HSP } from '@/core';

export interface TernaryNode {
  a: number;
  b: number;
  c: number;
  red: number;
  /** Inside the user's per-component fraction bounds. */
  feasible: boolean;
}

function mix(points: readonly HSP[], phi: readonly number[]): HSP {
  let d = 0;
  let p = 0;
  let h = 0;
  for (let i = 0; i < points.length; i++) {
    d += phi[i]! * points[i]![0];
    p += phi[i]! * points[i]![1];
    h += phi[i]! * points[i]![2];
  }
  return [d, p, h];
}

export function redAt(
  points: readonly HSP[],
  phi: readonly number[],
  target: HSP,
  r0: number,
): number {
  return Math.sqrt(raSquared(mix(points, phi), target)) / r0;
}

/** RED on the lattice a = i/n, b = j/n, c = 1 − a − b (row-major in i, then j). */
export function ternaryGrid(
  points: readonly [HSP, HSP, HSP],
  target: HSP,
  r0: number,
  n = 60,
  lo: readonly number[] = [0, 0, 0],
  hi: readonly number[] = [1, 1, 1],
): TernaryNode[] {
  const out: TernaryNode[] = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n - i; j++) {
      const a = i / n;
      const b = j / n;
      const c = Math.max(0, 1 - a - b);
      const phi = [a, b, c];
      const feasible = phi.every((v, k) => v >= lo[k]! - 1e-12 && v <= hi[k]! + 1e-12);
      out.push({ a, b, c, red: redAt(points, phi, target, r0), feasible });
    }
  }
  return out;
}

/** Index of lattice node (i, j) in the array produced by {@link ternaryGrid}. */
function idx(i: number, j: number, n: number): number {
  // rows i = 0..n have (n − i + 1) entries
  return i * (n + 1) - (i * (i - 1)) / 2 + j;
}

/**
 * Contour segments of RED = level on the ternary lattice (marching triangles). Returns
 * composition polylines as {a, b, c} arrays, with NaN separators between segments.
 */
export function ternaryContour(
  grid: readonly TernaryNode[],
  n: number,
  level = 1,
): { a: number[]; b: number[]; c: number[] } {
  const a: number[] = [];
  const b: number[] = [];
  const c: number[] = [];
  const cross = (p: TernaryNode, q: TernaryNode): TernaryNode | null => {
    const fp = p.red - level;
    const fq = q.red - level;
    if ((fp < 0 && fq < 0) || (fp > 0 && fq > 0) || fp === fq) return null;
    const t = fp / (fp - fq);
    return {
      a: p.a + t * (q.a - p.a),
      b: p.b + t * (q.b - p.b),
      c: p.c + t * (q.c - p.c),
      red: level,
      feasible: true,
    };
  };
  const tri = (p: TernaryNode, q: TernaryNode, r: TernaryNode) => {
    const pts = [cross(p, q), cross(q, r), cross(r, p)].filter((x): x is TernaryNode => x !== null);
    if (pts.length >= 2) {
      a.push(pts[0]!.a, pts[1]!.a, Number.NaN);
      b.push(pts[0]!.b, pts[1]!.b, Number.NaN);
      c.push(pts[0]!.c, pts[1]!.c, Number.NaN);
    }
  };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n - i; j++) {
      const p = grid[idx(i, j, n)]!;
      const q = grid[idx(i + 1, j, n)]!;
      const r = grid[idx(i, j + 1, n)]!;
      tri(p, q, r);
      if (j < n - i - 1) {
        const s = grid[idx(i + 1, j + 1, n)]!;
        tri(q, s, r);
      }
    }
  }
  return { a, b, c };
}

export interface BinaryCurve {
  phi1: number[];
  red: number[];
  /** Intervals [from, to] of φ1 where RED < 1. */
  inside: [number, number][];
}

/** RED along a binary blend, φ1 from 0 to 1. */
export function binaryCurve(
  points: readonly [HSP, HSP],
  target: HSP,
  r0: number,
  steps = 500,
): BinaryCurve {
  const phi1: number[] = [];
  const red: number[] = [];
  for (let s = 0; s <= steps; s++) {
    const x = s / steps;
    phi1.push(x);
    red.push(redAt(points, [x, 1 - x], target, r0));
  }
  const inside: [number, number][] = [];
  let start: number | null = null;
  for (let s = 0; s <= steps; s++) {
    const isIn = red[s]! < 1;
    if (isIn && start === null) start = phi1[s]!;
    if ((!isIn || s === steps) && start !== null) {
      inside.push([start, isIn ? phi1[s]! : phi1[s - 1]!]);
      start = null;
    }
  }
  return { phi1, red, inside };
}

/**
 * Moves one slider and rescales the other fractions proportionally, keeping Σφ = 1.
 * If all the others are zero, the remainder is split equally between them.
 */
export function setFraction(phi: readonly number[], i: number, value: number): number[] {
  const v = Math.min(1, Math.max(0, value));
  const rest = phi.reduce((s, x, k) => (k === i ? s : s + x), 0);
  const out = phi.map((x, k) => {
    if (k === i) return v;
    if (rest <= 1e-12) return (1 - v) / (phi.length - 1);
    return (x / rest) * (1 - v);
  });
  return out;
}
