import { describe, expect, it } from 'vitest';
import {
  assertFractions,
  blendHSP,
  deltaP,
  massToVolumeFractions,
  mixUnchecked,
  volumeToMassFractions,
} from './blend';

describe('linear volume-fraction mixing', () => {
  it('50:50 toluene/acetone is the coordinate midpoint (16.75, 5.9, 4.5)', () => {
    const h = blendHSP(
      [
        [18.0, 1.4, 2.0],
        [15.5, 10.4, 7.0],
      ],
      [0.5, 0.5],
    );
    expect(h[0]).toBeCloseTo(16.75, 12);
    expect(h[1]).toBeCloseTo(5.9, 12);
    expect(h[2]).toBeCloseTo(4.5, 12);
  });

  it('reproduces PA11 paper Table 2 record 1 by hand (Jabbari 2019)', () => {
    // butyric acid 15.142 %, cyclohexanol 63.459 %, cyclohexyl chloride 21.399 %
    const h = blendHSP(
      [
        [14.9, 4.1, 10.6],
        [17.4, 4.1, 13.5],
        [17.3, 5.5, 2.0],
      ],
      [0.15142, 0.63459, 0.21399],
    );
    expect(h[0]).toBeCloseTo(17.0, 3);
    expect(h[1]).toBeCloseTo(4.4, 3);
    expect(h[2]).toBeCloseTo(10.6, 3);
  });

  it('supports up to four components', () => {
    const h = blendHSP(
      [
        [10, 0, 0],
        [20, 0, 0],
        [10, 10, 0],
        [10, 0, 10],
      ],
      [0.25, 0.25, 0.25, 0.25],
    );
    expect(h).toEqual([12.5, 2.5, 2.5]);
  });

  it('rejects fractions that do not sum to 1, are negative, or mismatch in length', () => {
    const c = [
      [1, 1, 1],
      [2, 2, 2],
    ] as const;
    expect(() => blendHSP(c, [0.4, 0.4])).toThrow(/sum to 1/);
    expect(() => blendHSP(c, [-0.1, 1.1])).toThrow(/between 0 and 1/);
    expect(() => blendHSP(c, [1])).toThrow(/Expected 2/);
    expect(() => blendHSP([], [])).toThrow(/at least one/);
    expect(() => assertFractions([])).toThrow();
    expect(() => assertFractions([Number.NaN, 1])).toThrow();
    expect(() => blendHSP([[1, 1, -1]], [1])).toThrow(/Component 1/);
  });

  it('mixUnchecked matches blendHSP', () => {
    const c = [
      [18.4, 6.3, 13.7],
      [15.8, 8.8, 19.4],
    ] as const;
    expect(mixUnchecked(c, [0.3, 0.7])).toEqual(blendHSP(c, [0.3, 0.7]));
  });
});

describe('mass ↔ volume fractions (Jabbari 2018 Eq. 3)', () => {
  it('50 wt% water (ρ 1.0) + 50 wt% ethanol (ρ 0.789)', () => {
    const phi = massToVolumeFractions([0.5, 0.5], [1.0, 0.789]);
    expect(phi[0]).toBeCloseTo(0.5 / (0.5 + 0.5 / 0.789), 12);
    expect(phi[0]! + phi[1]!).toBeCloseTo(1, 12);
    expect(phi[0]).toBeCloseTo(0.441029, 6);
  });

  it('round-trips', () => {
    const w = [0.2, 0.5, 0.3];
    const rho = [0.87, 1.1, 0.79];
    const back = volumeToMassFractions(massToVolumeFractions(w, rho), rho);
    back.forEach((v, i) => expect(v).toBeCloseTo(w[i]!, 12));
  });

  it('validates input', () => {
    expect(() => massToVolumeFractions([0.5], [1, 2])).toThrow();
    expect(() => massToVolumeFractions([0.5, 0.5], [1, 0])).toThrow(/Densities/);
    expect(() => massToVolumeFractions([-1, 2], [1, 1])).toThrow(/Mass/);
    expect(() => massToVolumeFractions([0, 0], [1, 1])).toThrow(/> 0/);
    expect(() => volumeToMassFractions([0.5], [1, 2])).toThrow();
    expect(() => volumeToMassFractions([0.5, 0.5], [1, -1])).toThrow(/Densities/);
    expect(() => volumeToMassFractions([Number.NaN, 1], [1, 1])).toThrow(/Volume/);
    expect(() => volumeToMassFractions([0, 0], [1, 1])).toThrow(/> 0/);
  });
});

describe('ΔP heuristic', () => {
  it('is max δP − min δP (PA11 record 1: 5.5 − 4.1 = 1.4)', () => {
    expect(
      deltaP([
        [14.9, 4.1, 10.6],
        [17.4, 4.1, 13.5],
        [17.3, 5.5, 2.0],
      ]),
    ).toBeCloseTo(1.4, 12);
    expect(deltaP([[1, 3, 1]])).toBe(0);
    expect(() => deltaP([])).toThrow();
  });
});
