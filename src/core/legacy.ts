/**
 * Legacy models carried over from earlier versions of the HSP Solvent Optimizer
 * (docs/EXISTING_APP.md, docs/DECISIONS.md D5–D6). They are kept so that published or
 * earlier results can be reproduced, and are marked experimental or legacy in the UI.
 *
 * Sources
 * - Jabbari, M. et al. (2018). *J. Inform. Tech. Softw. Eng.* 8: 242,
 *   doi:10.4172/2165-7866.1000242 (health index, ΔP ranking).
 * - Jabbari, M. et al. (2019). *Z. Phys. Chem.* 233, doi:10.1515/zpch-2018-1299.
 * - legacy/desktop-python/hsp_app_v2.py (v2.1): green score, viscosity, temperature
 *   correction, evaporation path, `find_solvents`.
 * - Hansen, C. M.; Beerbower, A. (1971). Solubility parameters. In *Kirk-Othmer
 *   Encyclopedia of Chemical Technology*, Suppl. Vol., 2nd ed., pp. 889–910 (temperature
 *   coefficients); Hansen (2007), ch. 1.
 */
import { combinations } from './math';
import { solveBlendQP } from './qp';
import type { HSP } from './types';

/**
 * Legacy health index (Jabbari et al. 2018, 2019): the volume-fraction-weighted mean
 * NFPA 704 health rating of the components:
 *
 *   H = Σ φᵢ · NFPAᵢ
 *
 * ⚠ Averaging an ordinal hazard scale has no toxicological basis. It is shown only as a
 * labelled legacy column (docs/DECISIONS.md D5). Returns undefined if any component with
 * φ > 0 has no rating.
 */
export function legacyHealthIndex(
  fractions: readonly number[],
  nfpaHealth: readonly (number | undefined)[],
): number | undefined {
  let h = 0;
  for (let i = 0; i < fractions.length; i++) {
    const phi = fractions[i]!;
    const r = nfpaHealth[i];
    if (phi === 0) continue;
    if (r === undefined || !Number.isFinite(r)) return undefined;
    h += phi * r;
  }
  return h;
}

/** Component data needed by the v2.1 green score. */
export interface LegacyGreenInput {
  readonly nfpa: number;
  readonly ghs: number;
  readonly bp: number | null | undefined;
}

/**
 * Desktop v2.1 "green score" (lower = "greener"), as in `_green`:
 *
 *   G = Σ φᵢ · (NFPAᵢ + GHSᵢ + max(0, bpᵢ − 200)/100)
 *
 * A missing boiling point counts as 25 °C. Rounded to 3 decimals, as in v2.1.
 * ⚠ Legacy only; it has no regulatory or toxicological meaning.
 */
export function legacyGreenScore(
  components: readonly LegacyGreenInput[],
  fractions: readonly number[],
): number {
  let g = 0;
  components.forEach((c, i) => {
    g += fractions[i]! * (c.nfpa + c.ghs + Math.max(0, (c.bp ?? 25) - 200) / 100);
  });
  return pyRound(g, 3);
}

/**
 * Blend viscosity by the logarithmic (Arrhenius/Kendall) mixing rule used in v2.1
 * (`_visc`):
 *
 *   ln η_mix = Σ φᵢ ln ηᵢ / Σ φᵢ     (over components with a known viscosity)
 *
 * Rounded to 2 decimals, as in v2.1. Deviation from v2.1: if every component that has a
 * viscosity has φ = 0, the result is undefined. v2.1 raised ZeroDivisionError and
 * aborted the whole search.
 */
export function legacyBlendViscosity(
  viscosities: readonly (number | null | undefined)[],
  fractions: readonly number[],
): number | undefined {
  let num = 0;
  let den = 0;
  let any = false;
  viscosities.forEach((v, i) => {
    if (!v) return; // v2.1 skips falsy viscosities (None and 0)
    any = true;
    num += fractions[i]! * Math.log(v);
    den += fractions[i]!;
  });
  if (!any || den === 0) return undefined;
  return pyRound(Math.exp(num / den), 2);
}

