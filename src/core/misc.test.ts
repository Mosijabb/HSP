import { describe, expect, it } from 'vitest';
import { clamp, mean, mulberry32 } from './math';
import { differentialEvolution, nelderMead } from './optimizers';
import { predictHSP } from './predict';

describe('mulberry32', () => {
  it('is deterministic and in [0, 1)', () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('optimisers', () => {
  const sphere = (x: readonly number[]) => x.reduce((s, v, i) => s + (v - i - 1) ** 2, 0);
  const rosen = (x: readonly number[]) => 100 * (x[1]! - x[0]! ** 2) ** 2 + (1 - x[0]!) ** 2;

  it('differential evolution finds the minimum of a shifted sphere and Rosenbrock', () => {
    const r = differentialEvolution(sphere, [
      [-5, 5],
      [-5, 5],
      [-5, 5],
    ]);
    r.x.forEach((v, i) => expect(v).toBeCloseTo(i + 1, 3));
    expect(r.trace.length).toBe(r.iterations);
    const rr = differentialEvolution(
      rosen,
      [
        [-2, 2],
        [-2, 2],
      ],
      { maxGenerations: 400, seed: 3 },
    );
    expect(rr.fx).toBeLessThan(1e-4);
  });

  it('handles non-finite objective values and injected starting points', () => {
    const r = differentialEvolution((x) => (x[0]! < 0 ? Number.NaN : (x[0]! - 1) ** 2), [[-3, 3]], {
      initial: [[1]],
      maxGenerations: 5,
    });
    expect(r.fx).toBeCloseTo(0, 12);
  });

  it('Nelder–Mead converges on smooth problems and respects bounds', () => {
    const r = nelderMead(
      sphere,
      [0, 0, 0],
      [
        [-5, 5],
        [-5, 5],
        [-5, 5],
      ],
    );
    r.x.forEach((v, i) => expect(v).toBeCloseTo(i + 1, 4));
    const b = nelderMead((x) => (x[0]! - 10) ** 2, [0], [[-1, 2]]);
    expect(b.x[0]).toBeCloseTo(2, 6);
    const rr = nelderMead(
      rosen,
      [-1.2, 1],
      [
        [-2, 2],
        [-2, 2],
      ],
    );
    expect(rr.fx).toBeLessThan(1e-6);
    const nan = nelderMead((x) => (x[0]! > 1 ? Number.NaN : (x[0]! - 0.5) ** 2), [0], [[-1, 3]], {
      step: [0.5],
    });
    expect(nan.x[0]).toBeCloseTo(0.5, 5);
  });
});

describe('helpers', () => {
  it('mean and clamp', () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(() => mean([])).toThrow();
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
});

describe('predictHSP extension point', () => {
  it('is a stub that rejects with "not implemented"', async () => {
    await expect(predictHSP('CCO')).rejects.toThrow('not implemented');
  });
});
