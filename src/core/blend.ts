/**
 * Solvent blends: volume-fraction mixing rule and related helpers.
 *
 * References
 * - Hansen, C. M. (2007). *Hansen Solubility Parameters: A User's Handbook*, 2nd ed.,
 *   ch. 1 (linear mixing of HSP by volume fraction).
 * - Durkee, J. (2007). Use of Hansen solubility parameters to identify cleaning
 *   applications for "designer" solvents. In Hansen (2007), ch. 19.
 * - Jabbari, M. et al. (2018). *J. Inform. Tech. Softw. Eng.* 8: 242,
 *   doi:10.4172/2165-7866.1000242, Eqs. (2)–(3).
 */
import { assertHSP } from './hsp';
import type { HSP } from './types';

/** Absolute tolerance on Σφ = 1 for user-supplied fractions. */
export const FRACTION_SUM_TOL = 1e-9;

/** Throws unless every fraction is finite, in [0, 1], and they sum to 1 within {@link FRACTION_SUM_TOL}. */
export function assertFractions(fractions: readonly number[], expectedLength?: number): void {
  if (fractions.length === 0) throw new Error('At least one volume fraction is required.');
  if (expectedLength !== undefined && fractions.length !== expectedLength) {
    throw new Error(
      `Expected ${expectedLength} volume fractions, got ${fractions.length}. One fraction per component is needed.`,
    );
  }
  let sum = 0;
  for (const f of fractions) {
    if (!Number.isFinite(f) || f < 0 || f > 1) {
      throw new Error('Volume fractions must be numbers between 0 and 1.');
    }
    sum += f;
  }
  if (Math.abs(sum - 1) > FRACTION_SUM_TOL) {
    throw new Error(`Volume fractions must sum to 1 (got ${sum.toPrecision(12)}).`);
  }
}

/**
 * HSP of a blend by the linear volume-fraction mixing rule:
 *
 *   δ_mix,k = Σᵢ φᵢ · δᵢ,k     for k ∈ {D, P, H},   φᵢ ≥ 0,  Σφᵢ = 1
 *
 * This is the standard approximation (ideal mixing, no volume change on mixing).
 * Invalid fractions are rejected rather than silently renormalised.
 * Reference: Hansen (2007), ch. 1; Jabbari et al. (2018), Eq. (2).
 */
export function blendHSP(components: readonly HSP[], fractions: readonly number[]): HSP {
  if (components.length === 0) throw new Error('A blend needs at least one component.');
  components.forEach((h, i) => assertHSP(h, `Component ${i + 1}`));
  assertFractions(fractions, components.length);
  return mixUnchecked(components, fractions);
}

/** Linear mixing without validation (hot path for solvers). */
export function mixUnchecked(components: readonly HSP[], fractions: readonly number[]): HSP {
  let d = 0;
  let p = 0;
  let h = 0;
  for (let i = 0; i < components.length; i++) {
    const c = components[i]!;
    const f = fractions[i]!;
    d += f * c[0];
    p += f * c[1];
    h += f * c[2];
  }
  return [d, p, h];
}

/**
 * Converts mass (weight) fractions to volume fractions, assuming no volume change on
 * mixing:
 *
 *   φᵢ = (wᵢ / ρᵢ) / Σⱼ (wⱼ / ρⱼ)
 *
 * Reference: Jabbari et al. (2018), Eq. (3); Hansen (2007), ch. 1.
 * @param massFractions wᵢ ≥ 0 (renormalised to sum to 1)
 * @param densities ρᵢ > 0 (any consistent unit)
 */
export function massToVolumeFractions(
  massFractions: readonly number[],
  densities: readonly number[],
): number[] {
  if (massFractions.length !== densities.length || massFractions.length === 0) {
    throw new Error('Mass fractions and densities must be non-empty and the same length.');
  }
  const v = massFractions.map((w, i) => {
    const rho = densities[i]!;
    if (!Number.isFinite(w) || w < 0) throw new Error('Mass fractions must be finite and ≥ 0.');
    if (!Number.isFinite(rho) || rho <= 0) throw new Error('Densities must be finite and > 0.');
    return w / rho;
  });
  const total = v.reduce((a, b) => a + b, 0);
  if (total <= 0) throw new Error('At least one mass fraction must be > 0.');
  return v.map((x) => x / total);
}

/** Inverse of {@link massToVolumeFractions}: wᵢ = φᵢρᵢ / Σ φⱼρⱼ. */
export function volumeToMassFractions(
  volumeFractions: readonly number[],
  densities: readonly number[],
): number[] {
  if (volumeFractions.length !== densities.length || volumeFractions.length === 0) {
    throw new Error('Volume fractions and densities must be non-empty and the same length.');
  }
  const m = volumeFractions.map((phi, i) => {
    const rho = densities[i]!;
    if (!Number.isFinite(phi) || phi < 0)
      throw new Error('Volume fractions must be finite and ≥ 0.');
    if (!Number.isFinite(rho) || rho <= 0) throw new Error('Densities must be finite and > 0.');
    return phi * rho;
  });
  const total = m.reduce((a, b) => a + b, 0);
  if (total <= 0) throw new Error('At least one volume fraction must be > 0.');
  return m.map((x) => x / total);
}

/**
 * ΔP miscibility heuristic of Jabbari et al. (2018, 2019):
 *
 *   ΔP = max(δP) − min(δP)   over the blend's components
 *
 * A small ΔP was assumed to lower the chance that the components are immiscible. This is
 * a heuristic only: δP similarity does **not** establish miscibility.
 * Following the papers, every component of the set counts, including φ = 0.
 */
export function deltaP(components: readonly HSP[]): number {
  if (components.length === 0) throw new Error('ΔP needs at least one component.');
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of components) {
    if (c[1] < lo) lo = c[1];
    if (c[1] > hi) hi = c[1];
  }
  return hi - lo;
}
