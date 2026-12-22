/**
 * Geometry for the 3-D Hansen space scene: an orthographic camera (azimuth/elevation),
 * the scene box and its framing, tick values, and the exact screen outline of a sphere
 * (or the plain-axes ellipsoid). Pure functions, no DOM, so they are unit-tested.
 *
 * Plot coordinates are (δD or 2δD, δP, δH): see geometry.ts.
 */
import type { HSP } from '@/core';
import { plotCoords } from './geometry';

export type V3 = [number, number, number];

export interface View {
  /** Azimuth around the δH axis (radians). */
  az: number;
  /** Elevation above the δD–δP plane (radians). */
  el: number;
}

export const DEG = Math.PI / 180;
export const EL_MIN = -30 * DEG;
export const EL_MAX = 90 * DEG;

export type ViewPreset = 'iso' | 'dp' | 'dh' | 'ph';

/** An oblique view, and straight views onto each pair of axes. */
export const VIEW_PRESETS: Record<ViewPreset, View> = {
  iso: { az: -128 * DEG, el: 22 * DEG },
  // look down the δH axis: δD to the right, δP up
  dp: { az: 0, el: 90 * DEG },
  // look along the δP axis: δD to the right, δH up
  dh: { az: 0, el: 0 },
  // look along the δD axis: δP to the right, δH up
  ph: { az: -90 * DEG, el: 0 },
};

export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Camera basis in data space: u = screen right, v = screen up, w = into the screen
 * (away from the viewer). The δH axis always projects onto screen-up or the depth.
 */
export function basis({ az, el }: View): { u: V3; v: V3; w: V3 } {
  const [sa, ca, se, ce] = [Math.sin(az), Math.cos(az), Math.sin(el), Math.cos(el)];
  return {
    u: [ca, -sa, 0],
    v: [sa * se, ca * se, ce],
    w: [sa * ce, ca * ce, -se],
  };
}

/** Shortest signed angle from a to b, in (-π, π]. */
export function angleDelta(a: number, b: number): number {
  const d = (((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI);
  return d - Math.PI;
}

/** A "nice" tick step (1, 2 or 5 × 10ⁿ) giving about `count` intervals over `range`. */
export function niceStep(range: number, count = 4): number {
  const raw = Math.max(range, 1e-9) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
}

/** Tick values: multiples of `step` within [lo, hi]. */
export function ticks(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step)
    out.push(Math.round(v * 1e6) / 1e6 + 0); // + 0 turns -0 into 0
  return out;
}

export interface Ellipsoid {
  /** Centre in plot coordinates. */
  c: V3;
  /** Semi-axes along the plot axes. */
  semi: V3;
}

/** The solubility region in plot coordinates: a sphere (2δD axes) or an ellipsoid. */
export function sphereEllipsoid(center: HSP, r0: number, scaled: boolean): Ellipsoid {
  return { c: plotCoords(center, scaled), semi: [scaled ? r0 : r0 / 2, r0, r0] };
}

export interface Bounds {
  lo: V3;
  hi: V3;
}

export type Framing = 'focus' | 'all';

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * q;
  const a = Math.floor(i);
  const b = Math.min(sorted.length - 1, a + 1);
  return sorted[a]! + (sorted[b]! - sorted[a]!) * (i - a);
}

/** True when c lies within `f` times the semi-axes of the ellipsoid on every axis. */
function nearSphere(c: V3, e: Ellipsoid, f: number): boolean {
  return c.every((v, k) => Math.abs(v - e.c[k]!) <= f * e.semi[k]!);
}

/**
 * The scene box. `all` holds every point. `focus` holds every sphere, every point within
 * twice a sphere's reach, and the 4th–96th percentile of the points on each axis: only
 * solvents far from every sphere and out in the tails (water at δH 42, say) are left out,
 * so they do not shrink everything else.
 */
