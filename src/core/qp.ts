/**
 * Exact optimal blend composition for a fixed set of solvents.
 *
 * Problem (convex quadratic programme, QP):
 *
 *   minimise    f(φ) = Ra²(Σφᵢ·δᵢ, δ_target) + Σ gᵢ·φᵢ
 *   subject to  Σφᵢ = 1,   loᵢ ≤ φᵢ ≤ hiᵢ
 *
 * where Ra² = 4ΔδD² + ΔδP² + ΔδH² (Hansen 2007, ch. 1), δ mixes linearly by volume
 * fraction, and the optional linear term g (e.g. cost × weight) defaults to 0.
 *
 * In scaled coordinates s = (2δD, δP, δH), Ra² is ‖Aφ − b‖², so f is a convex quadratic
 * on a polytope. The global minimum lies in the relative interior of some face of the
 * polytope. Each face is fixed by giving every component one of three states (free, at
 * lo, at hi). On a face, the stationary point of the equality-constrained least-squares
 * problem satisfies the KKT conditions (Nocedal & Wright 2006, *Numerical Optimization*,
 * 2nd ed., §16.1). It is computed in a null-space form with a QR factorisation (see
 * `solveFace`). The solver checks all 3ⁿ faces (n ≤ 5) and returns the feasible
 * stationary point with the lowest f.
 * Because f is convex, that point is the global optimum; the result is exact up to
 * floating-point error, with no starting point and no iteration.
 *
 * A face whose reduced system is rank-deficient (collinear or coplanar components) is skipped.
 * This loses nothing: the minimum over such a face is also reached on its relative
 * boundary, which is a lower-dimensional face that is checked anyway.
 *
 * This is the problem solved by the original VB.NET program (Jabbari et al. 2018, which
 * used Microsoft Solver Foundation), by desktop v2.1 (SLSQP), by the web finder
 * (closest point on a simplex) and by OpenHSP Lab (bounded active set).
 */
import type { HSP } from './types';

/** Feasibility tolerance on bounds and on Σφ = 1 (dimensionless). */
export const QP_TOL = 1e-10;
/** Largest set size accepted (3⁵ = 243 faces). */
export const QP_MAX_COMPONENTS = 5;

export interface BlendQPInput {
  /** Component HSPs (unscaled δD, δP, δH). */
  readonly points: readonly HSP[];
  /** Target HSP (unscaled). */
  readonly target: HSP;
  /** Lower bounds on φ (default 0). */
  readonly lo?: readonly number[];
  /** Upper bounds on φ (default 1). */
  readonly hi?: readonly number[];
  /** Optional linear term gᵢ added to the objective, in MPa (e.g. costWeight × costᵢ). */
  readonly linear?: readonly number[];
}

export interface BlendQPSolution {
  /** Optimal volume fractions (same order as `points`), Σ = 1. */
  readonly fractions: number[];
  /** Blend HSP at the optimum (unscaled). */
  readonly hsp: HSP;
  /** Ra² at the optimum, MPa. */
  readonly ra2: number;
  /** Ra at the optimum, MPa^0.5. */
  readonly ra: number;
  /** Objective value f = Ra² + gᵀφ. */
  readonly objective: number;
}

/**
 * Returns the exact constrained optimum, or `null` if the bounds are infeasible
 * (Σlo > 1 or Σhi < 1). Invalid bounds (lo > hi, outside [0, 1]) throw.
 */
