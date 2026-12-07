/**
 * Small numerical utilities: seeded PRNG, combinations and binomial coefficients.
 */

/**
 * Mulberry32 pseudo-random generator: fast, 32-bit state, deterministic for a given seed.
 * Used so that fits and searches are reproducible (same seed → same result).
 * Not cryptographically secure.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Binomial coefficient C(n, k) as a float (exact for the sizes used here). */
export function binomial(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0) {
    throw new Error('binomial: n and k must be non-negative integers.');
  }
  if (k > n) return 0;
  const kk = Math.min(k, n - k);
  let c = 1;
  for (let i = 1; i <= kk; i++) c = (c * (n - kk + i)) / i;
  return Math.round(c);
}

/**
 * All k-element index combinations of {0 … n−1}, in lexicographic order (the same
 * order as Python's `itertools.combinations`, which legacy desktop v2.1 used).
 */
export function* combinations(n: number, k: number): Generator<number[]> {
  if (k < 0 || k > n) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  if (k === 0) {
    yield [];
    return;
  }
  for (;;) {
    yield idx.slice();
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i] = idx[i]! + 1;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1]! + 1;
  }
}

/** Arithmetic mean of a non-empty array. */
export function mean(xs: readonly number[]): number {
  if (xs.length === 0) throw new Error('mean of empty array');
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Clamps x to [lo, hi]. */
export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
