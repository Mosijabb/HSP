import { describe, expect, it } from 'vitest';
import {
  desirabilityLoss,
  evaluateSphere,
  fitSphere,
  legacyFitObjective,
  optimalRadiusDesirability,
  optimalRadiusLegacy,
  type FitPoint,
} from './fit';
import { raSquared } from './hsp';
import { mulberry32 } from './math';
import type { HSP } from './types';

/** Independent re-implementation of HSPiPy's DATAFIT (hspipy/core/utils.py, binary labels). */
function hspipyDatafit(points: readonly FitPoint[], c: HSP, r0: number): number {
  let logSum = 0;
  for (const p of points) {
    const dist = Math.sqrt(raSquared(p.hsp, c));
    const delta = dist - r0;
    let fit = 1;
    if (p.score === 1 && delta > 0) fit = Math.exp(-delta);
    if (p.score === 0 && delta < 0) fit = Math.exp(delta);
    logSum += Math.log(Math.max(fit, 1e-12));
  }
  return Math.exp(logSum / points.length);
}

function synthetic(
  seed: number,
  n: number,
  center: HSP,
  r0: number,
  flip: number[] = [],
): FitPoint[] {
  const rand = mulberry32(seed);
  return Array.from({ length: n }, (_, i) => {
    const hsp: HSP = [14 + rand() * 8, rand() * 18, rand() * 22];
    let good = Math.sqrt(raSquared(hsp, center)) < r0;
    if (flip.includes(i)) good = !good;
    return { name: `S${i}`, hsp, score: good ? 1 : 0 };
  });
}

describe('optimal radius for a fixed centre', () => {
  it('desirability: the smallest minimiser is the ⌈Σs⌉-th smallest distance', () => {
    expect(optimalRadiusDesirability([1, 2, 3, 4], [1, 1, 0, 0], 0.5, 20)).toEqual({
      r0: 2,
      loss: 0,
    });
    // one error either way: R0 = 2 and R0 = 3 tie at loss 1/4 → smallest R0
    expect(optimalRadiusDesirability([1, 2, 3, 4], [1, 0, 1, 0], 0.5, 20)).toEqual({
      r0: 2,
      loss: 0.25,
    });
    // graded 0.5 score sits on the surface
    expect(optimalRadiusDesirability([1, 2, 3], [1, 0.5, 0], 0.5, 20).r0).toBe(2);
    // clamping to the search box
    expect(optimalRadiusDesirability([1, 2, 3, 4], [1, 1, 0, 0], 2.5, 20).r0).toBe(2.5);
    expect(optimalRadiusDesirability([1, 2, 30, 40], [1, 1, 1, 0], 0.5, 20).r0).toBe(20);
  });

  it('desirability: matches a dense scan over R0 on random data', () => {
    const rand = mulberry32(11);
    for (let t = 0; t < 40; t++) {
      const n = 5 + Math.floor(rand() * 20);
      const ra = Array.from({ length: n }, () => rand() * 15);
      const s = Array.from({ length: n }, () => (rand() < 0.2 ? 0.5 : rand() < 0.5 ? 1 : 0));
      if (!s.some((v) => v > 0)) s[0] = 1;
      const { r0, loss } = optimalRadiusDesirability(ra, s, 1, 25);
      let scanMin = Infinity;
      for (let x = 1; x <= 25; x += 0.001) scanMin = Math.min(scanMin, desirabilityLoss(ra, s, x));
      expect(loss).toBeLessThanOrEqual(scanMin + 1e-12);
      if (r0 > 1) expect(desirabilityLoss(ra, s, r0 - 1e-6)).toBeGreaterThan(loss);
    }
  });

  it('legacy: matches a dense scan of misclassified + 0.01·R0', () => {
    const rand = mulberry32(12);
    for (let t = 0; t < 40; t++) {
      const n = 5 + Math.floor(rand() * 20);
      const ra = Array.from({ length: n }, () => rand() * 14 + 0.5);
      const s = Array.from({ length: n }, () => (rand() < 0.5 ? 1 : 0));
      const { r0, value } = optimalRadiusLegacy(ra, s, 1, 15);
      let scanMin = Infinity;
      for (let x = 1; x <= 15; x += 0.0005)
        scanMin = Math.min(scanMin, legacyFitObjective(ra, s, x));
      expect(value).toBeLessThanOrEqual(scanMin + 1e-9);
      expect(value).toBeCloseTo(legacyFitObjective(ra, s, r0), 12);
    }
  });
});

