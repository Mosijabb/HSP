import { describe, expect, it } from 'vitest';
import { loadLegacyWebGeometry, loadOpenHspCore } from './__fixtures__/legacyLoaders';
import { raSquared, toScaled } from './hsp';
import { mulberry32 } from './math';
import { solveBlendQP } from './qp';
import type { HSP } from './types';

const rand = mulberry32(20261207);
const rhsp = (): HSP => [12 + rand() * 10, rand() * 20, rand() * 25];

function gridMin(
  points: readonly HSP[],
  t: HSP,
  step: number,
  lo?: number[],
  hi?: number[],
): number {
  const n = points.length;
  const L = Math.round(1 / step);
  let best = Infinity;
  const phi = new Array<number>(n).fill(0);
  const rec = (i: number, left: number) => {
    if (i === n - 1) {
      phi[i] = left / L;
      if (phi.some((v, j) => v < (lo?.[j] ?? 0) - 1e-12 || v > (hi?.[j] ?? 1) + 1e-12)) return;
      const m: HSP = [0, 1, 2].map((k) =>
        phi.reduce((a, f, j) => a + f * points[j]![k]!, 0),
      ) as unknown as HSP;
      best = Math.min(best, Math.sqrt(raSquared(m, t)));
      return;
    }
    for (let p = 0; p <= left; p++) {
      phi[i] = p / L;
      rec(i + 1, left - p);
    }
  };
  rec(0, L);
  return best;
}

