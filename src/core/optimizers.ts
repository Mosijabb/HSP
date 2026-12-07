/**
 * Derivative-free global and local optimisers for small, box-bounded problems.
 *
 * References
 * - Storn, R.; Price, K. (1997). Differential evolution – a simple and efficient
 *   heuristic for global optimization over continuous spaces. *J. Global Optim.* 11,
 *   341–359.
 * - Nelder, J. A.; Mead, R. (1965). A simplex method for function minimization.
 *   *Comput. J.* 7, 308–313.
 * - Gao, F.; Han, L. (2012). Implementing the Nelder–Mead simplex algorithm with
 *   adaptive parameters. *Comput. Optim. Appl.* 51, 259–277 (standard coefficients).
 */
import { clamp, mulberry32 } from './math';

export type Bounds = readonly (readonly [number, number])[];

export interface DEOptions {
  /** Population size multiplier (population = popMultiplier × dimension, min 10). Default 15. */
  popMultiplier?: number;
  /** Maximum generations. Default 300. */
  maxGenerations?: number;
  /** Crossover probability CR. Default 0.7. */
  crossover?: number;
  /** Dithered mutation factor range [Fmin, Fmax). Default [0.5, 1.0). */
  mutation?: readonly [number, number];
  /** Stop when the best value has not improved by more than `tol` for `patience` generations. */
  tol?: number;
  /** Default 40. */
  patience?: number;
  /** PRNG seed. Default 42. */
  seed?: number;
  /** Extra starting points injected into the initial population (clipped to the bounds). */
  initial?: readonly (readonly number[])[];
  /** Called after each generation with (generation, best value). */
  onGeneration?: (generation: number, best: number) => void;
}

export interface OptimResult {
  x: number[];
  fx: number;
  evaluations: number;
  iterations: number;
  /** Best objective value after each generation/iteration. */
  trace: number[];
}

/**
 * Differential evolution, strategy "best/1/bin" with dithered F (Storn & Price 1997).
 * The initial population is a Latin hypercube. Box bounds are enforced by clipping.
 * Deterministic for a given seed.
 */
export function differentialEvolution(
  f: (x: readonly number[]) => number,
  bounds: Bounds,
  opts: DEOptions = {},
): OptimResult {
  const dim = bounds.length;
  const rand = mulberry32(opts.seed ?? 42);
  const np = Math.max(10, (opts.popMultiplier ?? 15) * dim);
  const maxGen = opts.maxGenerations ?? 300;
  const CR = opts.crossover ?? 0.7;
  const [Fmin, Fmax] = opts.mutation ?? [0.5, 1.0];
  const tol = opts.tol ?? 1e-10;
  const patience = opts.patience ?? 40;

  // Latin hypercube initialisation
  const pop: number[][] = Array.from({ length: np }, () => new Array<number>(dim).fill(0));
  for (let d = 0; d < dim; d++) {
    const [lo, hi] = bounds[d]!;
    const perm = Array.from({ length: np }, (_, i) => i);
    for (let i = np - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [perm[i], perm[j]] = [perm[j]!, perm[i]!];
    }
    for (let i = 0; i < np; i++) pop[i]![d] = lo + ((perm[i]! + rand()) / np) * (hi - lo);
  }
  (opts.initial ?? []).slice(0, np).forEach((x0, i) => {
    pop[i] = bounds.map(([lo, hi], d) => clamp(x0[d] ?? (lo + hi) / 2, lo, hi));
  });

  let evaluations = 0;
  const evalf = (x: readonly number[]) => {
    evaluations++;
    const v = f(x);
    return Number.isFinite(v) ? v : Infinity;
  };
  const fit = pop.map(evalf);
  let bestIdx = argmin(fit);
  const trace: number[] = [];
  let stall = 0;
  let gen: number;
  for (gen = 1; gen <= maxGen; gen++) {
    const prevBest = fit[bestIdx]!;
    for (let i = 0; i < np; i++) {
      let r1: number, r2: number;
      do r1 = Math.floor(rand() * np);
      while (r1 === i);
      do r2 = Math.floor(rand() * np);
      while (r2 === i || r2 === r1);
      const F = Fmin + rand() * (Fmax - Fmin);
      const jrand = Math.floor(rand() * dim);
      const best = pop[bestIdx]!;
      const trial = pop[i]!.slice();
      for (let d = 0; d < dim; d++) {
        if (rand() < CR || d === jrand) {
          const [lo, hi] = bounds[d]!;
          trial[d] = clamp(best[d]! + F * (pop[r1]![d]! - pop[r2]![d]!), lo, hi);
        }
      }
      const ft = evalf(trial);
      if (ft <= fit[i]!) {
        pop[i] = trial;
        fit[i] = ft;
        if (ft < fit[bestIdx]!) bestIdx = i;
      }
    }
    trace.push(fit[bestIdx]!);
    opts.onGeneration?.(gen, fit[bestIdx]!);
    if (prevBest - fit[bestIdx]! > tol) stall = 0;
    else if (++stall >= patience) break;
  }
  return {
    x: pop[bestIdx]!.slice(),
    fx: fit[bestIdx]!,
    evaluations,
    iterations: Math.min(gen, maxGen),
    trace,
  };
}

