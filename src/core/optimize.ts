/**
 * Solvent ranking and blend optimisation (spec §3.5).
 *
 * - {@link rankSolvents}: single solvents ranked by RED to a target sphere.
 * - {@link searchBlends} / {@link blendSearchSteps}: an exhaustive search over every 1–4
 *   component subset of a candidate pool. Each set's composition is solved exactly
 *   ({@link solveBlendQP}). The search supports boiling-point limits, hazard-flag and
 *   user exclusions, per-component min/max fractions, an optional cost weight, an
 *   optional ΔP limit and an immiscible-pair filter. It returns the top N blends with
 *   Ra, RED and a compliance list.
 *
 * Ranking (docs/DECISIONS.md D4) is by Ra (= RED·R0) by default. 'objective' ranks by
 * Ra² + w·cost; 'legacy' ranks like the papers (ΔP, then Ra, then health index).
 */
import { deltaP as deltaPOf } from './blend';
import { assertHSP, assertRadius, classifyRED, raSquared, RED_BORDERLINE_EPS } from './hsp';
import { legacyHealthIndex } from './legacy';
import { binomial, combinations } from './math';
import { solveBlendQP } from './qp';
import type { HSP, REDClass } from './types';

/** A solvent offered to the optimiser. */
export interface CandidateSolvent {
  readonly id: string;
  readonly name: string;
  readonly hsp: HSP;
  readonly boilingPoint?: number;
  /** Hazard / compliance flags, e.g. 'reach-svhc', 'cmr', 'acute-toxic', 'flammable'. */
  readonly flags?: readonly string[];
  /** Relative cost per volume (any consistent unit). */
  readonly cost?: number;
  /** NFPA health rating (only for the optional legacy health-index column). */
  readonly nfpaHealth?: number;
  /** Per-solvent fraction bounds; override the global ones when set. */
  readonly minFraction?: number;
  readonly maxFraction?: number;
}

export type BlendSort = 'ra' | 'objective' | 'legacy';

export interface BlendSearchConfig {
  readonly target: HSP;
  /** Interaction radius of the target sphere; RED is reported when given. */
  readonly r0?: number;
  readonly candidates: readonly CandidateSolvent[];
  /** Component counts to search, e.g. [2, 3] or [1, 2, 3, 4]. Each 1–4. */
  readonly componentCounts: readonly number[];
  /** Global lower bound on the fraction of every component in a blend (default 0). */
  readonly minFraction?: number;
  /** Global upper bound on the fraction of every component in a blend (default 1). */
  readonly maxFraction?: number;
  readonly maxBoilingPoint?: number;
  readonly minBoilingPoint?: number;
  /** Candidates carrying any of these flags are excluded. */
  readonly excludeFlags?: readonly string[];
  /** Candidate ids excluded by the user. */
  readonly excludeIds?: readonly string[];
  /** Keep only blends with ΔP = max δP − min δP ≤ this (legacy miscibility heuristic). */
  readonly maxDeltaP?: number;
  /** Keep only blends with Ra ≤ this (v2.1 used R0; the papers used 0.2). */
  readonly maxRa?: number;
  /** Keep only blends with RED ≤ this (needs r0). */
  readonly maxRED?: number;
  /** Pairs of candidate ids that must not appear together (immiscible). */
  readonly immisciblePairs?: readonly (readonly [string, string])[];
  /** Weight w (MPa per cost unit): the objective becomes Ra² + w·Σφᵢ·costᵢ. Default 0. */
  readonly costWeight?: number;
  readonly sort?: BlendSort;
  /** Number of results to return (default 50). */
  readonly topN?: number;
  /** Half-width of the RED borderline band (default 1e-9). */
  readonly borderlineBand?: number;
}

export interface BlendComponent {
  readonly id: string;
  readonly name: string;
  readonly fraction: number;
  readonly hsp: HSP;
}

export interface ComplianceItem {
  readonly id: string;
  readonly name: string;
  readonly flag: string;
}

