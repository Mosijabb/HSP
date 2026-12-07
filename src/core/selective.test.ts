import { describe, expect, it } from 'vitest';
import type { CandidateSolvent } from './optimize';
import { maximizeSeparation, searchSelective, separation } from './selective';
import type { HSP, Sphere } from './types';

// Two well-separated illustrative materials (not literature values)
const A: Sphere = { center: [18.0, 3.0, 4.0], r0: 5 };
const B: Sphere = { center: [17.0, 12.0, 14.0], r0: 5 };

const pool: CandidateSolvent[] = [
  { id: 'nearA', name: 'Near A', hsp: [18.2, 2.5, 3.5] },
  { id: 'nearB', name: 'Near B', hsp: [17.0, 11.5, 13.5] },
  { id: 'mid', name: 'Middle', hsp: [17.5, 7.5, 9.0] },
  { id: 'far', name: 'Far', hsp: [14.0, 20.0, 30.0] },
];

describe('separation S = min(1 − RED_dissolve, RED_avoid − 1)', () => {
  it('hand check at the centre of A: margins 1 and RED_B − 1', () => {
    const h: HSP = [18, 3, 4];
    const redB = Math.sqrt(4 * 1 + 81 + 100) / 5; // 2.72
    expect(separation(h, [A], [B])).toBeCloseTo(Math.min(1, redB - 1), 12);
  });

  it('is positive exactly when selective, and penalises non-solvents for both', () => {
    const far: HSP = [14, 20, 30];
    expect(separation(far, [B], [A])).toBeLessThan(0); // does not dissolve B
    expect(separation([17, 11.5, 13.5], [B], [A])).toBeGreaterThan(0);
  });
});

describe('maximizeSeparation', () => {
  it('binary: matches a dense scan of the composition', () => {
    const pts: HSP[] = [pool[0]!.hsp, pool[2]!.hsp];
    const sol = maximizeSeparation(pts, [A], [B], [0, 0], [1, 1])!;
    let scan = -Infinity;
    for (let x = 0; x <= 1; x += 1e-4) {
      const h: HSP = [0, 1, 2].map(
        (k) => x * pts[0]![k]! + (1 - x) * pts[1]![k]!,
      ) as unknown as HSP;
      scan = Math.max(scan, separation(h, [A], [B]));
    }
    expect(sol.value).toBeGreaterThanOrEqual(scan - 1e-6);
  });

  it('respects bounds, falls back when the lattice is empty, and detects infeasibility', () => {
    const pts: HSP[] = [pool[0]!.hsp, pool[1]!.hsp, pool[2]!.hsp];
    const tight = maximizeSeparation(pts, [A], [B], [0.333, 0.333, 0.333], [0.334, 0.334, 0.334])!;
    tight.fractions.forEach((f) => {
      expect(f).toBeGreaterThanOrEqual(0.333 - 1e-12);
      expect(f).toBeLessThanOrEqual(0.334 + 1e-12);
    });
    expect(tight.fractions.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(maximizeSeparation(pts, [A], [B], [0.5, 0.5, 0.5], [1, 1, 1])).toBeNull();
  });
});

describe('searchSelective (target-set mode)', () => {
  it('ranks the solvent that dissolves A but not B first, and marks it selective', () => {
    const s = searchSelective({
      dissolve: [A],
      avoid: [B],
      candidates: pool,
      componentCounts: [1, 2],
    });
    expect(s.results[0]!.components.map((c) => c.id)).toContain('nearA');
    expect(s.results[0]!.selective).toBe(true);
    expect(s.results[0]!.redDissolve[0]!).toBeLessThan(1);
    expect(s.results[0]!.redAvoid[0]!).toBeGreaterThan(1);
    for (let i = 1; i < s.results.length; i++) {
      expect(s.results[i]!.separation).toBeLessThanOrEqual(s.results[i - 1]!.separation + 1e-12);
    }
    expect(s.selectiveCount).toBeGreaterThan(0);
    expect(s.setsConsidered).toBe(4 + 6);
  });

  it('reversing the roles reverses the winner', () => {
    const s = searchSelective({
      dissolve: [B],
      avoid: [A],
      candidates: pool,
      componentCounts: [1],
    });
    expect(s.results[0]!.components[0]!.id).toBe('nearB');
  });

  it('selectiveOnly keeps only selective blends; constraints and validation apply', () => {
    const s = searchSelective({
      dissolve: [A],
      avoid: [B],
      candidates: pool,
      componentCounts: [1, 2, 3],
      selectiveOnly: true,
      excludeIds: ['far'],
      maxDeltaP: 20,
      immisciblePairs: [['nearA', 'mid']],
      topN: 2,
    });
    expect(s.results.every((r) => r.selective)).toBe(true);
    expect(s.results.length).toBeLessThanOrEqual(2);
    expect(s.results.some((r) => r.key === 'mid|nearA')).toBe(false);
    expect(s.excluded.map((e) => e.id)).toEqual(['far']);
    expect(() =>
      searchSelective({ dissolve: [], avoid: [B], candidates: pool, componentCounts: [1] }),
    ).toThrow();
    expect(() =>
      searchSelective({
        dissolve: [{ center: [18, 3, 4], r0: 0 }],
        avoid: [B],
        candidates: pool,
        componentCounts: [1],
      }),
    ).toThrow();
  });

  it('reports progress', () => {
    const calls: number[] = [];
    const many: CandidateSolvent[] = Array.from({ length: 12 }, (_, i) => ({
      id: `s${i}`,
      name: `S${i}`,
      hsp: [15 + (i % 5), i, 20 - i],
    }));
    searchSelective(
      { dissolve: [A], avoid: [B], candidates: many, componentCounts: [3], topN: 3 },
      (p) => calls.push(p.done),
    );
    expect(calls.at(-1)).toBe(220);
  });
});
