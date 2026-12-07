/**
 * Fitting a Hansen solubility sphere (centre and R0) to labelled solvent tests.
 *
 * Two objectives are available (docs/DECISIONS.md D1–D3):
 *
 * 1. `desirability` (default). The Hansen/HSPiP "DATA FIT":
 *    - Aᵢ = 1 if solvent i is classified correctly;
 *    - Aᵢ = e^{−(Raᵢ − R0)} for a good solvent outside the sphere;
 *    - Aᵢ = e^{−(R0 − Raᵢ)} for a bad solvent inside the sphere;
 *    - DATAFIT = (Π Aᵢ)^{1/n}, which is maximised. When several fits are equally good,
 *      the smallest R0 is chosen.
 *
 *    Graded scores sᵢ ∈ [0, 1] weight the two penalties:
 *      ln Aᵢ = −sᵢ·max(0, Raᵢ − R0) − (1 − sᵢ)·max(0, R0 − Raᵢ)
 *    This equals the standard function at sᵢ ∈ {0, 1}.
 *
 *    References: Hansen, C. M. (2007), *Hansen Solubility Parameters: A User's
 *    Handbook*, 2nd ed., ch. 1 (SPHERE program); Abbott, S.; Hansen, C. M.; Yamamoto, H.
 *    *HSPiP eBook*; HSPiPy 1.1.8, `hspipy/core/utils.py` (MIT).
 *
 * 2. `legacy`. The objective of desktop v2.1 (`fit_hsp_sphere`):
 *      J = (# misclassified) + 0.01·R0,   "inside" ⇔ Ra ≤ R0,   good ⇔ s ≥ 0.5
 *    It is kept so that old fits can be reproduced.
 *
 * Search: for a fixed centre the optimal R0 of either objective is computed exactly (see
 * {@link optimalRadiusDesirability}). The 3-D centre is found by seeded differential
 * evolution (Storn & Price 1997) followed by a Nelder–Mead polish (Nelder & Mead 1965).
 */
import { raSquared } from './hsp';
import { differentialEvolution, nelderMead, type Bounds } from './optimizers';
import type { HSP } from './types';

export type FitObjective = 'desirability' | 'legacy';

export interface FitPoint {
  readonly id?: string;
  readonly name: string;
  readonly hsp: HSP;
  /** Test result: 1 = dissolves (good), 0 = does not (bad); 0 < s < 1 = partial. */
  readonly score: number;
}

export interface FitBounds {
  readonly dD: readonly [number, number];
  readonly dP: readonly [number, number];
  readonly dH: readonly [number, number];
  readonly r0: readonly [number, number];
}

/** HSPiPy-like default search box for the desirability fit (MPa^0.5). */
export const DEFAULT_FIT_BOUNDS: FitBounds = {
  dD: [10, 30],
  dP: [0, 30],
  dH: [0, 30],
  r0: [1, 25],
};

/** Search box used by desktop v2.1 (`differential_evolution` bounds). */
export const LEGACY_FIT_BOUNDS: FitBounds = {
  dD: [10, 30],
  dP: [0, 20],
  dH: [0, 25],
  r0: [1, 15],
};

export interface FitOptions {
  objective?: FitObjective;
  bounds?: FitBounds;
  /** PRNG seed (default 42) – identical inputs and seed give identical results. */
  seed?: number;
  maxGenerations?: number;
  /** Called after each DE generation with the current best DATA FIT (or legacy J). */
  onProgress?: (generation: number, best: number) => void;
}

export interface FitPointResult extends FitPoint {
  readonly ra: number;
  readonly red: number;
  /** Desirability Aᵢ at the fitted sphere. */
  readonly desirability: number;
  /** Expected good (s ≥ 0.5) but RED > 1, or expected bad (s < 0.5) but RED < 1. */
  readonly misclassified: boolean;
}

export interface FitResult {
  readonly objective: FitObjective;
  readonly center: HSP;
  readonly r0: number;
  /** DATA FIT ∈ (0, 1] at the solution, always reported (1 = perfect). */
  readonly dataFit: number;
  /** Value of the selected objective (1 − DATAFIT, or legacy J). */
  readonly objectiveValue: number;
  readonly points: readonly FitPointResult[];
  readonly misclassified: readonly FitPointResult[];
  readonly nGood: number;
  readonly nBad: number;
  /** Fraction of points classified correctly, 0–1. */
  readonly accuracy: number;
  /** Best DATA FIT (desirability) or best J (legacy) after each DE generation, then polish. */
  readonly trace: readonly {
    readonly step: number;
    readonly value: number;
    readonly phase: 'DE' | 'NM';
  }[];
  readonly evaluations: number;
}

