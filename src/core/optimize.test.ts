import { describe, expect, it } from 'vitest';
import { binomial, combinations, mulberry32 } from './math';
import {
  blendSearchSteps,
  countSets,
  rankSolvents,
  searchBlends,
  type BlendSearchConfig,
  type CandidateSolvent,
} from './optimize';
import { solveBlendQP } from './qp';
import type { HSP } from './types';

// Hansen (2007) Appendix A values for a few common solvents (test data only)
const POOL: CandidateSolvent[] = [
  {
    id: 'tol',
    name: 'Toluene',
    hsp: [18.0, 1.4, 2.0],
    boilingPoint: 111,
    flags: ['flammable'],
    cost: 1,
    nfpaHealth: 2,
  },
  {
    id: 'ace',
    name: 'Acetone',
    hsp: [15.5, 10.4, 7.0],
    boilingPoint: 56,
    flags: ['flammable'],
    cost: 1,
    nfpaHealth: 1,
  },
  {
    id: 'eth',
    name: 'Ethanol',
    hsp: [15.8, 8.8, 19.4],
    boilingPoint: 78,
    flags: ['flammable'],
    cost: 1,
    nfpaHealth: 2,
  },
  { id: 'dmso', name: 'DMSO', hsp: [18.4, 16.4, 10.2], boilingPoint: 189, cost: 3, nfpaHealth: 1 },
  {
    id: 'hex',
    name: 'n-Hexane',
    hsp: [14.9, 0.0, 0.0],
    boilingPoint: 69,
    flags: ['flammable', 'reprotoxic'],
    cost: 1,
    nfpaHealth: 2,
  },
  {
    id: 'chx',
    name: 'Cyclohexanone',
    hsp: [17.8, 6.3, 5.1],
    boilingPoint: 155,
    cost: 2,
    nfpaHealth: 1,
  },
  {
    id: 'nmp',
    name: 'NMP',
    hsp: [18.0, 12.3, 7.2],
    boilingPoint: 202,
    flags: ['reach-svhc', 'reprotoxic'],
    cost: 4,
    nfpaHealth: 2,
  },
];
const PMMA: HSP = [18.6, 10.5, 7.5];

const base = (over: Partial<BlendSearchConfig> = {}): BlendSearchConfig => ({
  target: PMMA,
  r0: 8.6,
  candidates: POOL,
  componentCounts: [1, 2, 3],
  topN: 500,
  ...over,
});

describe('rankSolvents', () => {
  it('ranks by Ra and classifies by RED', () => {
    const r = rankSolvents(PMMA, POOL, 8.6);
    for (let i = 1; i < r.length; i++) expect(r[i]!.ra).toBeGreaterThanOrEqual(r[i - 1]!.ra);
    expect(r[0]!.id).toBe('nmp'); // closest to PMMA among these
    expect(r[0]!.redClass).toBe('good');
    expect(r.find((x) => x.id === 'hex')!.redClass).toBe('poor');
    const noR0 = rankSolvents(PMMA, POOL);
    expect(noR0[0]!.red).toBeUndefined();
    expect(() => rankSolvents(PMMA, POOL, 0)).toThrow();
  });
});

