/**
 * Target-set ("selective") mode (spec §3.5): find solvents or blends that dissolve one set
 * of materials but not another. Example: dissolve polymer A but not polymer B, for
 * separation, selective extraction or recycling of multilayers.
 *
 * Objective, maximised over the blend composition φ: the worst-case selectivity margin
 *
 *   S(φ) = min( min_a [1 − RED_a(φ)],  min_b [RED_b(φ) − 1] )
 *
 * where a runs over the spheres to dissolve and b over the spheres to avoid. S > 0
 * exactly when the blend is selective (every RED_a < 1 and every RED_b > 1). Maximising
 * the smaller of the two margins balances "dissolves A" against "leaves B". The simple
 * difference min RED_b − max RED_a was rejected: it rewards solvents that are far from
 * *both* materials (docs/DECISIONS.md D11).
 *
 * Unlike plain Ra minimisation, S is not concave, so there is no exact face enumeration.
 * For each candidate set the solver:
 * 1. evaluates S on a regular lattice of compositions (resolution 1/60 for binaries,
 *    1/24 for ternaries, 1/12 for quaternaries);
 * 2. refines the 3 best lattice points with a pairwise-transfer pattern search
 *    (φᵢ += δ, φⱼ −= δ, with δ halved from the lattice step down to 1e-7). This keeps
 *    Σφ = 1 and the bounds by construction.
 * This finds the global optimum to within the lattice resolution and then polishes it
 * locally. It is a heuristic, documented in docs/DECISIONS.md D11. For single solvents
 * the result is exact.
 */
import { deltaP as deltaPOf } from './blend';
import { assertRadius } from './hsp';
import { combinations } from './math';
import {
  countSets,
  prepareCandidates,
  type BlendComponent,
  type BlendSearchConfig,
  type CandidateSolvent,
  type ComplianceItem,
  type ExcludedCandidate,
  type SearchProgress,
} from './optimize';
import type { HSP, Sphere } from './types';

export interface SelectiveConfig extends Omit<
  BlendSearchConfig,
  'target' | 'r0' | 'maxRa' | 'maxRED' | 'costWeight' | 'sort' | 'borderlineBand'
> {
  /** Materials that should dissolve (RED < 1). At least one. */
  readonly dissolve: readonly Sphere[];
  /** Materials that should not dissolve (RED > 1). At least one. */
  readonly avoid: readonly Sphere[];
  /** Only keep blends that are selective (all RED_a < 1 < all RED_b). Default false. */
  readonly selectiveOnly?: boolean;
}

export interface SelectiveResult {
  readonly key: string;
  readonly components: readonly BlendComponent[];
  readonly hsp: HSP;
  /** RED to each sphere to dissolve (same order as config.dissolve). */
  readonly redDissolve: readonly number[];
  /** RED to each sphere to avoid (same order as config.avoid). */
  readonly redAvoid: readonly number[];
  /** S = min(1 − max RED_dissolve, min RED_avoid − 1); > 0 ⇔ selective. Larger is better. */
  readonly separation: number;
  /** True if every RED_dissolve < 1 and every RED_avoid > 1. */
  readonly selective: boolean;
  readonly deltaP: number;
  readonly compliance: readonly ComplianceItem[];
}

export interface SelectiveSummary {
  readonly results: readonly SelectiveResult[];
  readonly setsConsidered: number;
  readonly selectiveCount: number;
  readonly excluded: readonly ExcludedCandidate[];
  readonly poolSize: number;
}

/** Lattice resolution per component count (index = number of components). */
const LATTICE = [0, 1, 60, 24, 12];

function red(h: HSP, s: Sphere): number {
  const dD = h[0] - s.center[0];
  const dP = h[1] - s.center[1];
  const dH = h[2] - s.center[2];
  return Math.sqrt(4 * dD * dD + dP * dP + dH * dH) / s.r0;
}

