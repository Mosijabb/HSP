/**
 * Reference cases from the original VB.NET program (lineage L0), as published in
 * Jabbari et al. (2019), Z. Phys. Chem., doi:10.1515/zpch-2018-1299, Tables 1–2
 * (polyamide 11, target 17.0/4.4/10.6, Rlimit 0.2, max ΔP 8).
 */
import { describe, expect, it } from 'vitest';
import pa11 from './__fixtures__/pa11-jabbari-2019.json';
import { blendHSP, deltaP } from './blend';
import { hansenDistance } from './hsp';
import { legacyHealthIndex } from './legacy';
import { solveBlendQP } from './qp';
import type { HSP } from './types';

type Row = { hsp: number[]; health: number };
const table1 = pa11.table1 as Record<string, Row>;
const target = pa11.target as unknown as HSP;
const complete = pa11.table2.filter((r) => r.complete);

describe('PA11 paper (Jabbari et al. 2019) – reproduction of the original software', () => {
  it('has at least 5 fully specified reference blends', () => {
    expect(complete.length).toBe(20);
  });

  describe.each(complete.map((r) => [r.rank, r] as const))('Table 2 record #%i', (_rank, rec) => {
    const names = rec.components.map((c) => c[0] as string);
    const pct = rec.components.map((c) => c[1] as number);
    const hsps = names.map((n) => table1[n]!.hsp as unknown as HSP);

    it('exact optimum reproduces the published composition (±0.5 percentage points)', () => {
      const sol = solveBlendQP({ points: hsps, target })!;
      sol.fractions.forEach((f, i) => expect(Math.abs(f * 100 - pct[i]!)).toBeLessThan(0.5));
    });

    it('exact Ra is never worse than the published R (3-decimal rounding)', () => {
      const sol = solveBlendQP({ points: hsps, target })!;
      expect(sol.ra).toBeLessThanOrEqual(rec.R + 0.0005);
      expect(sol.ra).toBeLessThanOrEqual(pa11.rLimit);
    });

    it('published composition gives the published mixture HSP and R', () => {
      const phi = pct.map((p) => p / 100);
      const s = phi.reduce((a, b) => a + b, 0);
      const mix = blendHSP(
        hsps,
        phi.map((p) => p / s),
      );
      mix.forEach((v, k) => expect(Math.abs(v - rec.mix[k]!)).toBeLessThan(0.0015));
      expect(Math.abs(hansenDistance(mix, target) - rec.R)).toBeLessThan(0.002);
    });

    it('legacy health index (φ-weighted NFPA) equals the published value', () => {
      const h = legacyHealthIndex(
        pct.map((p) => p / 100),
        names.map((n) => table1[n]!.health),
      )!;
      expect(Math.abs(h - rec.health)).toBeLessThan(0.0006);
    });

    it('ΔP = max δP − min δP equals the published value and is within the limit', () => {
      expect(deltaP(hsps)).toBeCloseTo(rec.deltaP, 9);
      expect(deltaP(hsps)).toBeLessThanOrEqual(pa11.maxDeltaP);
    });
  });

  it('documents the VB.NET enumeration: index-adjacent loops give exactly 81,085 sets for N = 234', () => {
    // loops as printed in Jabbari et al. 2018 (legacy/vbnet-2018-paper/core_excerpt.vb.txt)
    const N = 234;
    let processes = 0;
    for (const off of [4, 3, 2]) {
      for (let i = 0; i <= N - off; i++) for (let j = i + 1; j <= N - off + 1; j++) processes++;
    }
    expect(processes).toBe(81085);
  });
});