export interface NMOptions {
  /** Initial simplex step per coordinate (absolute). Default 5 % of the bound width (min 1e-3). */
  step?: readonly number[];
  maxIterations?: number;
  /** Convergence: spread of function values and simplex size. Default 1e-10. */
  tol?: number;
}

/**
 * Nelder–Mead downhill simplex with box bounds enforced by clipping. Uses the standard
 * coefficients reflection 1, expansion 2, contraction 0.5 and shrink 0.5
 * (Nelder & Mead 1965).
 */
export function nelderMead(
  f: (x: readonly number[]) => number,
  x0: readonly number[],
  bounds: Bounds,
  opts: NMOptions = {},
): OptimResult {
  const dim = x0.length;
  const maxIt = opts.maxIterations ?? 400 * dim;
  const tol = opts.tol ?? 1e-10;
  const clip = (x: number[]) => x.map((v, d) => clamp(v, bounds[d]![0], bounds[d]![1]));
  let evaluations = 0;
  const evalf = (x: readonly number[]) => {
    evaluations++;
    const v = f(x);
    return Number.isFinite(v) ? v : Infinity;
  };
  const simplex: number[][] = [clip(x0.slice())];
  for (let d = 0; d < dim; d++) {
    const [lo, hi] = bounds[d]!;
    const step = opts.step?.[d] ?? Math.max(0.05 * (hi - lo), 1e-3);
    const p = simplex[0]!.slice();
    p[d] = p[d]! + step <= hi ? p[d]! + step : p[d]! - step;
    simplex.push(clip(p));
  }
  let values = simplex.map(evalf);
  const trace: number[] = [];
  let it: number;
  for (it = 0; it < maxIt; it++) {
    const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const sorted = order.map(([, i]) => simplex[i]!);
    values = order.map(([v]) => v);
    simplex.splice(0, simplex.length, ...sorted);
    trace.push(values[0]!);
    const spreadF = Math.abs(values[dim]! - values[0]!);
    let size = 0;
    for (let i = 1; i <= dim; i++) {
      for (let d = 0; d < dim; d++)
        size = Math.max(size, Math.abs(simplex[i]![d]! - simplex[0]![d]!));
    }
    if (spreadF <= tol && size <= Math.sqrt(tol)) break;

    const centroid = new Array<number>(dim).fill(0);
    for (let i = 0; i < dim; i++)
      for (let d = 0; d < dim; d++) centroid[d]! += simplex[i]![d]! / dim;
    const worst = simplex[dim]!;
    const along = (t: number) => clip(centroid.map((c, d) => c + t * (c - worst[d]!)));
    const xr = along(1);
    const fr = evalf(xr);
    if (fr < values[0]!) {
      const xe = along(2);
      const fe = evalf(xe);
      if (fe < fr) {
        simplex[dim] = xe;
        values[dim] = fe;
      } else {
        simplex[dim] = xr;
        values[dim] = fr;
      }
    } else if (fr < values[dim - 1]!) {
      simplex[dim] = xr;
      values[dim] = fr;
    } else {
      const outside = fr < values[dim]!;
      const xc = along(outside ? 0.5 : -0.5);
      const fc = evalf(xc);
      if (fc < (outside ? fr : values[dim]!)) {
        simplex[dim] = xc;
        values[dim] = fc;
      } else {
        const best = simplex[0]!;
        for (let i = 1; i <= dim; i++) {
          simplex[i] = clip(simplex[i]!.map((v, d) => best[d]! + 0.5 * (v - best[d]!)));
          values[i] = evalf(simplex[i]!);
        }
      }
    }
  }
  const i0 = argmin(values);
  return { x: simplex[i0]!.slice(), fx: values[i0]!, evaluations, iterations: it, trace };
}

function argmin(xs: readonly number[]): number {
  let b = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i]! < xs[b]!) b = i;
  return b;
}