/** Default cubic expansion coefficient used by v2.1 for every solvent (1/K). */
export const LEGACY_ALPHA = 1e-3;

/**
 * Temperature correction of HSP (experimental; v2.1 form). These are the integrated
 * Hansen–Beerbower relations
 *   dδD/dT = −1.25 α δD,   dδP/dT = −0.5 α δP,   dδH/dT = −δH (1.22×10⁻³ + 0.5 α)
 * so that
 *
 *   δD(T) = δD · e^{−1.25 α ΔT}
 *   δP(T) = δP · e^{−0.5 α ΔT}
 *   δH(T) = δH · e^{−(1.22×10⁻³ + 0.5 α) ΔT},     ΔT = T − T_ref
 *
 * v2.1 used α = 1×10⁻³ K⁻¹ for every solvent; pass a solvent-specific α when known.
 * Reference: Hansen & Beerbower (1971); Hansen (2007), ch. 1.
 */
export function temperatureCorrectHSP(
  h: HSP,
  temperatureC: number,
  referenceC = 25,
  alpha = LEGACY_ALPHA,
): HSP {
  if (!Number.isFinite(temperatureC) || !Number.isFinite(referenceC)) {
    throw new Error('Temperatures must be finite numbers (°C).');
  }
  if (!Number.isFinite(alpha) || alpha < 0) throw new Error('α must be a finite number ≥ 0 (1/K).');
  const dT = temperatureC - referenceC;
  if (dT === 0) return h;
  return [
    h[0] * Math.exp(-1.25 * alpha * dT),
    h[1] * Math.exp(-0.5 * alpha * dT),
    h[2] * Math.exp(-(0.00122 + 0.5 * alpha) * dT),
  ];
}

export interface EvaporationComponent {
  readonly hsp: HSP;
  /** Initial volume fraction φᵢ⁰. */
  readonly phi: number;
  /** Relative evaporation rate Eᵢ (n-butyl acetate = 1). v2.1 used 1.0 when unknown. */
  readonly evaporationRate: number;
}

export interface EvaporationPoint {
  /** Dimensionless evaporation progress, 0 (wet) → 1 (dry). */
  readonly t: number;
  /** Remaining liquid composition (renormalised volume fractions). */
  readonly fractions: readonly number[];
  readonly hsp: HSP;
  /** Ra to the target, if a target was given. */
  readonly ra?: number;
}

/**
 * Evaporation path (experimental; v2.1 model, from `make_evap_figure`). This is a
 * first-order, illustrative model of preferential evaporation:
 *
 *   remainingᵢ(t) = φᵢ⁰ · e^{−k·Eᵢ·t},   φᵢ(t) = remainingᵢ(t) / Σⱼ remainingⱼ(t)
 *
 * with k = 12 and t ∈ [0, 1] in `steps` equal steps. The path stops early if the total
 * remaining amount falls below 1e-9. It ignores activity coefficients, azeotropes,
 * temperature and diffusion limits, so it shows tendencies only.
 */
export function evaporationPath(
  components: readonly EvaporationComponent[],
  target?: HSP,
  steps = 60,
  k = 12,
): EvaporationPoint[] {
  if (components.length === 0) throw new Error('Evaporation path needs at least one component.');
  if (!Number.isInteger(steps) || steps < 2) throw new Error('steps must be an integer ≥ 2.');
  const out: EvaporationPoint[] = [];
  for (let s = 0; s < steps; s++) {
    const t = s / (steps - 1);
    const rem = components.map((c) => c.phi * Math.exp(-c.evaporationRate * t * k));
    const total = rem.reduce((a, b) => a + b, 0);
    if (total < 1e-9) break;
    const fractions = rem.map((r) => r / total);
    let d = 0;
    let p = 0;
    let h = 0;
    components.forEach((c, i) => {
      d += fractions[i]! * c.hsp[0];
      p += fractions[i]! * c.hsp[1];
      h += fractions[i]! * c.hsp[2];
    });
    const hsp: HSP = [d, p, h];
    const ra = target
      ? Math.sqrt(4 * (d - target[0]) ** 2 + (p - target[1]) ** 2 + (h - target[2]) ** 2)
      : undefined;
    out.push(ra === undefined ? { t, fractions, hsp } : { t, fractions, hsp, ra });
  }
  return out;
}