export interface BlendResult {
  /** Stable key: sorted ids with positive fraction. */
  readonly key: string;
  /** Components with fraction > 0, in candidate order. */
  readonly components: readonly BlendComponent[];
  readonly hsp: HSP;
  readonly ra: number;
  readonly red?: number;
  readonly redClass?: REDClass;
  /** ΔP over all components with fraction > 0. */
  readonly deltaP: number;
  /** Σφᵢ·costᵢ if every component has a cost. */
  readonly cost?: number;
  /** Ra² + w·cost. */
  readonly objective: number;
  /** Flags carried by components present in the blend. Empty ⇒ no known flags. */
  readonly compliance: readonly ComplianceItem[];
  /** Legacy φ-weighted NFPA health index (only if every component has a rating). */
  readonly legacyHealthIndex?: number;
}

export interface ExcludedCandidate {
  readonly id: string;
  readonly name: string;
  readonly reason: string;
}

export interface BlendSearchSummary {
  readonly results: readonly BlendResult[];
  /** Number of candidate sets enumerated (Σ C(n, k)). */
  readonly setsConsidered: number;
  /** Sets whose bounds were feasible and that passed the set-level filters. */
  readonly setsSolved: number;
  /** Distinct blends that passed every filter (before truncation to topN). */
  readonly distinctBlends: number;
  readonly excluded: readonly ExcludedCandidate[];
  readonly poolSize: number;
}

export interface SearchProgress {
  readonly done: number;
  readonly total: number;
}

export interface SolventRanking {
  readonly id: string;
  readonly name: string;
  readonly hsp: HSP;
  readonly ra: number;
  readonly red?: number;
  readonly redClass?: REDClass;
}

/**
 * Ranks single solvents by Hansen distance to a target (and by RED when R0 is given):
 *
 *   Raᵢ = √(4ΔδD² + ΔδP² + ΔδH²),   REDᵢ = Raᵢ / R0
 *
 * Ties are broken by name. Reference: Hansen (2007), ch. 1.
 */
export function rankSolvents(
  target: HSP,
  solvents: readonly Pick<CandidateSolvent, 'id' | 'name' | 'hsp'>[],
  r0?: number,
  band: number = RED_BORDERLINE_EPS,
): SolventRanking[] {
  assertHSP(target, 'Target');
  if (r0 !== undefined) assertRadius(r0);
  return solvents
    .map((s) => {
      const ra = Math.sqrt(raSquared(s.hsp, target));
      if (r0 === undefined) return { id: s.id, name: s.name, hsp: s.hsp, ra };
      const red = ra / r0;
      return { id: s.id, name: s.name, hsp: s.hsp, ra, red, redClass: classifyRED(red, band) };
    })
    .sort((a, b) => a.ra - b.ra || a.name.localeCompare(b.name));
}