export function solveBlendQP(input: BlendQPInput): BlendQPSolution | null {
  const { points, target } = input;
  const n = points.length;
  if (n < 1 || n > QP_MAX_COMPONENTS) {
    throw new Error(`The blend solver accepts 1–${QP_MAX_COMPONENTS} components (got ${n}).`);
  }
  const lo = input.lo ?? new Array<number>(n).fill(0);
  const hi = input.hi ?? new Array<number>(n).fill(1);
  const g = input.linear ?? null;
  if (lo.length !== n || hi.length !== n || (g && g.length !== n)) {
    throw new Error('Bounds and linear terms must have one entry per component.');
  }
  let sumLo = 0;
  let sumHi = 0;
  for (let i = 0; i < n; i++) {
    const l = lo[i]!;
    const h = hi[i]!;
    if (!Number.isFinite(l) || !Number.isFinite(h) || l < 0 || h > 1 || l > h) {
      throw new Error('Fraction bounds must satisfy 0 ≤ lo ≤ hi ≤ 1.');
    }
    if (g && !Number.isFinite(g[i]!)) throw new Error('Linear objective terms must be finite.');
    sumLo += l;
    sumHi += h;
  }
  if (sumLo > 1 + QP_TOL || sumHi < 1 - QP_TOL) return null;

  // Scaled columns a_i = (2δD, δP, δH) and scaled target b.
  const A: number[][] = points.map((p) => [2 * p[0], p[1], p[2]]);
  const b = [2 * target[0], target[1], target[2]];

  let bestPhi: number[] | null = null;
  let bestF = Infinity;

  const free: number[] = [];
  const phi = new Array<number>(n).fill(0);
  const grad = new Array<number>(n).fill(0);

  // Faces in order of increasing number of fixed components. A face point that is primal
  // feasible and satisfies the KKT sign conditions is the global optimum (convexity), so
  // the search stops there. The rest of the enumeration is only a fallback for
  // degenerate or round-off cases.
  for (const state of faceOrder(n)) {
    let skip = false;
    for (let i = 0; i < n; i++) if (state[i] === 2 && hi[i] === lo[i]) skip = true; // same as "at lo"
    if (skip) continue;

    free.length = 0;
    let fixedSum = 0;
    let freeLo = 0;
    let freeHi = 0;
    for (let i = 0; i < n; i++) {
      if (state[i] === 0) {
        free.push(i);
        freeLo += lo[i]!;
        freeHi += hi[i]!;
      } else {
        const v = state[i] === 1 ? lo[i]! : hi[i]!;
        phi[i] = v;
        fixedSum += v;
      }
    }
    const m = 1 - fixedSum;
    const k = free.length;
    if (k === 0) {
      if (Math.abs(m) > QP_TOL) continue;
    } else {
      if (m < freeLo - QP_TOL || m > freeHi + QP_TOL) continue;
      if (!solveFace(A, b, g, phi, free, m)) continue; // singular face
      let feasible = true;
      for (const i of free) {
        const v = phi[i]!;
        if (!Number.isFinite(v) || v < lo[i]! - QP_TOL || v > hi[i]! + QP_TOL) {
          feasible = false;
          break;
        }
      }
      if (!feasible) continue;
    }
    const f = objectiveAt(A, b, g, phi);
    if (f < bestF - 1e-15 * Math.max(1, Math.abs(bestF)) || bestPhi === null) {
      bestF = f;
      bestPhi = phi.slice();
    }
    if (kktOptimal(A, b, g, phi, state, lo, hi, grad)) break;
  }
  if (!bestPhi) return null;

  // Clamp round-off and restore Σφ = 1 exactly where possible.
  const out = bestPhi.map((v, i) => Math.min(hi[i]!, Math.max(lo[i]!, v)));
  repairSum(out, lo, hi);
  const ra2 = raSquaredScaled(A, b, out);
  const hsp: HSP = mixUnscaled(points, out);
  return {
    fractions: out,
    hsp,
    ra2,
    ra: Math.sqrt(ra2),
    objective: g ? ra2 + dot(g, out) : ra2,
  };
}

/** Face states (0 free, 1 at lo, 2 at hi) ordered by number of fixed components. */
const FACE_CACHE = new Map<number, number[][]>();
function faceOrder(n: number): number[][] {
  let list = FACE_CACHE.get(n);
  if (!list) {
    list = [];
    for (let code = 0; code < 3 ** n; code++) {
      const st: number[] = [];
      let c = code;
      for (let i = 0; i < n; i++) {
        st.push(c % 3);
        c = Math.floor(c / 3);
      }
      list.push(st);
    }
    const fixed = (st: number[]) => st.reduce((a, v) => a + (v ? 1 : 0), 0);
    list.sort((x, y) => fixed(x) - fixed(y));
    FACE_CACHE.set(n, list);
  }
  return list;
}