export function sceneBounds(coords: V3[], spheres: Ellipsoid[], framing: Framing): Bounds {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  const focus = framing === 'focus' && spheres.length > 0;
  const near = focus ? coords.filter((c) => spheres.some((e) => nearSphere(c, e, 2))) : [];
  for (let k = 0; k < 3; k++) {
    const vals = coords.map((c) => c[k]!).sort((a, b) => a - b);
    if (vals.length) {
      lo[k] = focus ? quantile(vals, 0.04) : vals[0]!;
      hi[k] = focus ? quantile(vals, 0.96) : vals[vals.length - 1]!;
    }
    for (const c of near) {
      lo[k] = Math.min(lo[k]!, c[k]!);
      hi[k] = Math.max(hi[k]!, c[k]!);
    }
    for (const s of spheres) {
      lo[k] = Math.min(lo[k]!, s.c[k]! - s.semi[k]!);
      hi[k] = Math.max(hi[k]!, s.c[k]! + s.semi[k]!);
    }
    if (!Number.isFinite(lo[k]!) || !Number.isFinite(hi[k]!)) {
      lo[k] = 0;
      hi[k] = 10;
    }
    // a little air around the content; never a degenerate axis
    const pad = Math.max((hi[k]! - lo[k]!) * 0.04, 0.5);
    lo[k] = lo[k]! - pad;
    hi[k] = hi[k]! + pad;
  }
  return { lo, hi };
}

export function inBounds(c: V3, b: Bounds): boolean {
  return c.every((v, k) => v >= b.lo[k]! - 1e-9 && v <= b.hi[k]! + 1e-9);
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** Depth along the view direction (larger = farther away). */
  d: number;
}

export interface Projection {
  u: V3;
  v: V3;
  w: V3;
  /** Pixels per plot unit. */
  k: number;
  mid: V3;
  at: (c: V3) => ScreenPoint;
}

export interface Viewport {
  width: number;
  height: number;
  /** Space kept free for tick labels and axis titles. */
  inset: { l: number; r: number; t: number; b: number };
}

/**
 * Orthographic projection that fits the box into the viewport for any azimuth: the scale
 * depends on the box and the elevation only, so the scene does not grow and shrink while
 * it turns, and straight views onto an axis pair fill the space.
 */
export function makeProjection(
  view: View,
  b: Bounds,
  vp: Viewport,
  zoom = 1,
  pan: { x: number; y: number } = { x: 0, y: 0 },
): Projection {
  const { u, v, w } = basis(view);
  const span = [0, 1, 2].map((k) => b.hi[k]! - b.lo[k]!) as V3;
  const mid = [0, 1, 2].map((k) => (b.lo[k]! + b.hi[k]!) / 2) as V3;
  // widest the box gets on screen over all azimuths: across, the floor diagonal; down,
  // the floor diagonal foreshortened by the elevation plus the δH edge
  const floorDiag = Math.hypot(span[0], span[1]);
  const tall = Math.abs(Math.sin(view.el)) * floorDiag + Math.abs(Math.cos(view.el)) * span[2];
  const aw = Math.max(vp.width - vp.inset.l - vp.inset.r, 40);
  const ah = Math.max(vp.height - vp.inset.t - vp.inset.b, 40);
  const k = Math.min(aw / floorDiag, ah / tall) * zoom;
  const ox = vp.inset.l + aw / 2 + pan.x;
  const oy = vp.inset.t + ah / 2 + pan.y;
  const at = (c: V3): ScreenPoint => {
    const p: V3 = [c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]];
    return { x: ox + k * dot(p, u), y: oy - k * dot(p, v), d: dot(p, w) };
  };
  return { u, v, w, k, mid, at };
}

/**
 * Screen outline of an axis-aligned ellipsoid under an orthographic camera: an ellipse
 * with shape matrix P·M·Pᵀ (P = screen basis rows, M = diag of squared semi-axes).
 * Returned as the SVG matrix that maps the unit circle onto it.
 */
export function ellipseMatrix(
  proj: Projection,
  e: Ellipsoid,
): [number, number, number, number, number, number] {
  const m: V3 = [e.semi[0] ** 2, e.semi[1] ** 2, e.semi[2] ** 2];
  const { u, v } = proj;
  const s11 = u[0] ** 2 * m[0] + u[1] ** 2 * m[1] + u[2] ** 2 * m[2];
  const s22 = v[0] ** 2 * m[0] + v[1] ** 2 * m[1] + v[2] ** 2 * m[2];
  const s12 = u[0] * v[0] * m[0] + u[1] * v[1] * m[1] + u[2] * v[2] * m[2];
  const l11 = Math.sqrt(Math.max(s11, 1e-12));
  const l21 = s12 / l11;
  const l22 = Math.sqrt(Math.max(s22 - l21 * l21, 1e-12));
  const c = proj.at(e.c);
  // unit circle (cos t, sin t) → (cx + k·l11·cos t, cy − k·(l21·cos t + l22·sin t))
  return [proj.k * l11, -proj.k * l21, 0, -proj.k * l22, c.x, c.y];
}