/** Validates a config and applies candidate-level filters. */
export function prepareCandidates(config: BlendSearchConfig): {
  pool: CandidateSolvent[];
  excluded: ExcludedCandidate[];
} {
  assertHSP(config.target, 'Target');
  if (config.r0 !== undefined) assertRadius(config.r0);
  if (config.componentCounts.length === 0) throw new Error('Choose at least one component count.');
  for (const k of config.componentCounts) {
    if (!Number.isInteger(k) || k < 1 || k > 4) throw new Error('Component counts must be 1–4.');
  }
  const minF = config.minFraction ?? 0;
  const maxF = config.maxFraction ?? 1;
  if (!(minF >= 0 && maxF <= 1 && minF <= maxF)) {
    throw new Error('Fraction limits must satisfy 0 ≤ min ≤ max ≤ 1.');
  }
  if (config.maxRED !== undefined && config.r0 === undefined) {
    throw new Error('A RED limit needs the target radius R0.');
  }
  if ((config.costWeight ?? 0) < 0) throw new Error('The cost weight must be ≥ 0.');
  const ids = new Set<string>();
  for (const c of config.candidates) {
    if (ids.has(c.id)) throw new Error(`Duplicate candidate id "${c.id}".`);
    ids.add(c.id);
    assertHSP(c.hsp, c.name);
  }
  const excludeFlags = new Set(config.excludeFlags ?? []);
  const excludeIds = new Set(config.excludeIds ?? []);
  const pool: CandidateSolvent[] = [];
  const excluded: ExcludedCandidate[] = [];
  const bpLimited = config.maxBoilingPoint !== undefined || config.minBoilingPoint !== undefined;
  for (const c of config.candidates) {
    const flagHit = (c.flags ?? []).find((f) => excludeFlags.has(f));
    let reason: string | null = null;
    if (excludeIds.has(c.id)) reason = 'excluded by user';
    else if (flagHit) reason = `flag: ${flagHit}`;
    else if (bpLimited && c.boilingPoint === undefined) reason = 'boiling point unknown';
    else if (config.maxBoilingPoint !== undefined && c.boilingPoint! > config.maxBoilingPoint) {
      reason = `bp ${c.boilingPoint} °C > ${config.maxBoilingPoint} °C`;
    } else if (config.minBoilingPoint !== undefined && c.boilingPoint! < config.minBoilingPoint) {
      reason = `bp ${c.boilingPoint} °C < ${config.minBoilingPoint} °C`;
    } else if ((config.costWeight ?? 0) > 0 && c.cost === undefined) reason = 'cost unknown';
    if (reason) excluded.push({ id: c.id, name: c.name, reason });
    else pool.push(c);
  }
  return { pool, excluded };
}

/** Total number of sets the search will enumerate for a pool of size n. */
export function countSets(n: number, componentCounts: readonly number[]): number {
  return [...new Set(componentCounts)].reduce((s, k) => s + binomial(n, k), 0);
}