/**
 * KKT conditions for min f(φ) s.t. Σφ = 1, lo ≤ φ ≤ hi at a primal-feasible φ. There
 * must be a multiplier μ such that ∇fᵢ + μ = 0 for free i, ∇fᵢ + μ ≥ 0 for i at lo,
 * and ∇fᵢ + μ ≤ 0 for i at hi. Here ∇f = 2Aᵀ(Aφ − b) + g.
 */
function kktOptimal(
  A: readonly (readonly number[])[],
  b: readonly number[],
  g: readonly number[] | null,
  phi: readonly number[],
  state: readonly number[],
  lo: readonly number[],
  hi: readonly number[],
  grad: number[],
): boolean {
  const n = phi.length;
  let r0 = -b[0]!;
  let r1 = -b[1]!;
  let r2 = -b[2]!;
  for (let i = 0; i < n; i++) {
    const a = A[i]!;
    r0 += phi[i]! * a[0]!;
    r1 += phi[i]! * a[1]!;
    r2 += phi[i]! * a[2]!;
  }
  let scale = 1;
  for (let i = 0; i < n; i++) {
    const a = A[i]!;
    grad[i] = 2 * (a[0]! * r0 + a[1]! * r1 + a[2]! * r2) + (g ? g[i]! : 0);
    scale = Math.max(scale, Math.abs(grad[i]!));
  }
  const tol = 1e-9 * scale;
  // feasible interval for μ
  let muLo = -Infinity;
  let muHi = Infinity;
  for (let i = 0; i < n; i++) {
    const gi = grad[i]!;
    if (state[i] === 0) {
      muLo = Math.max(muLo, -gi - tol);
      muHi = Math.min(muHi, -gi + tol);
    } else if (lo[i] === hi[i]) {
      continue; // fixed in both directions
    } else if (state[i] === 1) {
      muLo = Math.max(muLo, -gi - tol); // ∇fᵢ + μ ≥ 0
    } else {
      muHi = Math.min(muHi, -gi + tol); // ∇fᵢ + μ ≤ 0
    }
  }
  return muLo <= muHi;
}

/**
 * Optimum on one face. The sum constraint is eliminated by writing the last free
 * fraction as x_last = m − Σ z_p, which leaves an unconstrained least-squares problem
 *
 *   min ‖D z − c‖² + hᵀz,   D = [a_p − a_last]  (3 × (k−1)),   c = r − m·a_last,
 *
 * with h_p = g_p − g_last. D = QR is computed by modified Gram–Schmidt with
 * re-orthogonalisation. Because the normal-equations matrix DᵀD is never formed, the
 * condition number is not squared, and nearly collinear sets are still solved
 * accurately. Writes the free entries of `phi`; returns false if D is rank-deficient.
 */
