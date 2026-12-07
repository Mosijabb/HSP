import { describe, expect, it } from 'vitest';
import { raSquared } from '@/core';
import { axisTitle, plotCoords, projectionOutline, sphereMesh, sphereRings } from './geometry';

describe('sphere geometry', () => {
  const c = [18, 9, 7] as const;

  it('every mesh vertex lies exactly on the Ra = R0 surface (plain and scaled views)', () => {
    for (const scaled of [false, true]) {
      const m = sphereMesh(c, 6, scaled, 12, 18);
      expect(m.i.length).toBe(m.j.length);
      for (let v = 0; v < m.x.length; v++) {
        const dD = scaled ? m.x[v]! / 2 : m.x[v]!;
        expect(Math.sqrt(raSquared([dD, m.y[v]!, m.z[v]!], c))).toBeCloseTo(6, 9);
      }
      expect(Math.max(...m.i, ...m.j, ...m.k)).toBeLessThan(m.x.length);
    }
  });

  it('wireframe rings lie on the surface', () => {
    const r = sphereRings(c, 5, false, 30);
    for (let v = 0; v < r.x.length; v++) {
      if (Number.isNaN(r.x[v]!)) continue;
      expect(Math.sqrt(raSquared([r.x[v]!, r.y[v]!, r.z[v]!], c))).toBeCloseTo(5, 9);
    }
  });

  it('2-D outline: circle of radius R0 in Ra-scaled view, R0/2 on the plain δD axis', () => {
    const scaled = projectionOutline(c, 6, 'DP', true, 8);
    expect(Math.max(...scaled.x) - 36).toBeCloseTo(6, 9);
    const plain = projectionOutline(c, 6, 'DP', false, 8);
    expect(Math.max(...plain.x) - 18).toBeCloseTo(3, 9);
    expect(Math.max(...plain.y) - 9).toBeCloseTo(6, 9);
    const ph = projectionOutline(c, 6, 'PH', false, 8);
    expect(Math.max(...ph.x) - 9).toBeCloseTo(6, 9);
  });

  it('coordinates and axis titles carry units', () => {
    expect(plotCoords(c, true)).toEqual([36, 9, 7]);
    expect(axisTitle(0, true)).toBe('2δD (MPa½)');
    expect(axisTitle(0, false)).toBe('δD (MPa½)');
    expect(axisTitle(2, false)).toBe('δH (MPa½)');
  });
});
