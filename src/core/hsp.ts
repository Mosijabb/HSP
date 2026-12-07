/**
 * Hansen distance, relative energy difference (RED) and classification.
 *
 * References
 * - Hansen, C. M. (2007). *Hansen Solubility Parameters: A User's Handbook*, 2nd ed.
 *   CRC Press, Boca Raton. Chapter 1.
 * - Hansen, C. M.; Skaarup, K. (1967). The three dimensional solubility parameter –
 *   key to paint component affinities III. *J. Paint Technol.* 39(511), 511–514
 *   (origin of the factor 4 on the dispersion term).
 */
import type { HSP, REDClass, Sphere } from './types';

/** Practical bound used for input validation (MPa^0.5). Real substances are < 50. */
export const HSP_MAX = 100;

/**
 * Throws if `h` is not a valid HSP vector: three finite numbers in [0, HSP_MAX].
 * @param label Prefix for the error message (e.g. a solvent name).
 */
export function assertHSP(h: HSP, label = 'HSP'): void {
  if (!Array.isArray(h) || h.length !== 3) {
    throw new Error(`${label}: expected three values (δD, δP, δH).`);
  }
  const names = ['δD', 'δP', 'δH'] as const;
  for (let k = 0; k < 3; k++) {
    const v = h[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`${label}: ${names[k]} must be a finite number.`);
    }
    if (v < 0 || v > HSP_MAX) {
      throw new Error(`${label}: ${names[k]} = ${v} is outside 0–${HSP_MAX} MPa½.`);
    }
  }
}

/** Throws if `r0` is not a finite, strictly positive radius. */
export function assertRadius(r0: number, label = 'R0'): void {
  if (typeof r0 !== 'number' || !Number.isFinite(r0) || r0 <= 0) {
    throw new Error(`${label} must be a finite number > 0 MPa½.`);
  }
}

/**
 * Squared Hansen distance between two points:
 *
 *   Ra² = 4(δD₁ − δD₂)² + (δP₁ − δP₂)² + (δH₁ − δH₂)²
 *
 * The factor 4 on the dispersion term was found empirically to turn the solubility
 * region into a sphere (Hansen & Skaarup 1967; Hansen 2007, ch. 1).
 * No validation is done (hot path); use {@link hansenDistance} for checked input.
 */
export function raSquared(a: HSP, b: HSP): number {
  const dD = a[0] - b[0];
  const dP = a[1] - b[1];
  const dH = a[2] - b[2];
  return 4 * dD * dD + dP * dP + dH * dH;
}

/**
 * Hansen distance Ra (MPa^0.5):
 *
 *   Ra = √[ 4(δD₁ − δD₂)² + (δP₁ − δP₂)² + (δH₁ − δH₂)² ]
 *
 * Reference: Hansen (2007), ch. 1.
 * @throws if either argument is not a valid HSP vector.
 */
export function hansenDistance(a: HSP, b: HSP): number {
  assertHSP(a, 'First point');
  assertHSP(b, 'Second point');
  return Math.sqrt(raSquared(a, b));
}

/**
 * Relative energy difference:
 *
 *   RED = Ra / R0
 *
 * RED < 1: inside the solubility sphere (expected good solvent); RED > 1: outside.
 * Reference: Hansen (2007), ch. 1.
 * @throws if `r0` is not finite and positive, or `ra` is negative / not finite.
 */
export function relativeEnergyDifference(ra: number, r0: number): number {
  assertRadius(r0);
  if (!Number.isFinite(ra) || ra < 0) throw new Error('Ra must be a finite number ≥ 0.');
  return ra / r0;
}

/** RED of a point with respect to a sphere: Ra(point, centre) / R0. */
export function redToSphere(point: HSP, sphere: Sphere): number {
  return relativeEnergyDifference(hansenDistance(point, sphere.center), sphere.r0);
}

/** Default half-width of the "borderline" band around RED = 1 (pure floating-point tolerance). */
export const RED_BORDERLINE_EPS = 1e-9;

/**
 * Classifies a RED value (spec §3.2):
 *
 *   good        RED < 1 − b
 *   borderline  |RED − 1| ≤ b
 *   poor        RED > 1 + b
 *
 * The default band b = 1e-9 implements "RED = 1 is borderline" up to rounding error.
 * A wider band (e.g. 0.05) can be chosen to mark a visible borderline zone.
 */
export function classifyRED(red: number, band: number = RED_BORDERLINE_EPS): REDClass {
  if (!Number.isFinite(red) || red < 0) throw new Error('RED must be a finite number ≥ 0.');
  if (!Number.isFinite(band) || band < 0) throw new Error('Borderline band must be ≥ 0.');
  if (red < 1 - band) return 'good';
  if (red > 1 + band) return 'poor';
  return 'borderline';
}

/**
 * Total (Hildebrand-equivalent) solubility parameter:
 *
 *   δT = √(δD² + δP² + δH²)
 *
 * Reference: Hansen (2007), ch. 1.
 */
export function totalParameter(h: HSP): number {
  return Math.hypot(h[0], h[1], h[2]);
}

/**
 * Maps a point to "Ra-scaled" coordinates (2δD, δP, δH). In this space the Hansen
 * distance is plain Euclidean distance, so the solubility region is a true sphere of
 * radius R0. Used for plots ("true Ra-scaled view") and by the blend solver.
 */
export function toScaled(h: HSP): HSP {
  return [2 * h[0], h[1], h[2]];
}

/** Inverse of {@link toScaled}. */
export function fromScaled(s: HSP): HSP {
  return [s[0] / 2, s[1], s[2]];
}