function solveFace(
  A: readonly (readonly number[])[],
  b: readonly number[],
  g: readonly number[] | null,
  phi: number[],
  free: readonly number[],
  m: number,
): boolean {
  const k = free.length;
  if (k === 1) {
    phi[free[0]!] = m;
    return true;
  }
  if (k - 1 > 3) return false; // more than 3 directions in 3-D space: always rank-deficient
  // residual target r = b − Σ_fixed φ_j a_j
  let r0 = b[0]!;
  let r1 = b[1]!;
  let r2 = b[2]!;
  for (let j = 0; j < phi.length; j++) {
    if (free.includes(j)) continue;
    const v = phi[j]!;
    if (v === 0) continue;
    const a = A[j]!;
    r0 -= v * a[0]!;
    r1 -= v * a[1]!;
    r2 -= v * a[2]!;
  }
  const last = A[free[k - 1]!]!;
  const c = [r0 - m * last[0]!, r1 - m * last[1]!, r2 - m * last[2]!];
  const nz = k - 1;
  const Q: number[][] = [];
  const R: number[][] = Array.from({ length: nz }, () => new Array<number>(nz).fill(0));
  for (let j = 0; j < nz; j++) {
    const a = A[free[j]!]!;
    const d = [a[0]! - last[0]!, a[1]! - last[1]!, a[2]! - last[2]!];
    const norm0 = Math.hypot(d[0]!, d[1]!, d[2]!);
    if (norm0 === 0) return false;
    const v = d.slice();
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < j; i++) {
        const q = Q[i]!;
        const proj = q[0]! * v[0]! + q[1]! * v[1]! + q[2]! * v[2]!;
        R[i]![j] = R[i]![j]! + proj;
        v[0] = v[0]! - proj * q[0]!;
        v[1] = v[1]! - proj * q[1]!;
        v[2] = v[2]! - proj * q[2]!;
      }
    }
    const nv = Math.hypot(v[0]!, v[1]!, v[2]!);
    if (nv <= 1e-12 * norm0) return false; // dependent direction
    R[j]![j] = nv;
    Q.push([v[0]! / nv, v[1]! / nv, v[2]! / nv]);
  }
  // rhs = Qᵀc − y, with Rᵀ y = h/2 (forward substitution)
  const y = new Array<number>(nz).fill(0);
  if (g) {
    const gl = g[free[k - 1]!]!;
    for (let i = 0; i < nz; i++) {
      let s = (g[free[i]!]! - gl) / 2;
      for (let p = 0; p < i; p++) s -= R[p]![i]! * y[p]!;
      y[i] = s / R[i]![i]!;
    }
  }
  const rhs = Q.map((q, i) => q[0]! * c[0]! + q[1]! * c[1]! + q[2]! * c[2]! - y[i]!);
  // back substitution R z = rhs
  const z = new Array<number>(nz).fill(0);
  for (let i = nz - 1; i >= 0; i--) {
    let s = rhs[i]!;
    for (let p = i + 1; p < nz; p++) s -= R[i]![p]! * z[p]!;
    z[i] = s / R[i]![i]!;
  }
  let sumZ = 0;
  for (let i = 0; i < nz; i++) {
    phi[free[i]!] = z[i]!;
    sumZ += z[i]!;
  }
  phi[free[k - 1]!] = m - sumZ;
  return true;
}

function raSquaredScaled(
  A: readonly (readonly number[])[],
  b: readonly number[],
  phi: readonly number[],
): number {
  let d0 = -b[0]!;
  let d1 = -b[1]!;
  let d2 = -b[2]!;
  for (let i = 0; i < phi.length; i++) {
    const v = phi[i]!;
    const a = A[i]!;
    d0 += v * a[0]!;
    d1 += v * a[1]!;
    d2 += v * a[2]!;
  }
  return d0 * d0 + d1 * d1 + d2 * d2;
}

function objectiveAt(
  A: readonly (readonly number[])[],
  b: readonly number[],
  g: readonly number[] | null,
  phi: readonly number[],
): number {
  const f = raSquaredScaled(A, b, phi);
  return g ? f + dot(g, phi) : f;
}

function dot(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

function mixUnscaled(points: readonly HSP[], phi: readonly number[]): HSP {
  let d = 0;
  let p = 0;
  let h = 0;
  for (let i = 0; i < points.length; i++) {
    const v = phi[i]!;
    d += v * points[i]![0];
    p += v * points[i]![1];
    h += v * points[i]![2];
  }
  return [d, p, h];
}

/** Puts the (≤ QP_TOL-sized) round-off of Σφ onto a component that has slack. */
function repairSum(phi: number[], lo: readonly number[], hi: readonly number[]): void {
  let s = 0;
  for (const v of phi) s += v;
  const diff = 1 - s;
  if (diff === 0) return;
  let best = -1;
  let room = -1;
  for (let i = 0; i < phi.length; i++) {
    const slack = diff > 0 ? hi[i]! - phi[i]! : phi[i]! - lo[i]!;
    if (slack >= Math.abs(diff) && phi[i]! > room) {
      room = phi[i]!;
      best = i;
    }
  }
  if (best >= 0) phi[best] = phi[best]! + diff;
}