/** SVG path of a closed curve through screen points. */
function closedPath(pts: { x: number; y: number }[]): string {
  return `${pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('')}Z`;
}

/**
 * The ellipsoid's shadow on a plane of constant coordinate `axis` = `value`: the ellipse
 * with the two other semi-axes, as a screen path.
 */
export function planeShadow(
  proj: Projection,
  e: Ellipsoid,
  axis: 0 | 1 | 2,
  value: number,
  n = 72,
): string {
  const [a, b] = [0, 1, 2].filter((x) => x !== axis) as [number, number];
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI;
    const p: V3 = [...e.c] as V3;
    p[axis] = value;
    p[a] = e.c[a]! + e.semi[a]! * Math.cos(t);
    p[b] = e.c[b]! + e.semi[b]! * Math.sin(t);
    pts.push(proj.at(p));
  }
  return closedPath(pts);
}

/**
 * The three principal rings of the ellipsoid, split into the half facing the viewer and
 * the hidden half, so the far half can be drawn behind the points and the near half in
 * front of them.
 */
export function ringPaths(proj: Projection, e: Ellipsoid, n = 96): { front: string; back: string } {
  const dc = proj.at(e.c).d;
  let front = '';
  let back = '';
  for (const [a, b] of [
    [0, 1],
    [0, 2],
    [1, 2],
  ] as const) {
    let prev: { xy: string; isFront: boolean } | null = null;
    let open: boolean | null = null; // which half the current sub-path is in
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * 2 * Math.PI;
      const p: V3 = [...e.c] as V3;
      p[a] = e.c[a]! + e.semi[a]! * Math.cos(t);
      p[b] = e.c[b]! + e.semi[b]! * Math.sin(t);
      const s = proj.at(p);
      const xy = `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
      if (prev) {
        // each segment belongs to the half its start point is in; runs are joined so
        // dash patterns stay continuous
        const half = prev.isFront;
        const seg = open === half ? `L${xy}` : `M${prev.xy}L${xy}`;
        if (half) front += seg;
        else back += seg;
        open = half;
      }
      prev = { xy, isFront: s.d <= dc };
    }
  }
  return { front, back };
}

export interface PlacedLabel {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

/**
 * Places a name beside each point so that names do not cover each other: above the point
 * if that is free, otherwise below, right or left (greedy, in the given order). When every
 * side is taken, the side with the least overlap wins.
 */
export function placeLabels(
  items: readonly { x: number; y: number; text: string }[],
  fontSize: number,
): PlacedLabel[] {
  const taken: [number, number, number, number][] = [];
  return items.map(({ x, y, text }) => {
    const w = text.length * fontSize * 0.55;
    const candidates: PlacedLabel[] = [
      { x, y: y - 10, anchor: 'middle' },
      { x, y: y + 9 + fontSize, anchor: 'middle' },
      { x: x + 10, y: y + fontSize * 0.35, anchor: 'start' },
      { x: x - 10, y: y + fontSize * 0.35, anchor: 'end' },
    ];
    let best = candidates[0]!;
    let bestBox: [number, number, number, number] = [0, 0, 0, 0];
    let bestOverlap = Infinity;
    for (const c of candidates) {
      const x0 = c.anchor === 'middle' ? c.x - w / 2 : c.anchor === 'start' ? c.x : c.x - w;
      const box: [number, number, number, number] = [x0, c.y - fontSize, x0 + w, c.y + 2];
      const overlap = taken.reduce(
        (sum, b) =>
          sum +
          Math.max(0, Math.min(box[2], b[2]) - Math.max(box[0], b[0])) *
            Math.max(0, Math.min(box[3], b[3]) - Math.max(box[1], b[1])),
        0,
      );
      if (overlap < bestOverlap) {
        best = c;
        bestBox = box;
        bestOverlap = overlap;
      }
      if (overlap === 0) break;
    }
    taken.push(bestBox);
    return best;
  });
}
