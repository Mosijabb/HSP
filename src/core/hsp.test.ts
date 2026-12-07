import { describe, expect, it } from 'vitest';
import {
  assertHSP,
  assertRadius,
  classifyRED,
  fromScaled,
  hansenDistance,
  raSquared,
  redToSphere,
  relativeEnergyDifference,
  toScaled,
  totalParameter,
} from './hsp';

describe('Hansen distance Ra (hand-checked)', () => {
  it('is zero for identical points', () => {
    expect(hansenDistance([17, 8, 9], [17, 8, 9])).toBe(0);
  });

  it('weights δD by 4 in Ra² (ΔδD = 1 → Ra = 2; ΔδP or ΔδH = 1 → Ra = 1)', () => {
    expect(hansenDistance([18, 8, 9], [17, 8, 9])).toBe(2);
    expect(hansenDistance([17, 9, 9], [17, 8, 9])).toBe(1);
    expect(hansenDistance([17, 8, 10], [17, 8, 9])).toBe(1);
  });

  it('toluene ↔ acetone: Ra² = 4·2.5² + 9² + 5² = 131', () => {
    // toluene (18.0, 1.4, 2.0), acetone (15.5, 10.4, 7.0) – Hansen (2007) Appendix A
    expect(raSquared([18.0, 1.4, 2.0], [15.5, 10.4, 7.0])).toBeCloseTo(131, 12);
    expect(hansenDistance([18.0, 1.4, 2.0], [15.5, 10.4, 7.0])).toBeCloseTo(11.445523142259598, 12);
  });

  it('is symmetric', () => {
    const a = [18.4, 6.3, 13.7] as const;
    const b = [15.8, 8.8, 19.4] as const;
    expect(hansenDistance(a, b)).toBe(hansenDistance(b, a));
  });

  it('PA66 ↔ cyclohexanol: Ra² = 4·1.1² + 1² + 1.3² = 7.53, RED = Ra/6.5', () => {
    const ra = hansenDistance([18.5, 5.1, 12.2], [17.4, 4.1, 13.5]);
    expect(ra * ra).toBeCloseTo(7.53, 12);
    expect(relativeEnergyDifference(ra, 6.5)).toBeCloseTo(0.4221668529, 9);
    expect(redToSphere([17.4, 4.1, 13.5], { center: [18.5, 5.1, 12.2], r0: 6.5 })).toBeCloseTo(
      0.4221668529,
      9,
    );
  });

  it('rejects invalid coordinates', () => {
    expect(() => hansenDistance([Number.NaN, 0, 0], [0, 0, 0])).toThrow(/finite/);
    expect(() => hansenDistance([-1, 0, 0], [0, 0, 0])).toThrow(/outside/);
    expect(() => hansenDistance([0, 0, 101], [0, 0, 0])).toThrow(/outside/);
    expect(() => assertHSP([1, 2] as unknown as [number, number, number])).toThrow(/three/);
    expect(() => assertHSP(['1', 2, 3] as unknown as [number, number, number])).toThrow(/finite/);
  });
});

describe('RED and classification', () => {
  it('RED = Ra / R0', () => {
    expect(relativeEnergyDifference(3, 6)).toBe(0.5);
    expect(relativeEnergyDifference(0, 6)).toBe(0);
  });

  it('rejects invalid radii and distances', () => {
    for (const r0 of [0, -1, Number.NaN, Infinity]) {
      expect(() => relativeEnergyDifference(1, r0)).toThrow(/R0/);
      expect(() => assertRadius(r0)).toThrow();
    }
    expect(() => relativeEnergyDifference(-1, 5)).toThrow(/Ra/);
    expect(() => relativeEnergyDifference(Number.NaN, 5)).toThrow(/Ra/);
  });

  it('classifies RED < 1 good, = 1 borderline, > 1 poor (spec §3.2)', () => {
    expect(classifyRED(0.3)).toBe('good');
    expect(classifyRED(0.999999)).toBe('good');
    expect(classifyRED(1)).toBe('borderline');
    expect(classifyRED(1 + 1e-12)).toBe('borderline');
    expect(classifyRED(1.000001)).toBe('poor');
  });

  it('supports a wider borderline band', () => {
    expect(classifyRED(0.96, 0.05)).toBe('borderline');
    expect(classifyRED(1.04, 0.05)).toBe('borderline');
    expect(classifyRED(0.94, 0.05)).toBe('good');
    expect(classifyRED(1.06, 0.05)).toBe('poor');
    expect(() => classifyRED(-0.1)).toThrow();
    expect(() => classifyRED(1, -1)).toThrow();
  });
});

describe('derived quantities', () => {
  it('δT of water (15.5, 16.0, 42.3) = √2285.54', () => {
    expect(totalParameter([15.5, 16.0, 42.3])).toBeCloseTo(Math.sqrt(2285.54), 12);
  });

  it('Ra-scaled coordinates make Ra Euclidean', () => {
    const a = [18.0, 1.4, 2.0] as const;
    const b = [15.5, 10.4, 7.0] as const;
    const sa = toScaled(a);
    const sb = toScaled(b);
    const euclid = Math.hypot(sa[0] - sb[0], sa[1] - sb[1], sa[2] - sb[2]);
    expect(euclid).toBeCloseTo(hansenDistance(a, b), 12);
    expect(fromScaled(sa)).toEqual(a);
  });
});
