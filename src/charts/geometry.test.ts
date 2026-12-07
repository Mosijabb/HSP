import { describe, expect, it } from 'vitest';
import { axisTitle, plotCoords, projectionOutline } from './geometry';

describe('sphere geometry', () => {
  const c = [18, 9, 7] as const;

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