/** v2.1 quality label by RED (< 0.4 Excellent, < 0.6 Good, < 0.85 OK, otherwise Borderline). */
export function legacyQualityLabel(red: number): 'Excellent' | 'Good' | 'OK' | 'Borderline' {
  return red < 0.4 ? 'Excellent' : red < 0.6 ? 'Good' : red < 0.85 ? 'OK' : 'Borderline';
}

/**
 * Python-style `round(x, d)`. Ties go to even, judged on the exact binary value
 * (as CPython does).
 */
export function pyRound(x: number, d: number): number {
  if (!Number.isFinite(x) || !Number.isInteger(d) || d < 0 || d > 20) return x;
  // Number#toFixed is correctly rounded on the exact binary value but sends ties up;
  // CPython sends exact ties to the even neighbour. Detect exact ties with BigInt.
  const tie = exactTieFloor(Math.abs(x), d);
  if (tie !== null) {
    const k = tie % 2n === 0n ? tie : tie + 1n;
    return (Math.sign(x) * Number(k)) / 10 ** d;
  }
  return Number(x.toFixed(d));
}

/** If |x|·10^d is exactly k + ½ (k integer), returns k; otherwise null. */
function exactTieFloor(ax: number, d: number): bigint | null {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, ax);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  let mant = bits & 0xfffffffffffffn;
  let exp: number;
  if (biased === 0) exp = -1074;
  else {
    mant |= 1n << 52n;
    exp = biased - 1075;
  }
  if (exp >= 0 || mant === 0n) return null; // integer-valued: never a .5 tie
  // 2·|x|·10^d = mant·10^d·2^(exp+1) must be an odd integer
  const num = mant * 10n ** BigInt(d);
  const shift = BigInt(-exp - 1);
  const den = 1n << shift;
  if (num % den !== 0n) return null;
  const twice = num / den; // = 2k + 1 if tie
  if (twice % 2n !== 1n) return null;
  return (twice - 1n) / 2n;
}

// ── Reproduction of desktop v2.1 `find_solvents` ─────────────────────────────

/** A solvent row as loaded by v2.1 `load_database` (hsp_database.xlsx, sheet "Solvents"). */
export interface LegacySolventRow {
  readonly name: string;
  readonly cas: string;
  readonly dD: number;
  readonly dP: number;
  readonly dH: number;
  readonly nfpa: number;
  readonly bp: number | null;
  readonly visc: number | null;
  readonly evap: number;
  readonly ghs: number;
  readonly mw?: number | null;
  readonly mv?: number | null;
  readonly notes?: string;
}

/** Parameters of v2.1 `find_solvents` (GUI fields of the Optimizer tab). */
export interface LegacySearchParams {
  readonly dD: number;
  readonly dP: number;
  readonly dH: number;
  readonly R0: number;
  readonly n_components: number;
  readonly temperature: number;
  readonly max_delta_p: number;
  readonly max_nfpa: number;
  readonly max_ghs: number;
  readonly max_results: number;
  readonly excluded_solvents: readonly string[];
}

/** One result row in v2.1's output format (rounded as in v2.1). */
export interface LegacySearchResult {
  readonly components: readonly {
    readonly name: string;
    readonly phi: number;
    readonly vol_pct: number;
    readonly nfpa: number;
    readonly ghs: number;
    readonly bp: number | null;
    readonly cas: string;
    readonly evap: number;
    readonly dD: number;
    readonly dP: number;
    readonly dH: number;
  }[];
  readonly RA: number;
  readonly RED: number | null;
  readonly delta_P: number;
  readonly green_score: number;
  readonly viscosity: number | undefined;
  readonly blend_dD: number;
  readonly blend_dP: number;
  readonly blend_dH: number;
}