describe('searchBlends', () => {
  it('is exhaustive: the best blend equals the brute-force optimum over all subsets', () => {
    const sum = searchBlends(base({ topN: 1 }));
    let best = Infinity;
    for (const k of [1, 2, 3]) {
      for (const idx of combinations(POOL.length, k)) {
        const s = solveBlendQP({ points: idx.map((i) => POOL[i]!.hsp), target: PMMA })!;
        best = Math.min(best, s.ra);
      }
    }
    expect(sum.results[0]!.ra).toBeCloseTo(best, 12);
    expect(sum.setsConsidered).toBe(countSets(POOL.length, [1, 2, 3]));
    expect(sum.setsConsidered).toBe(binomial(7, 1) + binomial(7, 2) + binomial(7, 3));
  });

  it('returns sorted, de-duplicated blends with RED, class, ΔP and compliance flags', () => {
    const { results } = searchBlends(base());
    const keys = new Set(results.map((r) => r.key));
    expect(keys.size).toBe(results.length);
    for (let i = 1; i < results.length; i++)
      expect(results[i]!.ra).toBeGreaterThanOrEqual(results[i - 1]!.ra);
    for (const r of results) {
      expect(r.components.reduce((a, c) => a + c.fraction, 0)).toBeCloseTo(1, 10);
      expect(r.red).toBeCloseTo(r.ra / 8.6, 12);
      expect(r.components.every((c) => c.fraction > 0)).toBe(true);
      const flagged = r.components.filter((c) => POOL.find((p) => p.id === c.id)!.flags?.length);
      expect(r.compliance.length).toBe(
        flagged.reduce((a, c) => a + POOL.find((p) => p.id === c.id)!.flags!.length, 0),
      );
      expect(r.legacyHealthIndex).toBeDefined();
    }
  });

  it('applies boiling-point limits and reports exclusions (unknown bp excluded)', () => {
    const cands = [...POOL, { id: 'x', name: 'No-bp', hsp: [18, 10, 7] as HSP }];
    const s = searchBlends(base({ candidates: cands, maxBoilingPoint: 120, minBoilingPoint: 60 }));
    const ids = new Set(s.results.flatMap((r) => r.components.map((c) => c.id)));
    expect(ids.has('ace')).toBe(false); // 56 °C < 60
    expect(ids.has('dmso')).toBe(false); // 189 °C > 120
    expect(ids.has('x')).toBe(false);
    expect(s.excluded.find((e) => e.id === 'x')!.reason).toMatch(/unknown/);
    expect(s.excluded.find((e) => e.id === 'ace')!.reason).toMatch(/< 60/);
    expect(s.excluded.find((e) => e.id === 'dmso')!.reason).toMatch(/> 120/);
    expect(s.poolSize).toBe(cands.length - s.excluded.length);
  });

  it('excludes flagged and user-excluded solvents', () => {
    const s = searchBlends(base({ excludeFlags: ['reprotoxic'], excludeIds: ['tol'] }));
    const ids = new Set(s.results.flatMap((r) => r.components.map((c) => c.id)));
    for (const id of ['nmp', 'hex', 'tol']) expect(ids.has(id)).toBe(false);
    expect(s.excluded.map((e) => e.id).sort()).toEqual(['hex', 'nmp', 'tol']);
  });

  it('enforces min/max fraction per component as constraints', () => {
    const s = searchBlends(base({ componentCounts: [2, 3], minFraction: 0.1, maxFraction: 0.6 }));
    expect(s.results.length).toBeGreaterThan(0);
    for (const r of s.results) {
      expect(r.components.length).toBeGreaterThanOrEqual(2);
      for (const c of r.components) {
        expect(c.fraction).toBeGreaterThanOrEqual(0.1 - 1e-9);
        expect(c.fraction).toBeLessThanOrEqual(0.6 + 1e-9);
      }
    }
    // per-solvent cap: DMSO at most 20 %, and singles respect it
    const capped = POOL.map((p) => (p.id === 'dmso' ? { ...p, maxFraction: 0.2 } : p));
    const s2 = searchBlends(base({ candidates: capped }));
    for (const r of s2.results) {
      const d = r.components.find((c) => c.id === 'dmso');
      if (d) expect(d.fraction).toBeLessThanOrEqual(0.2 + 1e-9);
    }
  });

  it('filters by ΔP, Ra and RED, and by immiscible pairs', () => {
    const s = searchBlends(base({ maxDeltaP: 5, maxRa: 3, maxRED: 0.3 }));
    for (const r of s.results) {
      expect(r.deltaP).toBeLessThanOrEqual(5);
      expect(r.ra).toBeLessThanOrEqual(3);
      expect(r.red!).toBeLessThanOrEqual(0.3);
    }
    const s2 = searchBlends(base({ componentCounts: [2], immisciblePairs: [['tol', 'eth']] }));
    expect(s2.results.some((r) => r.key === 'eth|tol')).toBe(false);
    expect(() => searchBlends(base({ r0: undefined, maxRED: 1 }))).toThrow(/R0/);
  });

  it('cost weight trades distance for price (objective = Ra² + w·cost)', () => {
    const plain = searchBlends(base({ componentCounts: [2], topN: 1 })).results[0]!;
    const cheap = searchBlends(base({ componentCounts: [2], topN: 1, costWeight: 50 })).results[0]!;
    expect(cheap.cost!).toBeLessThan(plain.cost!);
    expect(cheap.objective).toBeCloseTo(cheap.ra ** 2 + 50 * cheap.cost!, 9);
    expect(() => searchBlends(base({ costWeight: -1 }))).toThrow();
    const noCost = POOL.map((p, i) => (i === 0 ? { ...p, cost: undefined } : p));
    expect(searchBlends(base({ candidates: noCost, costWeight: 1 })).excluded[0]!.reason).toMatch(
      /cost/,
    );
  });

  it('legacy sort orders by ΔP, then Ra, then health index', () => {
    const { results } = searchBlends(base({ sort: 'legacy' }));
    for (let i = 1; i < results.length; i++) {
      const a = results[i - 1]!;
      const b = results[i]!;
      expect(a.deltaP <= b.deltaP).toBe(true);
      if (a.deltaP === b.deltaP) expect(a.ra).toBeLessThanOrEqual(b.ra);
    }
  });

  it('truncates to topN and reports progress through the generator', () => {
    const s = searchBlends(base({ topN: 3 }));
    expect(s.results).toHaveLength(3);
    const gen = blendSearchSteps(base(), 10);
    const progress: number[] = [];
    let step = gen.next();
    while (!step.done) {
      progress.push(step.value.done);
      step = gen.next();
    }
    expect(progress.at(-1)).toBe(countSets(7, [1, 2, 3]));
    expect(progress.length).toBeGreaterThan(3);
    const calls: number[] = [];
    searchBlends(base(), (p) => calls.push(p.done));
    expect(calls.length).toBeGreaterThan(0);
  });

  it('handles larger random pools (4 components) consistently with brute force', () => {
    const rand = mulberry32(5);
    const cands: CandidateSolvent[] = Array.from({ length: 9 }, (_, i) => ({
      id: `s${i}`,
      name: `S${i}`,
      hsp: [14 + rand() * 7, rand() * 16, rand() * 20],
    }));
    const target: HSP = [17, 7, 9];
    const s = searchBlends({ target, candidates: cands, componentCounts: [4], topN: 1 });
    let best = Infinity;
    for (const idx of combinations(9, 4)) {
      best = Math.min(best, solveBlendQP({ points: idx.map((i) => cands[i]!.hsp), target })!.ra);
    }
    expect(s.results[0]!.ra).toBeCloseTo(best, 10);
    expect(s.results[0]!.red).toBeUndefined();
  });

  it('validates the configuration', () => {
    expect(() => searchBlends(base({ componentCounts: [] }))).toThrow();
    expect(() => searchBlends(base({ componentCounts: [5] }))).toThrow();
    expect(() => searchBlends(base({ minFraction: 0.7, maxFraction: 0.5 }))).toThrow();
    expect(() => searchBlends(base({ candidates: [POOL[0]!, POOL[0]!] }))).toThrow(/Duplicate/);
    expect(() => searchBlends(base({ target: [-1, 0, 0] }))).toThrow();
  });
});

describe('combinatorics helpers', () => {
  it('combinations follow itertools order and binomial matches', () => {
    expect([...combinations(4, 2)]).toEqual([
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ]);
    expect([...combinations(3, 0)]).toEqual([[]]);
    expect([...combinations(2, 3)]).toEqual([]);
    expect(binomial(234, 3)).toBe(2108184);
    expect(binomial(5, 7)).toBe(0);
    expect(() => binomial(-1, 2)).toThrow();
  });
});