describe('solveBlendQP – known optima', () => {
  it('single component', () => {
    const s = solveBlendQP({ points: [[18, 1.4, 2]], target: [17, 8, 9] })!;
    expect(s.fractions).toEqual([1]);
    expect(s.ra).toBeCloseTo(Math.sqrt(raSquared([18, 1.4, 2], [17, 8, 9])), 12);
  });

  it('interior binary optimum (midpoint)', () => {
    const s = solveBlendQP({
      points: [
        [10, 0, 0],
        [20, 0, 0],
      ],
      target: [15, 0, 0],
    })!;
    expect(s.fractions[0]).toBeCloseTo(0.5, 12);
    expect(s.ra).toBeLessThan(1e-12);
  });

  it('binary boundary optimum and asymmetric bounds', () => {
    const edge = solveBlendQP({
      points: [
        [10, 0, 0],
        [20, 0, 0],
      ],
      target: [25, 0, 0],
    })!;
    expect(edge.fractions).toEqual([0, 1]);
    const b = solveBlendQP({
      points: [
        [10, 0, 0],
        [20, 0, 0],
      ],
      target: [15, 0, 0],
      lo: [0.7, 0.1],
      hi: [0.9, 0.3],
    })!;
    expect(b.fractions[0]).toBeCloseTo(0.7, 12);
    expect(b.ra).toBeCloseTo(4, 12); // δD mix 13 → Ra = 2·2
  });

  it('ternary interior solution (0.2, 0.3, 0.5)', () => {
    const s = solveBlendQP({
      points: [
        [10, 0, 0],
        [10, 10, 0],
        [10, 0, 10],
      ],
      target: [10, 3, 5],
    })!;
    expect(s.fractions[0]).toBeCloseTo(0.2, 12);
    expect(s.fractions[1]).toBeCloseTo(0.3, 12);
    expect(s.fractions[2]).toBeCloseTo(0.5, 12);
    expect(s.ra).toBeLessThan(1e-12);
  });

  it('ternary edge optimum (target beyond the b–c edge)', () => {
    const s = solveBlendQP({
      points: [
        [10, 0, 0],
        [10, 10, 0],
        [10, 0, 10],
      ],
      target: [10, 8, 8],
    })!;
    expect(s.fractions[0]).toBe(0);
    expect(s.fractions[1]).toBeCloseTo(0.5, 12);
    expect(s.ra).toBeCloseTo(Math.sqrt(18), 12);
  });

  it('quaternary interior: target inside the tetrahedron is reached exactly', () => {
    const pts: HSP[] = [
      [15, 2, 3],
      [19, 4, 5],
      [16, 14, 6],
      [17, 6, 18],
    ];
    const phi = [0.1, 0.4, 0.2, 0.3];
    const target = [0, 1, 2].map((k) =>
      phi.reduce((a, f, i) => a + f * pts[i]![k]!, 0),
    ) as unknown as HSP;
    const s = solveBlendQP({ points: pts, target })!;
    s.fractions.forEach((f, i) => expect(f).toBeCloseTo(phi[i]!, 10));
    expect(s.ra).toBeLessThan(1e-9);
  });

  it('fixed composition (lo = hi)', () => {
    const s = solveBlendQP({
      points: [
        [10, 0, 0],
        [10, 10, 0],
        [10, 0, 10],
      ],
      target: [10, 0, 0],
      lo: [0.2, 0.3, 0.5],
      hi: [0.2, 0.3, 0.5],
    })!;
    expect(s.fractions).toEqual([0.2, 0.3, 0.5]);
  });

  it('identical and collinear components are handled deterministically', () => {
    const same: HSP[] = [
      [10, 5, 2],
      [10, 5, 2],
      [10, 5, 2],
    ];
    const a = solveBlendQP({ points: same, target: [10, 5, 2] })!;
    expect(a.ra).toBe(0);
    expect(solveBlendQP({ points: same, target: [10, 5, 2] })).toEqual(a);
    const col = solveBlendQP({
      points: [
        [10, 0, 0],
        [15, 0, 0],
        [20, 0, 0],
      ],
      target: [17, 0, 0],
    })!;
    expect(col.ra).toBeLessThan(1e-12);
    // nearly collinear (OpenHSP Lab stress case)
    const near = solveBlendQP({
      points: [
        [50, 0, 0],
        [50, 0.00001, 0],
        [0, 0, 0],
      ],
      target: [25, 0.0000025, 0],
    })!;
    expect(near.ra).toBeLessThan(1e-8);
  });

  it('returns null for infeasible bounds and throws on malformed input', () => {
    const pts: HSP[] = [
      [1, 0, 0],
      [2, 0, 0],
    ];
    expect(solveBlendQP({ points: pts, target: [1, 0, 0], lo: [0.6, 0.6] })).toBeNull();
    expect(solveBlendQP({ points: pts, target: [1, 0, 0], hi: [0.2, 0.2] })).toBeNull();
    expect(() =>
      solveBlendQP({ points: pts, target: [1, 0, 0], lo: [0.8, 0], hi: [0.3, 1] }),
    ).toThrow();
    expect(() => solveBlendQP({ points: pts, target: [1, 0, 0], lo: [0] })).toThrow();
    expect(() => solveBlendQP({ points: [], target: [1, 0, 0] })).toThrow();
    expect(() =>
      solveBlendQP({ points: pts, target: [1, 0, 0], linear: [Number.NaN, 0] }),
    ).toThrow();
  });

  it('linear (cost) term shifts the optimum toward the cheaper component', () => {
    const pts: HSP[] = [
      [10, 0, 0],
      [20, 0, 0],
    ];
    // f = (2(10+10x−15))² + w·(c1(1−x) + c2 x) with x = φ2;  c = [0, 1], w = 40
    // df/dx = 800x − 400 + 40 = 0 → x = 0.45
    const s = solveBlendQP({ points: pts, target: [15, 0, 0], linear: [0, 40] })!;
    expect(s.fractions[1]).toBeCloseTo(0.45, 12);
    expect(s.objective).toBeCloseTo(s.ra2 + 40 * 0.45, 12);
  });
});

