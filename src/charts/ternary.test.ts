import { describe, expect, it } from 'vitest';
import type { HSP } from '@/core';
import { binaryCurve, redAt, setFraction, ternaryContour, ternaryGrid } from './ternary';

const P: [HSP, HSP, HSP] = [
  [18.0, 1.4, 2.0],
  [15.5, 10.4, 7.0],
  [15.8, 8.8, 19.4],
];
const T: HSP = [17.0, 7.0, 8.0];

describe('ternary grid and RED = 1 contour', () => {
  it('lattice covers the triangle with the right count and exact RED values', () => {
    const n = 20;
    const g = ternaryGrid(P, T, 4, n);
    expect(g).toHaveLength(((n + 1) * (n + 2)) / 2);
    for (const node of g) {
      expect(node.a + node.b + node.c).toBeCloseTo(1, 12);
      expect(node.red).toBeCloseTo(redAt(P, [node.a, node.b, node.c], T, 4), 12);
    }
  });

  it('contour points lie on RED ≈ 1 (within lattice interpolation error)', () => {
    const n = 60;
    const g = ternaryGrid(P, T, 4, n);
    const k = ternaryContour(g, n, 1);
    const pts = k.a.map((a, i) => [a, k.b[i]!, k.c[i]!] as const).filter(([a]) => !Number.isNaN(a));
    expect(pts.length).toBeGreaterThan(10);
    for (const [a, b, c] of pts) {
      expect(a + b + c).toBeCloseTo(1, 9);
      expect(Math.abs(redAt(P, [a, b, c], T, 4) - 1)).toBeLessThan(0.02);
    }
  });

  it('flags lattice nodes outside the fraction bounds', () => {
    const g = ternaryGrid(P, T, 4, 10, [0.1, 0, 0], [1, 0.5, 1]);
    expect(g.some((x) => !x.feasible)).toBe(true);
    expect(g.filter((x) => x.feasible).every((x) => x.a >= 0.1 - 1e-12 && x.b <= 0.5 + 1e-12)).toBe(
      true,
    );
  });
});

describe('binary curve', () => {
  it('finds the RED < 1 interval of a binary blend', () => {
    const pts: [HSP, HSP] = [
      [10, 0, 0],
      [20, 0, 0],
    ];
    // target δD 15, R0 4 → RED < 1 when |2(10 + 10x − 15)| < 4 → x ∈ (0.3, 0.7)
    const c = binaryCurve(pts, [15, 0, 0], 4, 1000);
    expect(c.inside).toHaveLength(1);
    expect(c.inside[0]![0]).toBeCloseTo(0.301, 3);
    expect(c.inside[0]![1]).toBeCloseTo(0.699, 3);
    const all = binaryCurve(pts, [15, 0, 0], 100, 10);
    expect(all.inside).toEqual([[0, 1]]);
  });
});

describe('fraction sliders', () => {
  it('keeps Σφ = 1 and rescales the others proportionally', () => {
    const f = setFraction([0.2, 0.3, 0.5], 0, 0.6);
    expect(f[0]).toBe(0.6);
    expect(f[1]! / f[2]!).toBeCloseTo(0.3 / 0.5, 12);
    expect(f.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(setFraction([1, 0, 0], 0, 0.4)).toEqual([0.4, 0.3, 0.3]);
    expect(setFraction([0.5, 0.5], 1, 2)).toEqual([0, 1]);
  });
});