/** S(h) = min(1 − max RED_dissolve, min RED_avoid − 1). Positive ⇔ selective. */
export function separation(h: HSP, dissolve: readonly Sphere[], avoid: readonly Sphere[]): number {
  let maxA = -Infinity;
  for (const s of dissolve) maxA = Math.max(maxA, red(h, s));
  let minB = Infinity;
  for (const s of avoid) minB = Math.min(minB, red(h, s));
  return Math.min(1 - maxA, minB - 1);
}

function mix(points: readonly HSP[], phi: readonly number[]): HSP {
  let d = 0;
  let p = 0;
  let h = 0;
  for (let i = 0; i < points.length; i++) {
    d += phi[i]! * points[i]![0];
    p += phi[i]! * points[i]![1];
    h += phi[i]! * points[i]![2];
  }
  return [d, p, h];
}

/** All integer compositions of L into n parts, as fractions, filtered by bounds. */
function* lattice(
  n: number,
  L: number,
  lo: readonly number[],
  hi: readonly number[],
): Generator<number[]> {
  const parts = new Array<number>(n).fill(0);
  function* rec(i: number, left: number): Generator<number[]> {
    if (i === n - 1) {
      parts[i] = left;
      const phi = parts.map((p) => p / L);
      if (phi.every((v, j) => v >= lo[j]! - 1e-12 && v <= hi[j]! + 1e-12)) yield phi;
      return;
    }
    for (let p = 0; p <= left; p++) {
      parts[i] = p;
      yield* rec(i + 1, left - p);
    }
  }
  yield* rec(0, L);
}

/**
 * Maximises S over the bounded simplex for one fixed set of components. Returns null if
 * the bounds are infeasible.
 */
export function maximizeSeparation(
  points: readonly HSP[],
  dissolve: readonly Sphere[],
  avoid: readonly Sphere[],
  lo: readonly number[],
  hi: readonly number[],
): { fractions: number[]; value: number } | null {
  const n = points.length;
  const sumLo = lo.reduce((a, b) => a + b, 0);
  const sumHi = hi.reduce((a, b) => a + b, 0);
  if (sumLo > 1 + 1e-10 || sumHi < 1 - 1e-10) return null;
  const S = (phi: readonly number[]) => separation(mix(points, phi), dissolve, avoid);
  const L = LATTICE[n] ?? 12;
  const top: { phi: number[]; v: number }[] = [];
  for (const phi of lattice(n, L, lo, hi)) {
    const v = S(phi);
    if (top.length < 3 || v > top[top.length - 1]!.v) {
      top.push({ phi, v });
      top.sort((a, b) => b.v - a.v);
      if (top.length > 3) top.pop();
    }
  }
  if (top.length === 0) {
    // the bounds exclude every lattice point: start from a feasible interior point
    const span = sumHi - sumLo;
    const phi = lo.map((l, i) => l + (span > 0 ? ((1 - sumLo) * (hi[i]! - l)) / span : 0));
    top.push({ phi, v: S(phi) });
  }
  let best = top[0]!;
  for (const start of top) {
    const phi = start.phi.slice();
    let v = start.v;
    for (let delta = 1 / (2 * L); delta >= 1e-7; delta /= 2) {
      let improved = true;
      while (improved) {
        improved = false;
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            if (i === j || phi[i]! + delta > hi[i]! + 1e-12 || phi[j]! - delta < lo[j]! - 1e-12)
              continue;
            phi[i] = phi[i]! + delta;
            phi[j] = phi[j]! - delta;
            const t = S(phi);
            if (t > v + 1e-13) {
              v = t;
              improved = true;
            } else {
              phi[i] = phi[i]! - delta;
              phi[j] = phi[j]! + delta;
            }
          }
        }
      }
    }
    if (v > best.v) best = { phi, v };
  }
  return { fractions: best.phi, value: best.v };
}