/** Tolerance used when deciding whether a point lies on the sphere surface. */
const SURFACE_EPS = 1e-9;
/** Tiny R0 penalty that implements "smallest sphere among equal fits" across centres. */
const R0_TIEBREAK = 1e-7;

function validatePoints(points: readonly FitPoint[]): void {
  if (points.length < 3) throw new Error('At least 3 solvent tests are needed to fit a sphere.');
  let good = 0;
  for (const p of points) {
    if (!Number.isFinite(p.score) || p.score < 0 || p.score > 1) {
      throw new Error(`${p.name}: score must be between 0 and 1.`);
    }
    for (const v of p.hsp) {
      if (!Number.isFinite(v)) throw new Error(`${p.name}: HSP values must be finite numbers.`);
    }
    if (p.score >= 0.5) good++;
  }
  if (good === 0) throw new Error('At least one solvent must be marked good (score ≥ 0.5).');
}

/**
 * Exact optimal R0 for a fixed centre under the (graded) desirability objective.
 *
 * L(R0) = (1/n) Σ [ sᵢ·max(0, Raᵢ − R0) + (1 − sᵢ)·max(0, R0 − Raᵢ) ]
 *
 * L is convex and piecewise linear in R0. Its right derivative is (N(R0) − S)/n, where
 * N(R0) = #{Raᵢ ≤ R0} and S = Σsᵢ. The smallest minimiser is therefore the ⌈S⌉-th
 * smallest distance (a quantile), clamped to [rMin, rMax].
 * Returns R0 and L(R0) (so DATAFIT = e^{−L}).
 */
export function optimalRadiusDesirability(
  ra: readonly number[],
  scores: readonly number[],
  rMin: number,
  rMax: number,
): { r0: number; loss: number } {
  const n = ra.length;
  let S = 0;
  for (const s of scores) S += s;
  const sorted = ra.slice().sort((a, b) => a - b);
  const k = Math.max(1, Math.ceil(S - 1e-12));
  let r0 = sorted[Math.min(k, n) - 1]!;
  const below = sorted.filter((d) => d <= rMin).length;
  if (below >= S - 1e-12) r0 = rMin;
  r0 = Math.min(rMax, Math.max(rMin, r0));
  return { r0, loss: desirabilityLoss(ra, scores, r0) };
}

/** L(R0) of {@link optimalRadiusDesirability}; DATAFIT = exp(−L). */
export function desirabilityLoss(
  ra: readonly number[],
  scores: readonly number[],
  r0: number,
): number {
  let L = 0;
  for (let i = 0; i < ra.length; i++) {
    const d = ra[i]! - r0;
    const s = scores[i]!;
    if (d > 0) L += s * d;
    else if (d < 0) L += (1 - s) * -d;
  }
  return L / ra.length;
}

/**
 * Legacy v2.1 objective J = #misclassified + 0.01·R0 ("inside" ⇔ Ra ≤ R0, good ⇔ s ≥ 0.5),
 * transcribed from `fit_hsp_sphere` in legacy/desktop-python/hsp_app_v2.py.
 */
export function legacyFitObjective(
  ra: readonly number[],
  scores: readonly number[],
  r0: number,
): number {
  let wrong = 0;
  for (let i = 0; i < ra.length; i++) {
    const inside = ra[i]! <= r0;
    const good = scores[i]! >= 0.5;
    if (inside !== good) wrong++;
  }
  return wrong + 0.01 * r0;
}

/**
 * Exact optimal R0 for a fixed centre under the legacy objective. J is piecewise
 * constant plus 0.01·R0, so the minimum is at rMin or at the distance of a good solvent
 * (inclusive boundary).
 */
export function optimalRadiusLegacy(
  ra: readonly number[],
  scores: readonly number[],
  rMin: number,
  rMax: number,
): { r0: number; value: number } {
  let best = { r0: rMin, value: legacyFitObjective(ra, scores, rMin) };
  for (let i = 0; i < ra.length; i++) {
    const r = ra[i]!;
    if (scores[i]! < 0.5 || r < rMin || r > rMax) continue;
    const v = legacyFitObjective(ra, scores, r);
    if (v < best.value - 1e-12 || (Math.abs(v - best.value) <= 1e-12 && r < best.r0)) {
      best = { r0: r, value: v };
    }
  }
  return best;
}