/**
 * Faithful reproduction of desktop v2.1 `find_solvents`, step by step:
 *
 * 1. Filter the pool: NFPA ≤ max, GHS ≤ max, not excluded.
 * 2. Apply the temperature correction when T ≠ 25 °C.
 * 3. Enumerate every set of exactly `n_components` solvents.
 * 4. Skip the set if ΔP > max or it contains a listed immiscible pair.
 * 5. Minimise Ra² over the set.
 * 6. Keep the blend only if Ra ≤ R0.
 * 7. Sort by (ΔP, Ra, green score) and keep the first `max_results`.
 *
 * Step 5 uses the exact solver instead of SLSQP, so the composition can differ from
 * v2.1 within SLSQP's tolerance, and Ra is never larger. The only other deviation is the
 * viscosity crash fix (see {@link legacyBlendViscosity}). For regression tests against
 * golden outputs generated from the legacy Python.
 */
export function legacyDesktopSearch(
  params: LegacySearchParams,
  solvents: readonly LegacySolventRow[],
  immiscible: readonly (readonly [string, string])[] = [],
): LegacySearchResult[] {
  const target: HSP = [params.dD, params.dP, params.dH];
  const excl = new Set(params.excluded_solvents);
  let pool = solvents.filter(
    (s) => s.nfpa <= params.max_nfpa && s.ghs <= params.max_ghs && !excl.has(s.name),
  );
  if (params.temperature !== 25.0) {
    pool = pool.map((s) => {
      const [dD, dP, dH] = temperatureCorrectHSP([s.dD, s.dP, s.dH], params.temperature);
      return { ...s, dD, dP, dH };
    });
  }
  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  const banned = new Set(immiscible.map(([a, b]) => pairKey(a, b)));
  const results: LegacySearchResult[] = [];
  for (const idx of combinations(pool.length, params.n_components)) {
    const combo = idx.map((i) => pool[i]!);
    let pmin = Infinity;
    let pmax = -Infinity;
    for (const s of combo) {
      pmin = Math.min(pmin, s.dP);
      pmax = Math.max(pmax, s.dP);
    }
    const dp = pmax - pmin;
    if (dp > params.max_delta_p) continue;
    let clash = false;
    for (let a = 0; a < combo.length && !clash; a++) {
      for (let b = a + 1; b < combo.length; b++) {
        if (banned.has(pairKey(combo[a]!.name, combo[b]!.name))) {
          clash = true;
          break;
        }
      }
    }
    if (clash) continue;
    const sol = solveBlendQP({ points: combo.map((s) => [s.dD, s.dP, s.dH] as HSP), target });
    if (!sol) continue;
    const phi = sol.fractions;
    const ra = Math.sqrt(sol.ra2);
    if (ra > params.R0) continue;
    results.push({
      components: combo.map((s, i) => ({
        name: s.name,
        phi: phi[i]!,
        vol_pct: pyRound(phi[i]! * 100, 1),
        nfpa: s.nfpa,
        ghs: s.ghs,
        bp: s.bp,
        cas: s.cas,
        evap: s.evap ?? 1.0,
        dD: s.dD,
        dP: s.dP,
        dH: s.dH,
      })),
      RA: pyRound(ra, 4),
      RED: params.R0 ? pyRound(ra / params.R0, 4) : null,
      delta_P: pyRound(dp, 3),
      green_score: legacyGreenScore(combo, phi),
      viscosity: legacyBlendViscosity(
        combo.map((s) => s.visc),
        phi,
      ),
      blend_dD: pyRound(sol.hsp[0], 3),
      blend_dP: pyRound(sol.hsp[1], 3),
      blend_dH: pyRound(sol.hsp[2], 3),
    });
  }
  // Python's sort is stable; so is Array.prototype.sort.
  results.sort((x, y) => x.delta_P - y.delta_P || x.RA - y.RA || x.green_score - y.green_score);
  return results.slice(0, params.max_results);
}