describe('solveBlendQP – global optimality checks', () => {
  it('never worse than a dense grid and within grid resolution (3 components, 24 cases, half bounded)', () => {
    for (let trial = 0; trial < 24; trial++) {
      const pts = [rhsp(), rhsp(), rhsp()];
      const t = rhsp();
      const bounded = trial % 2 === 1;
      const lo = bounded ? [0.05, 0.1, 0] : undefined;
      const hi = bounded ? [0.8, 0.7, 0.9] : undefined;
      const s = solveBlendQP({
        points: pts,
        target: t,
        ...(lo ? { lo } : {}),
        ...(hi ? { hi } : {}),
      })!;
      const g = gridMin(pts, t, 0.005, lo, hi);
      expect(s.ra).toBeLessThanOrEqual(g + 1e-9);
      expect(g - s.ra).toBeLessThan(0.25);
      expect(s.fractions.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    }
  });

  it('never worse than a dense grid (4 components, 8 cases)', () => {
    for (let trial = 0; trial < 8; trial++) {
      const pts = [rhsp(), rhsp(), rhsp(), rhsp()];
      const t = rhsp();
      const s = solveBlendQP({ points: pts, target: t })!;
      expect(s.ra).toBeLessThanOrEqual(gridMin(pts, t, 0.02) + 1e-9);
    }
  });

  it('is a local minimum: no feasible pairwise transfer improves Ra²', () => {
    for (let trial = 0; trial < 30; trial++) {
      const n = 2 + (trial % 3);
      const pts = Array.from({ length: n }, rhsp);
      const t = rhsp();
      const s = solveBlendQP({ points: pts, target: t })!;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const phi = s.fractions.slice();
          const d = Math.min(1e-6, phi[j]!);
          if (d <= 0) continue;
          phi[i] = phi[i]! + d;
          phi[j] = phi[j]! - d;
          const m = [0, 1, 2].map((k) =>
            phi.reduce((a, f, q) => a + f * pts[q]![k]!, 0),
          ) as unknown as HSP;
          expect(raSquared(m, t)).toBeGreaterThanOrEqual(s.ra2 - 1e-9);
        }
      }
    }
  });
});

describe('solveBlendQP vs legacy implementations', () => {
  it('matches the web finder geometry for 2–3 components and is never worse for 4 (L2)', () => {
    // L2's baryTetra applies Cramer's rule to the transposed system, so its 4-component
    // answers are sometimes wrong (docs/EXISTING_APP.md §5). Pairs/triples must agree.
    const L2 = loadLegacyWebGeometry();
    for (let trial = 0; trial < 60; trial++) {
      const n = 2 + (trial % 3);
      const pts = Array.from({ length: n }, rhsp);
      const t = rhsp();
      const S = pts.map((p) => [...toScaled(p)] as [number, number, number]);
      const T = [...toScaled(t)] as [number, number, number];
      const w =
        n === 2
          ? L2.closestSegment(T, S[0]!, S[1]!)
          : n === 3
            ? L2.closestTriangle(T, S[0]!, S[1]!, S[2]!)
            : L2.closestTetra(T, S[0]!, S[1]!, S[2]!, S[3]!);
      const m = [0, 1, 2].map((k) =>
        w.reduce((a, f, i) => a + f * pts[i]![k]!, 0),
      ) as unknown as HSP;
      const legacyRa = Math.sqrt(raSquared(m, t));
      const s = solveBlendQP({ points: pts, target: t })!;
      expect(s.ra).toBeLessThanOrEqual(legacyRa + 1e-9);
      if (n < 4) expect(Math.abs(s.ra - legacyRa)).toBeLessThan(1e-7);
    }
  });

  it('matches OpenHSP Lab (L3) bounded active-set optimum to 1e-9, with and without bounds', async () => {
    const L3 = await loadOpenHspCore();
    for (let trial = 0; trial < 60; trial++) {
      const n = 1 + (trial % 3);
      const pts = Array.from({ length: n }, rhsp);
      const t = rhsp();
      const bounded = trial % 4 >= 2 && n > 1;
      const lo = pts.map((_, i) => (bounded ? [0.05, 0.1, 0][i]! : 0));
      const hi = pts.map((_, i) => (bounded ? [0.8, 0.9, 0.7][i]! : 1));
      const legacy = L3.optimize(
        pts.map((p, i) => ({
          id: String(i),
          name: String(i),
          hsp: [...p] as [number, number, number],
          enabled: true,
          lower: lo[i]!,
          upper: hi[i]!,
        })),
        { hsp: [...t] as [number, number, number] },
      );
      const s = solveBlendQP({ points: pts, target: t, lo, hi });
      if (!legacy) {
        expect(s).toBeNull();
        continue;
      }
      expect(s).not.toBeNull();
      expect(s!.ra).toBeLessThanOrEqual(legacy.ra + 1e-9);
      expect(Math.abs(s!.ra - legacy.ra)).toBeLessThan(1e-9);
    }
  });
});