/** Fits the solubility sphere. Deterministic for a given seed. */
export function fitSphere(points: readonly FitPoint[], options: FitOptions = {}): FitResult {
  validatePoints(points);
  const objective = options.objective ?? 'desirability';
  const b = options.bounds ?? (objective === 'legacy' ? LEGACY_FIT_BOUNDS : DEFAULT_FIT_BOUNDS);
  const [rMin, rMax] = b.r0;
  if (!(rMin > 0 && rMax >= rMin)) throw new Error('R0 bounds must satisfy 0 < min ≤ max.');
  const scores = points.map((p) => p.score);
  const box: Bounds = [b.dD, b.dP, b.dH];
  const ra = new Array<number>(points.length).fill(0);
  const distances = (c: readonly number[]) => {
    const center: HSP = [c[0]!, c[1]!, c[2]!];
    for (let i = 0; i < points.length; i++) ra[i] = Math.sqrt(raSquared(points[i]!.hsp, center));
    return ra;
  };
  const profile =
    objective === 'desirability'
      ? (c: readonly number[]) => {
          const { r0, loss } = optimalRadiusDesirability(distances(c), scores, rMin, rMax);
          return { r0, value: loss + R0_TIEBREAK * r0 };
        }
      : (c: readonly number[]) => optimalRadiusLegacy(distances(c), scores, rMin, rMax);
  const f = (c: readonly number[]) => profile(c).value;

  const goods = points.filter((p) => p.score >= 0.5);
  const start = [0, 1, 2].map((k) => goods.reduce((a, p) => a + p.hsp[k]!, 0) / goods.length);
  const toReport = (v: number) => (objective === 'desirability' ? Math.exp(-v) : v);
  const trace: { step: number; value: number; phase: 'DE' | 'NM' }[] = [];
  const de = differentialEvolution(f, box, {
    seed: options.seed ?? 42,
    maxGenerations: options.maxGenerations ?? 200,
    initial: [start],
    onGeneration: (gen, best) => {
      trace.push({ step: gen, value: toReport(best), phase: 'DE' });
      options.onProgress?.(gen, toReport(best));
    },
  });
  const nm = nelderMead(f, de.x, box, { tol: 1e-12 });
  const better = nm.fx <= de.fx ? nm : de;
  trace.push({ step: trace.length + 1, value: toReport(better.fx), phase: 'NM' });

  const c = better.x;
  const center: HSP = [c[0]!, c[1]!, c[2]!];
  const { r0 } = profile(c);
  return summarise(points, center, r0, objective, de.evaluations + nm.evaluations, trace);
}

/** Evaluates a given sphere against the data (used for a fit and for manual comparison). */
export function evaluateSphere(
  points: readonly FitPoint[],
  center: HSP,
  r0: number,
  objective: FitObjective = 'desirability',
): FitResult {
  validatePoints(points);
  return summarise(points, center, r0, objective, 0, []);
}

function summarise(
  points: readonly FitPoint[],
  center: HSP,
  r0: number,
  objective: FitObjective,
  evaluations: number,
  trace: FitResult['trace'],
): FitResult {
  const ra = points.map((p) => Math.sqrt(raSquared(p.hsp, center)));
  const scores = points.map((p) => p.score);
  const loss = desirabilityLoss(ra, scores, r0);
  const results: FitPointResult[] = points.map((p, i) => {
    const d = ra[i]!;
    const red = d / r0;
    const s = p.score;
    const lnA = -(d > r0 ? s * (d - r0) : (1 - s) * (r0 - d));
    const misclassified = s >= 0.5 ? d > r0 * (1 + SURFACE_EPS) : d < r0 * (1 - SURFACE_EPS);
    return { ...p, ra: d, red, desirability: Math.exp(lnA), misclassified };
  });
  const wrong = results.filter((r) => r.misclassified);
  const nGood = points.filter((p) => p.score >= 0.5).length;
  return {
    objective,
    center,
    r0,
    dataFit: Math.exp(-loss),
    objectiveValue:
      objective === 'desirability' ? 1 - Math.exp(-loss) : legacyFitObjective(ra, scores, r0),
    points: results,
    misclassified: wrong,
    nGood,
    nBad: points.length - nGood,
    accuracy: (points.length - wrong.length) / points.length,
    trace,
    evaluations,
  };
}