const compareBy: Record<BlendSort, (a: BlendResult, b: BlendResult) => number> = {
  ra: (a, b) => a.ra - b.ra || a.components.length - b.components.length || cmpKey(a, b),
  objective: (a, b) =>
    a.objective - b.objective || a.components.length - b.components.length || cmpKey(a, b),
  legacy: (a, b) =>
    a.deltaP - b.deltaP ||
    a.ra - b.ra ||
    (a.legacyHealthIndex ?? Infinity) - (b.legacyHealthIndex ?? Infinity) ||
    cmpKey(a, b),
};
function cmpKey(a: BlendResult, b: BlendResult): number {
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** Fractions below this are treated as absent when reporting a blend. */
const ZERO_FRACTION = 1e-12;

/**
 * Generator form of the blend search, for incremental progress in a Web Worker.
 * Yields progress every `chunk` sets and returns the summary.
 */
export function* blendSearchSteps(
  config: BlendSearchConfig,
  chunk = 2000,
): Generator<SearchProgress, BlendSearchSummary> {
  const { pool, excluded } = prepareCandidates(config);
  const counts = [...new Set(config.componentCounts)].sort((a, b) => a - b);
  const total = countSets(pool.length, counts);
  const topN = Math.max(1, config.topN ?? 50);
  const w = config.costWeight ?? 0;
  const sort: BlendSort = config.sort ?? (w > 0 ? 'objective' : 'ra');
  const cmp = compareBy[sort];
  const band = config.borderlineBand ?? RED_BORDERLINE_EPS;
  const minF = config.minFraction ?? 0;
  const maxF = config.maxFraction ?? 1;
  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  const banned = new Set((config.immisciblePairs ?? []).map(([a, b]) => pairKey(a, b)));

  const best = new Map<string, BlendResult>();
  const seen = new Set<string>();
  let kept: BlendResult[] = [];
  let done = 0;
  let solved = 0;
  const prune = () => {
    kept.sort(cmp);
    for (const r of kept.slice(topN)) best.delete(r.key);
    kept = kept.slice(0, topN);
  };

  for (const k of counts) {
    for (const idx of combinations(pool.length, k)) {
      done++;
      if (done % chunk === 0) yield { done, total };
      const set = idx.map((i) => pool[i]!);
      // set-level filters
      if (config.maxDeltaP !== undefined && deltaPOf(set.map((s) => s.hsp)) > config.maxDeltaP)
        continue;
      if (banned.size > 0 && hasBannedPair(set, banned, pairKey)) continue;
      // Singles are exempt from the global blend limits but respect a solvent's own cap.
      const lo = set.map((s) =>
        k === 1 ? Math.min(1, s.maxFraction ?? 1) : (s.minFraction ?? minF),
      );
      const hi = set.map((s) =>
        k === 1 ? Math.min(1, s.maxFraction ?? 1) : (s.maxFraction ?? maxF),
      );
      const sol = solveBlendQP({
        points: set.map((s) => s.hsp),
        target: config.target,
        lo,
        hi,
        ...(w > 0 ? { linear: set.map((s) => w * (s.cost ?? 0)) } : {}),
      });
      if (!sol) continue;
      solved++;
      const comps: BlendComponent[] = [];
      set.forEach((s, i) => {
        const f = sol.fractions[i]!;
        if (f > ZERO_FRACTION) comps.push({ id: s.id, name: s.name, fraction: f, hsp: s.hsp });
      });
      const present = set.filter((_, i) => sol.fractions[i]! > ZERO_FRACTION);
      const dP = deltaPOf(comps.map((c) => c.hsp));
      if (config.maxDeltaP !== undefined && dP > config.maxDeltaP) continue;
      const ra = sol.ra;
      if (config.maxRa !== undefined && ra > config.maxRa) continue;
      const red = config.r0 !== undefined ? ra / config.r0 : undefined;
      if (config.maxRED !== undefined && red !== undefined && red > config.maxRED) continue;
      const key = comps
        .map((c) => c.id)
        .sort()
        .join('|');
      const prev = best.get(key);
      if (prev && prev.objective <= sol.objective) continue;
      const fr = comps.map((c) => c.fraction);
      const costs = present.map((s) => s.cost);
      const cost = costs.every((c) => c !== undefined)
        ? fr.reduce((a, f, i) => a + f * costs[i]!, 0)
        : undefined;
      const health = legacyHealthIndex(
        fr,
        present.map((s) => s.nfpaHealth),
      );
      const result: BlendResult = {
        key,
        components: comps,
        hsp: sol.hsp,
        ra,
        ...(red !== undefined ? { red, redClass: classifyRED(red, band) } : {}),
        deltaP: dP,
        ...(cost !== undefined ? { cost } : {}),
        objective: sol.objective,
        compliance: present.flatMap((s) =>
          (s.flags ?? []).map((flag) => ({ id: s.id, name: s.name, flag })),
        ),
        ...(health !== undefined ? { legacyHealthIndex: health } : {}),
      };
      if (prev) kept = kept.filter((r) => r.key !== key);
      seen.add(key);
      best.set(key, result);
      kept.push(result);
      if (kept.length >= 4 * topN) prune();
    }
  }
  prune();
  yield { done, total };
  return {
    results: kept,
    setsConsidered: done,
    setsSolved: solved,
    distinctBlends: seen.size,
    excluded,
    poolSize: pool.length,
  };
}

function hasBannedPair(
  set: readonly CandidateSolvent[],
  banned: ReadonlySet<string>,
  pairKey: (a: string, b: string) => string,
): boolean {
  for (let a = 0; a < set.length; a++) {
    for (let b = a + 1; b < set.length; b++) {
      if (banned.has(pairKey(set[a]!.id, set[b]!.id))) return true;
    }
  }
  return false;
}

/** Synchronous blend search (runs {@link blendSearchSteps} to completion). */
export function searchBlends(
  config: BlendSearchConfig,
  onProgress?: (p: SearchProgress) => void,
): BlendSearchSummary {
  const it = blendSearchSteps(config);
  let step = it.next();
  while (!step.done) {
    onProgress?.(step.value);
    step = it.next();
  }
  return step.value;
}