describe('fitSphere – desirability (default)', () => {
  const truth: HSP = [18, 9, 8];
  const data = synthetic(3, 40, truth, 7);

  it('separates noiseless data perfectly (DATAFIT = 1, no errors)', () => {
    const fit = fitSphere(data);
    expect(fit.objective).toBe('desirability');
    expect(fit.dataFit).toBeCloseTo(1, 6);
    expect(fit.misclassified).toHaveLength(0);
    expect(fit.accuracy).toBe(1);
    expect(fit.nGood + fit.nBad).toBe(40);
    // every good solvent inside (or on) the fitted sphere, every bad one outside
    for (const p of fit.points) {
      if (p.score === 1) expect(p.red).toBeLessThanOrEqual(1 + 1e-9);
      else expect(p.red).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  });

  it('reports DATAFIT exactly as HSPiPy defines it', () => {
    const noisy = synthetic(5, 35, truth, 7, [2, 9]);
    const fit = fitSphere(noisy);
    expect(fit.dataFit).toBeCloseTo(hspipyDatafit(noisy, fit.center, fit.r0), 12);
    expect(fit.objectiveValue).toBeCloseTo(1 - fit.dataFit, 12);
  });

  it('with flipped labels: DATAFIT < 1, errors listed, and the optimum beats perturbations', () => {
    const noisy = synthetic(5, 35, truth, 7, [2, 9]);
    const fit = fitSphere(noisy);
    expect(fit.dataFit).toBeLessThan(1);
    expect(fit.misclassified.length).toBeGreaterThanOrEqual(1);
    expect(fit.misclassified.length).toBeLessThanOrEqual(4);
    const rand = mulberry32(99);
    for (let k = 0; k < 200; k++) {
      const c: HSP = [
        fit.center[0] + (rand() - 0.5) * 0.4,
        fit.center[1] + (rand() - 0.5) * 0.4,
        fit.center[2] + (rand() - 0.5) * 0.4,
      ];
      const r = fit.r0 + (rand() - 0.5) * 0.4;
      expect(hspipyDatafit(noisy, c, r)).toBeLessThanOrEqual(fit.dataFit + 1e-9);
    }
  });

  it('is deterministic for a given seed and records a monotone convergence trace', () => {
    const a = fitSphere(data, { seed: 7 });
    const b = fitSphere(data, { seed: 7 });
    expect(a.center).toEqual(b.center);
    expect(a.r0).toBe(b.r0);
    const de = a.trace.filter((t) => t.phase === 'DE').map((t) => t.value);
    expect(de.length).toBeGreaterThan(1);
    for (let i = 1; i < de.length; i++) expect(de[i]!).toBeGreaterThanOrEqual(de[i - 1]! - 1e-12);
    expect(a.trace.at(-1)!.phase).toBe('NM');
    expect(a.evaluations).toBeGreaterThan(100);
  });

  it('reports progress per generation', () => {
    const seen: number[] = [];
    fitSphere(data, { maxGenerations: 5, onProgress: (g) => seen.push(g) });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toBe(1);
  });

  it('handles graded scores (0.5 = partial → pulled to the surface)', () => {
    // solvents close to the true surface are reported as "partial"
    const graded = data.map((p) => {
      const red = Math.sqrt(raSquared(p.hsp, truth)) / 7;
      return Math.abs(red - 1) < 0.15 ? { ...p, score: 0.5 } : p;
    });
    expect(graded.some((p) => p.score === 0.5)).toBe(true);
    const fit = fitSphere(graded);
    expect(fit.dataFit).toBeGreaterThan(0.95);
    // a partial solvent off the surface costs half of a binary error: A = e^{−0.5·d}
    const ev = evaluateSphere(
      [{ name: 'p', hsp: [18, 13, 8], score: 0.5 }, ...data.slice(0, 3)],
      [18, 9, 8],
      2,
    );
    expect(ev.points[0]!.desirability).toBeCloseTo(Math.exp(-0.5 * 2), 12);
  });

  it('validates input', () => {
    expect(() => fitSphere(data.slice(0, 2))).toThrow(/At least 3/);
    expect(() => fitSphere(data.map((p) => ({ ...p, score: 0 })))).toThrow(/good/);
    expect(() => fitSphere([...data.slice(0, 3), { name: 'x', hsp: [1, 1, 1], score: 2 }])).toThrow(
      /between 0 and 1/,
    );
    expect(() =>
      fitSphere([...data.slice(0, 3), { name: 'x', hsp: [Number.NaN, 1, 1], score: 1 }]),
    ).toThrow(/finite/);
    expect(() =>
      fitSphere(data, { bounds: { dD: [10, 30], dP: [0, 30], dH: [0, 30], r0: [0, 5] } }),
    ).toThrow(/R0 bounds/);
  });
});

describe('reference: Abbott (2013) HSP_Calculations.xlsx, "HSP Sphere" example', () => {
  // 22 scored solvents and the sphere found there by Excel Solver: (18.2002, 9.6375, 8.2316),
  // R 7.0563, Fit 1, nothing wrongly inside or outside. Solvent values as in that workbook.
  const G = 1;
  const B = 0;
  const data: FitPoint[] = (
    [
      ['Acetone', 15.5, 10.4, 7, G],
      ['Acetonitrile', 15.3, 18, 6.1, B],
      ['Benzene', 18.4, 0, 2, B],
      ['Chloroform', 17.8, 3.1, 5.7, G],
      ['m-Cresol', 18.5, 6.5, 13.7, G],
      ['Cyclohexane', 16.8, 0, 0.2, B],
      ['Diethyl ether', 14.5, 2.9, 4.6, B],
      ['DMSO', 18.4, 16.4, 10.2, G],
      ['1,4-Dioxane', 17.5, 1.8, 9, B],
      ['1,3-Dioxolane', 18.1, 6.6, 9.3, G],
      ['Ethanol', 15.8, 8.8, 19.4, B],
      ['Ethyl acetate', 15.8, 5.3, 7.2, G],
      ['Hexane', 14.9, 0, 0, B],
      ['Isopropyl ether', 15.1, 3.2, 3.2, B],
      ['Methanol', 14.7, 12.3, 22.3, B],
      ['MEK', 16, 9, 5.1, G],
      ['NMP', 18, 12.3, 7.2, G],
      ['Methylene chloride', 17, 7.3, 7.1, G],
      ['DMF', 17.4, 13.7, 11.3, G],
      ['THF', 16.8, 5.7, 8, G],
      ['Toluene', 18, 1.4, 2, B],
      ['Xylene', 17.6, 1, 3.1, B],
    ] as const
  ).map(([name, d, p, h, score]) => ({ name, hsp: [d, p, h] as HSP, score }));

  it("Abbott's sphere is a perfect fit under our DATA FIT", () => {
    const ev = evaluateSphere(data, [18.2002, 9.6375, 8.2316], 7.0564);
    expect(ev.dataFit).toBeCloseTo(1, 9);
    expect(ev.misclassified).toHaveLength(0);
  });

  it('our fit is also perfect, and its R0 is no larger (smallest-sphere tie-break)', () => {
    const fit = fitSphere(data);
    expect(fit.dataFit).toBeGreaterThan(1 - 1e-6);
    expect(fit.misclassified).toHaveLength(0);
    expect(fit.r0).toBeLessThanOrEqual(7.0564 + 1e-6);
  });
});

describe('evaluateSphere', () => {
  it('lists exactly the misclassified solvents for a given sphere', () => {
    const pts: FitPoint[] = [
      { name: 'in-good', hsp: [18, 9, 8], score: 1 },
      { name: 'out-good', hsp: [18, 20, 8], score: 1 },
      { name: 'in-bad', hsp: [18, 10, 8], score: 0 },
      { name: 'out-bad', hsp: [10, 0, 0], score: 0 },
    ];
    const ev = evaluateSphere(pts, [18, 9, 8], 5);
    expect(ev.misclassified.map((p) => p.name).sort()).toEqual(['in-bad', 'out-good']);
    expect(ev.accuracy).toBe(0.5);
    // A = e^{-(11-5)} for out-good, e^{-(5-1)} for in-bad
    expect(ev.dataFit).toBeCloseTo(Math.exp(-(6 + 4) / 4), 12);
    const legacy = evaluateSphere(pts, [18, 9, 8], 5, 'legacy');
    expect(legacy.objectiveValue).toBeCloseTo(2 + 0.05, 12);
  });
});
