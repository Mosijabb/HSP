import { describe, expect, it } from 'vitest';
import { raSquared } from '@/core';
import {
  angleDelta,
  basis,
  DEG,
  dot,
  ellipseMatrix,
  inBounds,
  makeProjection,
  niceStep,
  sceneBounds,
  sphereEllipsoid,
  ticks,
  VIEW_PRESETS,
  type V3,
  placeLabels,
} from './scene3d';

const vp = { width: 800, height: 600, inset: { l: 60, r: 60, t: 40, b: 60 } };

describe('3-D scene geometry', () => {
  it('the camera basis is orthonormal for any angle', () => {
    for (const az of [-170, -128, 0, 45, 90]) {
      for (const el of [-30, 0, 22, 60, 90]) {
        const { u, v, w } = basis({ az: az * DEG, el: el * DEG });
        expect(dot(u, u)).toBeCloseTo(1, 12);
        expect(dot(v, v)).toBeCloseTo(1, 12);
        expect(dot(w, w)).toBeCloseTo(1, 12);
        expect(dot(u, v)).toBeCloseTo(0, 12);
        expect(dot(u, w)).toBeCloseTo(0, 12);
        expect(dot(v, w)).toBeCloseTo(0, 12);
      }
    }
  });

  it('straight views put the named axes right and up', () => {
    const dp = basis(VIEW_PRESETS.dp);
    expect(dp.u[0]).toBeCloseTo(1, 12); // δD right
    expect(dp.v[1]).toBeCloseTo(1, 12); // δP up
    const dh = basis(VIEW_PRESETS.dh);
    expect(dh.u[0]).toBeCloseTo(1, 12);
    expect(dh.v[2]).toBeCloseTo(1, 12); // δH up
    const ph = basis(VIEW_PRESETS.ph);
    expect(ph.u[1]).toBeCloseTo(1, 12); // δP right
    expect(ph.v[2]).toBeCloseTo(1, 12);
  });

  it('the semi-axes put the surface on Ra = R0 (plain and Ra-scaled axes)', () => {
    const c = [18, 9, 7] as const;
    for (const scaled of [false, true]) {
      const e = sphereEllipsoid(c, 6, scaled);
      for (let k = 0; k < 3; k++) {
        const p = [...e.c] as V3;
        p[k] = p[k]! + e.semi[k]!;
        const hsp: V3 = [scaled ? p[0] / 2 : p[0], p[1], p[2]];
        expect(Math.sqrt(raSquared(hsp, c))).toBeCloseTo(6, 9);
      }
    }
  });

  it('a sphere projects to a circle of radius k·R0 from every angle', () => {
    const e = sphereEllipsoid([18, 9, 7], 7.5, true);
    const b = sceneBounds([], [e], 'all');
    for (const az of [-128, 10, 77]) {
      const proj = makeProjection({ az: az * DEG, el: 22 * DEG }, b, vp);
      const [a, bb, c, d] = ellipseMatrix(proj, e);
      // columns of the matrix are orthogonal and of length k·R0
      expect(Math.hypot(a, bb)).toBeCloseTo(proj.k * 7.5, 6);
      expect(Math.hypot(c, d)).toBeCloseTo(proj.k * 7.5, 6);
      expect(a * c + bb * d).toBeCloseTo(0, 6);
    }
  });

  it('the ellipsoid outline touches the projected extreme points', () => {
    const e = sphereEllipsoid([18, 9, 7], 6, false);
    const b = sceneBounds([], [e], 'all');
    const proj = makeProjection({ az: -128 * DEG, el: 22 * DEG }, b, vp);
    const [a, bb, c, d, ex, ey] = ellipseMatrix(proj, e);
    // the outline's horizontal half-width equals the largest screen-x reach of the surface
    const halfWidth = Math.hypot(a, c);
    let reach = 0;
    for (let i = 0; i < 2000; i++) {
      const th = (i / 2000) * Math.PI;
      for (let j = 0; j < 40; j++) {
        const ph = (j / 40) * 2 * Math.PI;
        const p: V3 = [
          e.c[0] + e.semi[0] * Math.sin(th) * Math.cos(ph),
          e.c[1] + e.semi[1] * Math.sin(th) * Math.sin(ph),
          e.c[2] + e.semi[2] * Math.cos(th),
        ];
        reach = Math.max(reach, Math.abs(proj.at(p).x - ex));
      }
    }
    // sampling can only fall short of the exact silhouette, and only slightly
    expect(reach).toBeLessThanOrEqual(halfWidth + 1e-9);
    expect(reach).toBeGreaterThan(halfWidth * 0.995);
    expect(ey).toBeCloseTo(proj.at(e.c).y, 9);
    expect(bb).toBeDefined();
    expect(d).toBeLessThan(0);
  });

  it('focus framing trims far solvents but always holds the sphere and its neighbours', () => {
    const coords: V3[] = [];
    for (let i = 0; i < 80; i++) coords.push([30 + (i % 10), i % 12, i % 15]);
    coords.push([36, 9, 42]); // one far outlier (water-like δH)
    const e = sphereEllipsoid([18, 9, 7], 7.5, true);
    const focus = sceneBounds(coords, [e], 'focus');
    const all = sceneBounds(coords, [e], 'all');
    expect(inBounds([36, 9, 42], all)).toBe(true);
    expect(inBounds([36, 9, 42], focus)).toBe(false);
    for (let k = 0; k < 3; k++) {
      expect(focus.lo[k]!).toBeLessThanOrEqual(e.c[k]! - e.semi[k]!);
      expect(focus.hi[k]!).toBeGreaterThanOrEqual(e.c[k]! + e.semi[k]!);
    }
    // nearly everything else stays in view
    expect(coords.filter((c) => inBounds(c, focus)).length).toBeGreaterThan(70);
    // anything within twice the sphere's reach stays, however few points there are
    const few: V3[] = [
      [36, 9, 7],
      [36 + 14.9, 9, 7],
      [36, 9 - 14.9, 7 + 14.9],
      [36, 9, 42],
    ];
    const fb = sceneBounds(few, [e], 'focus');
    expect(few.slice(0, 3).every((c) => inBounds(c, fb))).toBe(true);
    expect(inBounds([36, 9, 42], fb)).toBe(false);
  });

  it('the scale does not change while the scene turns about the δH axis', () => {
    const b = sceneBounds(
      [
        [30, 0, 0],
        [44, 20, 25],
      ],
      [],
      'all',
    );
    const k = makeProjection({ az: 0, el: 22 * DEG }, b, vp).k;
    expect(makeProjection({ az: 1.3, el: 22 * DEG }, b, vp).k).toBe(k);
    expect(makeProjection({ az: 1.3, el: 22 * DEG }, b, vp, 2).k).toBeCloseTo(2 * k, 12);
  });

  it('every box corner fits in the viewport at any angle', () => {
    const b = sceneBounds(
      [
        [28, 0, 0],
        [44, 18, 21],
      ],
      [],
      'all',
    );
    for (let az = -180; az < 180; az += 15) {
      for (const el of [-30, 0, 22, 45, 90]) {
        const proj = makeProjection({ az: az * DEG, el: el * DEG }, b, vp);
        for (const i of [0, 1])
          for (const j of [0, 1])
            for (const l of [0, 1]) {
              const s = proj.at([
                i ? b.hi[0] : b.lo[0],
                j ? b.hi[1] : b.lo[1],
                l ? b.hi[2] : b.lo[2],
              ]);
              expect(s.x).toBeGreaterThanOrEqual(vp.inset.l - 1e-6);
              expect(s.x).toBeLessThanOrEqual(vp.width - vp.inset.r + 1e-6);
              expect(s.y).toBeGreaterThanOrEqual(vp.inset.t - 1e-6);
              expect(s.y).toBeLessThanOrEqual(vp.height - vp.inset.b + 1e-6);
            }
      }
    }
  });

  it('ticks and angles', () => {
    expect(niceStep(17)).toBe(5);
    expect(niceStep(4)).toBe(1);
    expect(ticks(-0.6, 21.3, 5)).toEqual([0, 5, 10, 15, 20]);
    expect(angleDelta(170 * DEG, -170 * DEG)).toBeCloseTo(20 * DEG, 12);
    expect(angleDelta(-170 * DEG, 170 * DEG)).toBeCloseTo(-20 * DEG, 12);
  });
});

describe('placeLabels', () => {
  it('puts a lone name above its point', () => {
    expect(placeLabels([{ x: 50, y: 50, text: 'Water' }], 10)).toEqual([
      { x: 50, y: 40, anchor: 'middle' },
    ]);
  });

  it('moves a name that would cover its neighbour', () => {
    const [a, b] = placeLabels(
      [
        { x: 50, y: 50, text: 'Pyridine' },
        { x: 60, y: 50, text: 'Nitropropane' },
      ],
      10,
    );
    expect(a).toEqual({ x: 50, y: 40, anchor: 'middle' });
    expect(b!.y).toBeGreaterThan(50);
  });
});