/** Generator form of the selective search (progress every `chunk` sets). */
export function* selectiveSearchSteps(
  config: SelectiveConfig,
  chunk = 500,
): Generator<SearchProgress, SelectiveSummary> {
  if (config.dissolve.length === 0 || config.avoid.length === 0) {
    throw new Error('Target-set mode needs at least one material to dissolve and one to avoid.');
  }
  for (const s of [...config.dissolve, ...config.avoid]) assertRadius(s.r0, 'Material R0');
  const { pool, excluded } = prepareCandidates({ ...config, target: config.dissolve[0]!.center });
  const counts = [...new Set(config.componentCounts)].sort((a, b) => a - b);
  const total = countSets(pool.length, counts);
  const topN = Math.max(1, config.topN ?? 50);
  const minF = config.minFraction ?? 0;
  const maxF = config.maxFraction ?? 1;
  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  const banned = new Set((config.immisciblePairs ?? []).map(([a, b]) => pairKey(a, b)));
  const best = new Map<string, SelectiveResult>();
  let done = 0;

  for (const k of counts) {
    for (const idx of combinations(pool.length, k)) {
      done++;
      if (done % chunk === 0) yield { done, total };
      const set: CandidateSolvent[] = idx.map((i) => pool[i]!);
      if (config.maxDeltaP !== undefined && deltaPOf(set.map((s) => s.hsp)) > config.maxDeltaP)
        continue;
      if (
        banned.size > 0 &&
        set.some((a, i) => set.some((b, j) => j > i && banned.has(pairKey(a.id, b.id))))
      ) {
        continue;
      }
      const lo = set.map((s) =>
        k === 1 ? Math.min(1, s.maxFraction ?? 1) : (s.minFraction ?? minF),
      );
      const hi = set.map((s) =>
        k === 1 ? Math.min(1, s.maxFraction ?? 1) : (s.maxFraction ?? maxF),
      );
      const sol = maximizeSeparation(
        set.map((s) => s.hsp),
        config.dissolve,
        config.avoid,
        lo,
        hi,
      );
      if (!sol) continue;
      const comps: BlendComponent[] = [];
      set.forEach((s, i) => {
        const f = sol.fractions[i]!;
        if (f > 1e-12) comps.push({ id: s.id, name: s.name, fraction: f, hsp: s.hsp });
      });
      const key = comps
        .map((c) => c.id)
        .sort()
        .join('|');
      const prev = best.get(key);
      if (prev && prev.separation >= sol.value) continue;
      const hsp = mix(
        comps.map((c) => c.hsp),
        comps.map((c) => c.fraction),
      );
      const redDissolve = config.dissolve.map((s) => red(hsp, s));
      const redAvoid = config.avoid.map((s) => red(hsp, s));
      const selective = redDissolve.every((r) => r < 1) && redAvoid.every((r) => r > 1);
      if (config.selectiveOnly && !selective) continue;
      const presentIds = new Set(comps.map((c) => c.id));
      best.set(key, {
        key,
        components: comps,
        hsp,
        redDissolve,
        redAvoid,
        separation: sol.value,
        selective,
        deltaP: deltaPOf(comps.map((c) => c.hsp)),
        compliance: set
          .filter((s) => presentIds.has(s.id))
          .flatMap((s) => (s.flags ?? []).map((flag) => ({ id: s.id, name: s.name, flag }))),
      });
      if (best.size > 4 * topN) {
        const keep = [...best.values()].sort(cmpSelective).slice(0, topN);
        best.clear();
        for (const r of keep) best.set(r.key, r);
      }
    }
  }
  yield { done, total };
  const results = [...best.values()].sort(cmpSelective).slice(0, topN);
  return {
    results,
    setsConsidered: done,
    selectiveCount: results.filter((r) => r.selective).length,
    excluded,
    poolSize: pool.length,
  };
}

function cmpSelective(a: SelectiveResult, b: SelectiveResult): number {
  return (
    b.separation - a.separation ||
    a.components.length - b.components.length ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
}

/** Synchronous target-set search. */
export function searchSelective(
  config: SelectiveConfig,
  onProgress?: (p: SearchProgress) => void,
): SelectiveSummary {
  const it = selectiveSearchSteps(config);
  let step = it.next();
  while (!step.done) {
    onProgress?.(step.value);
    step = it.next();
  }
  return step.value;
}
