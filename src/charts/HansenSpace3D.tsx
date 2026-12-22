/**
 * 3-D Hansen space (spec §5.1): the solvents as points in (δD, δP, δH) space around the
 * solubility sphere, drawn as SVG with an orthographic camera, so it renders in every
 * browser (no WebGL), instantly, and exports as vector graphics.
 *
 * - The sphere is a true sphere in Ra-scaled axes (2δD) and an ellipsoid with δD semi-axis
 *   R0/2 in plain axes; its outline is exact for any camera angle (scene3d.ts).
 * - Depth cues: back walls with grids, the sphere's shadow on each wall, point shadows on
 *   the floor, shaded points that fade with distance, and rings whose hidden half is
 *   dashed. Points behind the sphere's centre are drawn behind its body.
 * - Points are coloured by class (good / borderline / poor, also told apart by symbol), by
 *   continuous RED, or by compare-mode group. Overlays: blends with tie-lines, ring marks.
 * - Drag to rotate (with momentum), scroll or pinch to zoom, double-click to reset; arrow
 *   keys, +/−, Home and 1–4 for the keyboard. Straight views onto each axis pair.
 */
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Expand, Focus, Pause, Rotate3d, RotateCcw } from 'lucide-react';
import type { BlendResult, HSP, REDClass, Sphere } from '@/core';
import { IconButton } from '@/components/IconButton';
import { cn } from '@/lib/utils';
import { RED_LABEL, RED_SCALE_MAX, type ChartTokens } from './colors';
import { axisTitle, plotCoords } from './geometry';
import { CHART_FONT } from './plotUtils';
import {
  angleDelta,
  DEG,
  EL_MAX,
  EL_MIN,
  ellipseMatrix,
  inBounds,
  makeProjection,
  niceStep,
  planeShadow,
  ringPaths,
  sceneBounds,
  sphereEllipsoid,
  ticks as tickValues,
  VIEW_PRESETS,
  type Framing,
  type V3,
  type View,
  type ViewPreset,
  type Viewport,
  placeLabels,
} from './scene3d';

export interface PointDatum {
  id: string;
  name: string;
  hsp: HSP;
  ra: number;
  red?: number;
  cls?: REDClass;
  /** Compare-mode membership label. */
  group?: string;
}

export interface SphereOverlay extends Sphere {
  name: string;
  color: string;
}

export interface SceneControl {
  /** Turns the camera to a preset view. */
  face: (preset: ViewPreset) => void;
}

export interface GroupStyle {
  key: string;
  label: string;
  color: string;
}

export interface HansenSpaceProps {
  points: PointDatum[];
  spheres: SphereOverlay[];
  scaled: boolean;
  colorBy: 'red' | 'class' | 'group';
  groups?: GroupStyle[];
  sphereOpacity: number;
  showLabels: boolean;
  blends?: BlendResult[];
  hoveredId: string | null;
  selectedId: string | null;
  tokens: ChartTokens;
  publication: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  /** Called with the chart container once drawn (for export). */
  onGraphDiv?: (gd: HTMLElement) => void;
  /** Legend labels per class (e.g. test scores on the Fit page). */
  classLabels?: Record<REDClass, string>;
  /** Points to mark with a square, e.g. misclassified solvents. */
  ringIds?: string[];
  ringLabel?: string;
  /** Controlled framing (shared with linked 2-D planes); internal state when omitted. */
  framing?: Framing;
  onFramingChange?: (f: Framing) => void;
  /** Axis normal to a wall to light up (0 = δD wall, 1 = δP wall, 2 = δH floor). */
  highlightWall?: 0 | 1 | 2 | null;
  /** Filled with camera controls for linked views. */
  controlRef?: RefObject<SceneControl | null>;
}

const AXIS_NAMES = ['dispersion', 'polar', 'hydrogen bonding'] as const;
const VIEWS: { key: ViewPreset; label: string; hint: string }[] = [
  { key: 'iso', label: '3-D', hint: 'Oblique 3-D view (1)' },
  { key: 'dp', label: 'δD·δP', hint: 'Look down the δH axis: the δD–δP plane (2)' },
  { key: 'dh', label: 'δD·δH', hint: 'Look along the δP axis: the δD–δH plane (3)' },
  { key: 'ph', label: 'δP·δH', hint: 'Look along the δD axis: the δP–δH plane (4)' },
];
/** Card width from which the scene controls fit in one row. */
const BAR_WIDE = 760;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 6;
/** Radians per dragged pixel. */
const ROTATE = 0.0075;
const INTRO_FROM: View = {
  az: VIEW_PRESETS.iso.az + 60 * DEG,
  el: VIEW_PRESETS.iso.el + 14 * DEG,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clampEl = (el: number) => clamp(el, EL_MIN, EL_MAX);
const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Linear interpolation in a Plotly-style colourscale ([0..1, '#rrggbb'] stops). */
function scaleColor(stops: [number, string][], t: number): string {
  const x = clamp(t, 0, 1);
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i]!;
    const [p0, c0] = stops[i - 1]!;
    if (x <= p1) {
      const f = p1 === p0 ? 0 : (x - p0) / (p1 - p0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      const m = a.map((v, k) => Math.round(v + (b[k]! - v) * f));
      return `rgb(${m[0]},${m[1]},${m[2]})`;
    }
  }
  return stops[stops.length - 1]![1];
}

const f1 = (v: number) => v.toFixed(1);

interface ZoomPan {
  zoom: number;
  x: number;
  y: number;
}
const NO_ZOOM: ZoomPan = { zoom: 1, x: 0, y: 0 };

function HansenSpace3DImpl({ controlRef, ...props }: HansenSpaceProps) {
  const { points, spheres, scaled, colorBy, tokens: t, publication, onHover, onSelect } = props;
  const uid = `hs${useId().replace(/[^\w-]/g, '')}`;
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View>(() =>
    publication || prefersReducedMotion() ? VIEW_PRESETS.iso : INTRO_FROM,
  );
  const [zp, setZp] = useState<ZoomPan>(NO_ZOOM);
  const [ownFraming, setOwnFraming] = useState<Framing>('focus');
  const framing = props.framing ?? ownFraming;
  const onFramingChange = props.onFramingChange;
  const setFraming = useCallback(
    (f: Framing) => {
      setOwnFraming(f);
      onFramingChange?.(f);
    },
    [onFramingChange],
  );
  const [preset, setPreset] = useState<ViewPreset | null>('iso');
  const [spinning, setSpinning] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const viewRef = useRef(view);
  const zpRef = useRef(zp);
  const vpRef = useRef<Viewport | null>(null);
  const raf = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{
    x: number;
    y: number;
    active: boolean;
    t: number;
    vAz: number;
    vEl: number;
    pinch: number | null;
  } | null>(null);

  useEffect(() => {
    viewRef.current = view;
    zpRef.current = zp;
  });

  // ---- animation (one loop at a time: intro, preset tween, momentum or spin) -------------
  const stopAnim = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
  }, []);
  const animate = useCallback((step: (dt: number, elapsed: number) => boolean) => {
    cancelAnimationFrame(raf.current);
    const t0 = performance.now();
    let last = t0;
    const tick = (now: number) => {
      const dt = Math.min(now - last, 64) / 1000;
      last = now;
      raf.current = step(dt, now - t0) ? requestAnimationFrame(tick) : 0;
    };
    raf.current = requestAnimationFrame(tick);
  }, []);
  useEffect(() => stopAnim, [stopAnim]);

  const tweenTo = useCallback(
    (target: View, ms = 650) => {
      const from = viewRef.current;
      if (prefersReducedMotion()) {
        stopAnim();
        setView(target);
        return;
      }
      const dAz = angleDelta(from.az, target.az);
      const dEl = target.el - from.el;
      animate((_, elapsed) => {
        const f = Math.min(elapsed / ms, 1);
        const e = f < 0.5 ? 4 * f ** 3 : 1 - (-2 * f + 2) ** 3 / 2;
        setView({ az: from.az + dAz * e, el: from.el + dEl * e });
        return f < 1;
      });
    },
    [animate, stopAnim],
  );

  // A short settling turn on first show makes the depth obvious (skipped for reduced motion
  // and in publication mode, where the figure must be still).
  const introPlayed = useRef(publication || prefersReducedMotion());
  useEffect(() => {
    if (introPlayed.current || publication) return;
    introPlayed.current = true;
    let finished = false;
    const target = VIEW_PRESETS.iso;
    animate((_, elapsed) => {
      const f = Math.min(elapsed / 1600, 1);
      const e = 1 - (1 - f) ** 3;
      setView({
        az: INTRO_FROM.az + (target.az - INTRO_FROM.az) * e,
        el: INTRO_FROM.el + (target.el - INTRO_FROM.el) * e,
      });
      finished = f >= 1;
      return !finished;
    });
    // unmounted mid-way (e.g. React's development double mount): play it again next time
    return () => {
      if (!finished) introPlayed.current = false;
    };
  }, [animate, publication]);

  useEffect(() => {
    if (!spinning) return;
    animate((dt) => {
      setView((v) => ({ ...v, az: v.az + dt * 0.4 }));
      return true;
    });
    return stopAnim;
  }, [spinning, animate, stopAnim]);

  const reset = useCallback(() => {
    setSpinning(false);
    setPreset('iso');
    setZp(NO_ZOOM);
    tweenTo(VIEW_PRESETS.iso);
  }, [tweenTo]);

  // ---- size and zoom ----------------------------------------------------------------------
  /** Zooms by `factor` keeping the scene point under (x, y) in place. */
  const zoomAt = useCallback((x: number, y: number, factor: number) => {
    const cur = zpRef.current;
    const z = clamp(cur.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    const r = z / cur.zoom;
    const vpNow = vpRef.current;
    if (r === 1 || !vpNow) return;
    const { inset } = vpNow;
    const ox = inset.l + (vpNow.width - inset.l - inset.r) / 2;
    const oy = inset.t + (vpNow.height - inset.t - inset.b) / 2;
    setZp({ zoom: z, x: x - ox - r * (x - ox - cur.x), y: y - oy - r * (y - oy - cur.y) });
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, [zoomAt]);

  const onGraphDiv = props.onGraphDiv;
  const ready = size !== null;
  useEffect(() => {
    if (ready && wrap.current) onGraphDiv?.(wrap.current);
  }, [ready, onGraphDiv]);

  // ---- scene ----------------------------------------------------------------------------
  const ellipsoids = useMemo(
    () => spheres.map((s) => ({ s, e: sphereEllipsoid(s.center, s.r0, scaled) })),
    [spheres, scaled],
  );
  const coords = useMemo(() => points.map((p) => plotCoords(p.hsp, scaled)), [points, scaled]);
  const bounds = useMemo(
    () =>
      sceneBounds(
        coords,
        ellipsoids.map((x) => x.e),
        framing,
      ),
    [coords, ellipsoids, framing],
  );
  const focusHidden = useMemo(() => {
    const b = sceneBounds(
      coords,
      ellipsoids.map((x) => x.e),
      'focus',
    );
    return coords.filter((c) => !inBounds(c, b)).length;
  }, [coords, ellipsoids]);
  const step = useMemo(
    () => niceStep(Math.max(...[0, 1, 2].map((k) => bounds.hi[k]! - bounds.lo[k]!))),
    [bounds],
  );

  const fontSize = publication ? 13 : 11;
  const goodCount = points.filter((p) => p.cls === 'good').length;

  // Legend rows (drawn into the SVG, so exports carry them).
  const legend = useMemo(() => {
    type Row =
      | { kind: 'sphere'; label: string; color: string }
      | { kind: 'symbol'; label: string; color: string; cls: REDClass }
      | { kind: 'ring' | 'blend'; label: string }
      | { kind: 'scale'; label: string };
    const rows: Row[] = spheres.map((s) => ({
      kind: 'sphere',
      label: `${s.name} (R0 ${s.r0.toFixed(2)})`,
      color: s.color,
    }));
    if (colorBy === 'group' && props.groups) {
      for (const g of props.groups) {
        const n = points.filter((p) => p.group === g.key).length;
        if (n)
          rows.push({ kind: 'symbol', label: `${g.label} (${n})`, color: g.color, cls: 'good' });
      }
    } else if (colorBy === 'red') {
      rows.push({ kind: 'scale', label: 'RED' });
    } else {
      for (const cls of ['good', 'borderline', 'poor'] as const) {
        const n = points.filter((p) => (p.cls ?? 'poor') === cls).length;
        if (n)
          rows.push({
            kind: 'symbol',
            label: `${(props.classLabels ?? RED_LABEL)[cls]} (${n})`,
            color: t.red[cls],
            cls,
          });
      }
    }
    if (props.ringIds?.length)
      rows.push({
        kind: 'ring',
        label: `${props.ringLabel ?? 'Marked'} (${props.ringIds.length})`,
      });
    if (props.blends?.length)
      rows.push({ kind: 'blend', label: `Blends (${props.blends.length})` });
    const charW = fontSize * 0.56;
    const width = Math.max(
      ...rows.map((r) => (r.kind === 'scale' ? 150 : r.label.length * charW + 34)),
      120,
    );
    const rowH = fontSize + 8;
    return { rows, width, rowH, height: rows.length * rowH + 12 };
  }, [
    spheres,
    colorBy,
    props.groups,
    props.classLabels,
    props.ringIds,
    props.ringLabel,
    props.blends,
    points,
    t,
    fontSize,
  ]);

  const vp = useMemo<Viewport>(() => {
    const w = size?.w ?? 800;
    const h = size?.h ?? 560;
    const wide = w >= 720;
    return {
      width: w,
      height: h,
      inset: {
        l: wide ? Math.max(70, legend.width + 36) : 56,
        r: wide ? 90 : 56,
        t: wide ? 34 : legend.height + 26,
        // narrower cards put the controls in two rows
        b: w >= BAR_WIDE ? 64 : 112,
      },
    };
  }, [size, legend]);

  const proj = useMemo(
    () => makeProjection(view, bounds, vp, zp.zoom, { x: zp.x, y: zp.y }),
    [view, bounds, vp, zp],
  );

  useEffect(() => {
    vpRef.current = vp;
  });

  // Back walls: for each axis, the face on the far side from the viewer.
  const back = [0, 1, 2].map((a) => (proj.w[a]! > 0 ? 1 : 0));
  const wallValue = (a: number) => (back[a] ? bounds.hi[a]! : bounds.lo[a]!);
  /** True when a wall faces the viewer enough to draw on it. */
  const wallVisible = (a: number) => Math.abs(proj.w[a]!) > 0.12;
  const corner = (i: number, j: number, l: number): V3 => [
    i ? bounds.hi[0] : bounds.lo[0],
    j ? bounds.hi[1] : bounds.lo[1],
    l ? bounds.hi[2] : bounds.lo[2],
  ];
  const tickSets = [0, 1, 2].map((k) => tickValues(bounds.lo[k]!, bounds.hi[k]!, step));

  const walls = [0, 1, 2].map((a) => {
    const [b, c] = [0, 1, 2].filter((x) => x !== a) as [number, number];
    const quad = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([i, j]) => {
      const idx = [0, 0, 0];
      idx[a] = back[a]!;
      idx[b] = i!;
      idx[c] = j!;
      return proj.at(corner(idx[0]!, idx[1]!, idx[2]!));
    });
    let grid = '';
    for (const [g, o] of [
      [b, c],
      [c, b],
    ] as const) {
      for (const val of tickSets[g]!) {
        const p0: V3 = [0, 0, 0];
        const p1: V3 = [0, 0, 0];
        p0[a] = p1[a] = wallValue(a);
        p0[g] = p1[g] = val;
        p0[o] = bounds.lo[o]!;
        p1[o] = bounds.hi[o]!;
        const s0 = proj.at(p0);
        const s1 = proj.at(p1);
        grid += `M${f1(s0.x)},${f1(s0.y)}L${f1(s1.x)},${f1(s1.y)}`;
      }
    }
    return {
      a,
      d: `M${quad.map((q) => `${f1(q.x)},${f1(q.y)}`).join('L')}Z`,
      grid,
    };
  });

  // Tick labels and titles on the front edges, pushed outward from the box centre.
  const centre = proj.at(proj.mid);
  const axisLabels = [0, 1, 2].flatMap((a) => {
    // an axis pointing at the viewer has no readable labels
    if (Math.hypot(proj.u[a]!, proj.v[a]!) < 0.3) return [];
    const others = [0, 1, 2].filter((x) => x !== a) as [number, number];
    const cands = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ].map(([i, j]) => {
      const m: V3 = [0, 0, 0];
      m[a] = (bounds.lo[a]! + bounds.hi[a]!) / 2;
      m[others[0]] = i ? bounds.hi[others[0]]! : bounds.lo[others[0]]!;
      m[others[1]] = j ? bounds.hi[others[1]]! : bounds.lo[others[1]]!;
      return { m, s: proj.at(m) };
    });
    // δH on the left-most vertical edge; δD and δP on the lowest floor edge
    const floor = cands.filter((c) => c.m[2] === bounds.lo[2]);
    const best =
      a === 2 || floor.length === 0
        ? cands.reduce((p, q) => (q.s.x < p.s.x ? q : p))
        : floor.reduce((p, q) => (q.s.y > p.s.y ? q : p));
    let dx = best.s.x - centre.x;
    let dy = best.s.y - centre.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const marks: { x: number; y: number; label: string }[] = [];
    for (const val of tickSets[a]!) {
      const p: V3 = [...best.m] as V3;
      p[a] = val;
      const s = proj.at(p);
      const mk = { x: s.x + dx * 15, y: s.y + dy * 15, label: String(val) };
      const prev = marks[marks.length - 1];
      if (!prev || Math.hypot(mk.x - prev.x, mk.y - prev.y) >= 24) marks.push(mk);
    }
    // titles sit beyond the tick labels; anchored on the side facing away from the box
    let anchor: 'start' | 'middle' | 'end' = dx < -0.45 ? 'end' : dx > 0.45 ? 'start' : 'middle';
    const off = anchor === 'middle' ? 44 : 32;
    let x = best.s.x + dx * off;
    let y = best.s.y + dy * off;
    // keep the title inside the canvas: estimated text width, from the longer line
    const tw = Math.max(
      axisTitle(a as 0 | 1 | 2, scaled).length * (fontSize + 1) * 0.62,
      AXIS_NAMES[a]!.length * (fontSize - 1) * 0.56,
    );
    const W0 = vp.width;
    if ((anchor === 'end' && x - tw < 4) || (anchor === 'start' && x + tw > W0 - 4)) {
      if (a === 2) {
        // no room beside the δH edge: put the title above its top end
        const top: V3 = [...best.m] as V3;
        top[2] = bounds.hi[2]!;
        const s = proj.at(top);
        x = s.x;
        y = s.y - 34;
      } else {
        // centred instead: drop below the tick labels
        y += 14;
      }
      anchor = 'middle';
    }
    if (anchor === 'middle') x = clamp(x, tw / 2 + 4, W0 - tw / 2 - 4);
    y = clamp(y, 16, vp.height - 22);
    return [{ a, marks, title: { x, y, anchor } }];
  });

  const colorOf = (p: PointDatum): string => {
    if (colorBy === 'group' && props.groups)
      return props.groups.find((g) => g.key === p.group)?.color ?? t.compare.none;
    if (colorBy === 'red')
      return scaleColor(t.redScale, Math.min(p.red ?? 0, RED_SCALE_MAX) / RED_SCALE_MAX);
    return t.red[p.cls ?? 'poor'];
  };

  // Points inside the box, with screen position and depth (0 = nearest, 1 = farthest).
  const drawn = useMemo(() => {
    const items = points.flatMap((p, i) =>
      inBounds(coords[i]!, bounds) ? [{ p, c: coords[i]!, s: proj.at(coords[i]!) }] : [],
    );
    let dMin = Infinity;
    let dMax = -Infinity;
    for (const it of items) {
      dMin = Math.min(dMin, it.s.d);
      dMax = Math.max(dMax, it.s.d);
    }
    return items.map((it) => ({
      ...it,
      fade: dMax > dMin ? (it.s.d - dMin) / (dMax - dMin) : 0,
    }));
  }, [points, coords, bounds, proj]);
  const hiddenCount = points.length - drawn.length;

  const sphereShapes = ellipsoids.map(({ s, e }) => {
    const c = proj.at(e.c);
    const rings = ringPaths(proj, e);
    // depth of the sphere's near surface
    const reach = Math.hypot(e.semi[0] * proj.w[0], e.semi[1] * proj.w[1], e.semi[2] * proj.w[2]);
    return { s, e, c, m: ellipseMatrix(proj, e), rings, front: c.d - reach };
  });

  const floorAxis = 2;
  const floorShown = wallVisible(floorAxis);
  const showHover = hover ?? props.hoveredId;
  const marked = [props.selectedId, showHover].filter(
    (x, i, a): x is string => !!x && a.indexOf(x) === i,
  );
  const labelled = props.showLabels && goodCount > 0 && goodCount <= 15;
  const named = labelled ? drawn.filter((d) => d.p.cls === 'good') : [];
  const namePos = placeLabels(
    named.map(({ p, s }) => ({ x: s.x, y: s.y, text: p.name })),
    fontSize - 1,
  );
  const ringSet = useMemo(() => new Set(props.ringIds ?? []), [props.ringIds]);
  const bodyAlpha = clamp(props.sphereOpacity, 0.04, 0.9);
  // a softer highlight on dark backgrounds
  const specAlpha = hexToRgb(t.surface).reduce((x, y) => x + y, 0) < 384 ? 0.28 : 0.5;

  // ---- pointer interaction ----------------------------------------------------------------
  const nearest = (x: number, y: number, radius: number) => {
    let best: (typeof drawn)[number] | null = null;
    let bd = radius;
    for (const d of drawn) {
      const dist = Math.hypot(d.s.x - x, d.s.y - y);
      if (dist <= bd) {
        bd = dist;
        best = d;
      }
    }
    return best;
  };
  const local = (e: ReactPointerEvent<Element>) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const setHoverId = (id: string | null) => {
    if (id === hover) return;
    setHover(id);
    onHover?.(id);
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stopAnim();
    setSpinning(false);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      active: false,
      t: performance.now(),
      vAz: 0,
      vEl: 0,
      pinch: pts.length === 2 ? Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) : null,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) {
      const p = local(e);
      setHoverId(nearest(p.x, p.y, e.pointerType === 'mouse' ? 10 : 18)?.p.id ?? null);
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      // pinch zoom about the midpoint
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      if (d.pinch) {
        const r = wrap.current!.getBoundingClientRect();
        zoomAt(
          (pts[0]!.x + pts[1]!.x) / 2 - r.left,
          (pts[0]!.y + pts[1]!.y) / 2 - r.top,
          dist / d.pinch,
        );
      }
      d.pinch = dist;
      d.active = true;
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active && Math.hypot(dx, dy) < 4) return;
    if (!d.active) {
      d.active = true;
      setPreset(null);
      setHoverId(null);
    }
    const now = performance.now();
    const dt = Math.max((now - d.t) / 1000, 1e-3);
    // smoothed angular velocity, for momentum on release
    d.vAz = 0.7 * d.vAz + 0.3 * ((dx * ROTATE) / dt);
    d.vEl = 0.7 * d.vEl + 0.3 * ((dy * ROTATE) / dt);
    d.x = e.clientX;
    d.y = e.clientY;
    d.t = now;
    setView((v) => ({ az: v.az + dx * ROTATE, el: clampEl(v.el + dy * ROTATE) }));
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) return;
    drag.current = null;
    if (!d) return;
    if (!d.active) {
      const p = local(e);
      const hit = nearest(p.x, p.y, e.pointerType === 'mouse' ? 10 : 18);
      if (hit) onSelect?.(hit.p.id);
      return;
    }
    // momentum, unless the pointer rested before letting go
    if (prefersReducedMotion() || performance.now() - d.t > 80) return;
    let { vAz, vEl } = d;
    if (Math.hypot(vAz, vEl) < 0.3) return;
    animate((dt) => {
      const decay = Math.exp(-dt * 3.5);
      vAz *= decay;
      vEl *= decay;
      setView((v) => ({ az: v.az + vAz * dt, el: clampEl(v.el + vEl * dt) }));
      return Math.hypot(vAz, vEl) > 0.05;
    });
  };
  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) drag.current = null;
  };

  const goPreset = (p: ViewPreset) => {
    setSpinning(false);
    setPreset(p);
    tweenTo(VIEW_PRESETS[p]);
  };
  // camera control for linked views (e.g. a plane's "face this wall" button)
  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = { face: goPreset };
    return () => {
      controlRef.current = null;
    };
  });

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const stepA = 5 * DEG;
    const cur = viewRef.current;
    const keyViews: Record<string, View> = {
      ArrowLeft: { ...cur, az: cur.az - stepA },
      ArrowRight: { ...cur, az: cur.az + stepA },
      ArrowUp: { ...cur, el: clampEl(cur.el + stepA) },
      ArrowDown: { ...cur, el: clampEl(cur.el - stepA) },
    };
    const presetKeys: Record<string, ViewPreset> = { '1': 'iso', '2': 'dp', '3': 'dh', '4': 'ph' };
    const w = wrap.current?.clientWidth ?? 800;
    const h = wrap.current?.clientHeight ?? 560;
    if (keyViews[e.key]) {
      stopAnim();
      setSpinning(false);
      setPreset(null);
      setView(keyViews[e.key]!);
    } else if (presetKeys[e.key]) goPreset(presetKeys[e.key]!);
    else if (e.key === '+' || e.key === '=') zoomAt(w / 2, h / 2, 1.25);
    else if (e.key === '-' || e.key === '_') zoomAt(w / 2, h / 2, 0.8);
    else if (e.key === 'Home' || e.key === '0') reset();
    else return;
    e.preventDefault();
  };

  // ---- drawing ------------------------------------------------------------------------------
  const symbol = (d: (typeof drawn)[number]) => {
    const { p, s, fade } = d;
    const color = colorOf(p);
    const cls = colorBy === 'group' ? 'good' : (p.cls ?? 'poor');
    const scale =
      (1.12 - 0.24 * fade) * clamp(zp.zoom ** 0.25, 0.85, 1.4) * (publication ? 1.15 : 1);
    const opacity = 1 - 0.38 * fade;
    if (cls === 'poor') {
      const r = 3.3 * scale;
      return (
        <circle
          cx={f1(s.x)}
          cy={f1(s.y)}
          r={r.toFixed(2)}
          fill={color}
          fillOpacity={0.14}
          stroke={color}
          strokeWidth={1.4}
          opacity={opacity}
        />
      );
    }
    if (cls === 'borderline') {
      const r = 5.6 * scale;
      const path = `M${f1(s.x)},${f1(s.y - r)}L${f1(s.x + r)},${f1(s.y)}L${f1(s.x)},${f1(s.y + r)}L${f1(s.x - r)},${f1(s.y)}Z`;
      return (
        <g opacity={opacity}>
          <path d={path} fill={color} stroke={t.surface} strokeWidth={0.8} />
          <path d={path} fill={`url(#${uid}-shade)`} />
        </g>
      );
    }
    const r = 4.8 * scale;
    return (
      <g opacity={opacity}>
        <circle
          cx={f1(s.x)}
          cy={f1(s.y)}
          r={r.toFixed(2)}
          fill={color}
          stroke={t.surface}
          strokeWidth={0.8}
        />
        <circle cx={f1(s.x)} cy={f1(s.y)} r={r.toFixed(2)} fill={`url(#${uid}-shade)`} />
      </g>
    );
  };

  // Depth-sorted scene items: points, sphere bodies (at their centre) and the near halves
  // of the rings (at the sphere's front surface), far to near.
  type Item = { d: number; key: string; node: ReactNode };
  const items: Item[] = drawn.map((dp) => ({ d: dp.s.d, key: dp.p.id, node: symbol(dp) }));
  sphereShapes.forEach(({ s, c, m, rings, front }, i) => {
    items.push({
      d: c.d,
      key: `body-${i}`,
      node: (
        <g pointerEvents="none">
          <path
            d={rings.back}
            fill="none"
            stroke={s.color}
            strokeWidth={1}
            strokeOpacity={0.4}
            strokeDasharray="3 4"
          />
          <g transform={`matrix(${m.map((v) => v.toFixed(3)).join(' ')})`}>
            <circle r={1} fill={`url(#${uid}-sphere-${i})`} />
            {publication ? null : (
              <circle cx={-0.36} cy={0.42} r={0.36} fill={`url(#${uid}-spec)`} />
            )}
            <circle
              r={1}
              fill="none"
              stroke={s.color}
              strokeWidth={1.6}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </g>
      ),
    });
    items.push({
      d: front,
      key: `rings-${i}`,
      node: (
        <g pointerEvents="none">
          <path
            d={rings.front}
            fill="none"
            stroke={s.color}
            strokeWidth={1.3}
            strokeOpacity={0.85}
          />
          <path
            d={`M${f1(c.x - 6)},${f1(c.y)}h12M${f1(c.x)},${f1(c.y - 6)}v12`}
            stroke={s.color}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </g>
      ),
    });
  });
  items.sort((a, b) => b.d - a.d);

  const markedPts = marked
    .map((id) => drawn.find((d) => d.p.id === id))
    .filter((d): d is (typeof drawn)[number] => !!d);
  const hoverPt = showHover ? drawn.find((d) => d.p.id === showHover) : undefined;
  const floorOf = (c: V3): V3 => [c[0], c[1], wallValue(floorAxis)];

  const ariaLabel = `Three-dimensional Hansen space: ${drawn.length} solvents${
    spheres.length
      ? ` and the ${spheres.map((s) => s.name).join(', ')} sphere${spheres.length > 1 ? 's' : ''}`
      : ''
  }. Drag or use the arrow keys to rotate, scroll or plus and minus to zoom, Home to reset. The ranking table lists the same data.`;

  const W = vp.width;
  const H = vp.height;
  // below this width the controls take two rows (see the viewport inset)
  const compactBar = W < BAR_WIDE;
  const tiny = W < 480;

  const framingCtl =
    focusHidden > 0 ? (
      <div
        className="pointer-events-auto flex items-center gap-1.5 rounded-lg border bg-card/90 py-0.5 pr-0.5 pl-2.5 text-xs shadow-raised backdrop-blur"
        style={{ color: t.inkSecondary }}
      >
        <span>
          {framing === 'focus'
            ? tiny
              ? `${hiddenCount} not shown`
              : `${hiddenCount} distant solvent${hiddenCount === 1 ? '' : 's'} outside the view`
            : tiny
              ? 'All shown'
              : `All ${points.length} solvents shown`}
        </span>
        <button
          type="button"
          onClick={() => {
            setFraming(framing === 'focus' ? 'all' : 'focus');
            setZp(NO_ZOOM);
          }}
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium whitespace-nowrap text-foreground transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          {framing === 'focus' ? (
            <>
              <Expand className="size-3.5" aria-hidden /> Show all
            </>
          ) : (
            <>
              <Focus className="size-3.5" aria-hidden /> Focus on sphere
            </>
          )}
        </button>
      </div>
    ) : null;

  const presetsCtl = (
    <div
      role="group"
      aria-label="Camera view"
      className="pointer-events-auto flex items-center gap-0.5 rounded-lg border bg-card/90 p-0.5 shadow-raised backdrop-blur"
    >
      {VIEWS.map((v) => (
        <button
          key={v.key}
          type="button"
          title={v.hint}
          aria-pressed={preset === v.key}
          onClick={() => goPreset(v.key)}
          className={cn(
            'h-7 rounded-md px-2 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
            preset === v.key && 'bg-primary text-primary-foreground hover:text-primary-foreground',
          )}
        >
          {v.label}
        </button>
      ))}
    </div>
  );

  const iconsCtl = (
    <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border bg-card/90 p-0.5 shadow-raised backdrop-blur">
      <IconButton
        label={spinning ? 'Stop rotating' : 'Rotate the scene slowly'}
        aria-pressed={spinning}
        onClick={() => {
          // spinning a straight view would only turn the picture: tilt it first
          if (!spinning && preset && preset !== 'iso')
            setView((v) => ({ ...v, el: VIEW_PRESETS.iso.el }));
          setPreset(null);
          setSpinning((x) => !x);
        }}
      >
        {spinning ? <Pause aria-hidden /> : <Rotate3d aria-hidden />}
      </IconButton>
      <IconButton label="Reset view" onClick={reset}>
        <RotateCcw aria-hidden />
      </IconButton>
    </div>
  );

  return (
    <div
      ref={wrap}
      className="relative h-full w-full overflow-hidden select-none"
      style={{ background: t.surface }}
    >
      {size ? (
        <svg
          data-export
          width={W}
          height={H}
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          className="block cursor-grab touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:cursor-grabbing"
          fontFamily={CHART_FONT}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={() => {
            if (!drag.current) setHoverId(null);
          }}
          onDoubleClick={reset}
          onKeyDown={onKey}
        >
          <defs>
            <radialGradient id={`${uid}-shade`} cx="0.5" cy="0.5" r="0.5" fx="0.34" fy="0.3">
              <stop offset="0" stopColor="#fff" stopOpacity={0.8} />
              <stop offset="0.3" stopColor="#fff" stopOpacity={0.18} />
              <stop offset="0.65" stopColor="#000" stopOpacity={0} />
              <stop offset="1" stopColor="#000" stopOpacity={0.3} />
            </radialGradient>
            <radialGradient id={`${uid}-spec`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#fff" stopOpacity={specAlpha} />
              <stop offset="1" stopColor="#fff" stopOpacity={0} />
            </radialGradient>
            {sphereShapes.map(({ s }, i) => (
              <radialGradient
                key={i}
                id={`${uid}-sphere-${i}`}
                cx="0.5"
                cy="0.5"
                r="0.5"
                fx="0.4"
                fy="0.64"
              >
                <stop offset="0" stopColor={s.color} stopOpacity={bodyAlpha * 0.55} />
                <stop offset="0.72" stopColor={s.color} stopOpacity={bodyAlpha * 1.05} />
                <stop
                  offset="1"
                  stopColor={s.color}
                  stopOpacity={Math.min(bodyAlpha * 2.6, 0.95)}
                />
              </radialGradient>
            ))}
            {sphereShapes.map(({ s }, i) => (
              <radialGradient key={`g${i}`} id={`${uid}-glow-${i}`} cx="0.5" cy="0.5" r="0.5">
                <stop offset="0" stopColor={s.color} stopOpacity={0.16} />
                <stop offset="1" stopColor={s.color} stopOpacity={0} />
              </radialGradient>
            ))}
            {colorBy === 'red' ? (
              <linearGradient id={`${uid}-red`} x1="0" x2="1" y1="0" y2="0">
                {t.redScale.map(([o, c]) => (
                  <stop key={o} offset={o} stopColor={c} />
                ))}
              </linearGradient>
            ) : null}
          </defs>

          <rect width={W} height={H} fill={t.surface} />
          {publication
            ? null
            : sphereShapes.map(({ c, m }, i) => {
                const r = Math.hypot(m[0], m[1]) * 2.4;
                return (
                  <circle
                    key={i}
                    cx={f1(c.x)}
                    cy={f1(c.y)}
                    r={f1(r)}
                    fill={`url(#${uid}-glow-${i})`}
                  />
                );
              })}

          {/* back walls with their grids */}
          {walls.map((wl) => {
            const lit = props.highlightWall === wl.a && wallVisible(wl.a);
            return (
              <g key={wl.a}>
                <path
                  d={wl.d}
                  fill={t.wall}
                  stroke={t.axis}
                  strokeWidth={1}
                  strokeLinejoin="round"
                />
                <path d={wl.grid} stroke={t.grid} strokeWidth={1} fill="none" />
                {lit ? (
                  <path
                    d={wl.d}
                    fill={spheres[0]?.color ?? t.sphere}
                    fillOpacity={0.07}
                    stroke={spheres[0]?.color ?? t.sphere}
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                  />
                ) : null}
              </g>
            );
          })}

          {/* the sphere's shadow on each wall, and drop lines from its centre */}
          {sphereShapes.map(({ s, e, c }, i) => (
            <g key={`shadow-${i}`} pointerEvents="none">
              {[0, 1, 2].filter(wallVisible).map((a) => {
                const onWall: V3 = [...e.c] as V3;
                onWall[a] = wallValue(a);
                const q = proj.at(onWall);
                return (
                  <g key={a}>
                    <path
                      d={planeShadow(proj, e, a as 0 | 1 | 2, wallValue(a))}
                      fill={s.color}
                      fillOpacity={0.05}
                      stroke={s.color}
                      strokeOpacity={0.38}
                      strokeDasharray="4 3"
                    />
                    <line
                      x1={f1(c.x)}
                      y1={f1(c.y)}
                      x2={f1(q.x)}
                      y2={f1(q.y)}
                      stroke={s.color}
                      strokeOpacity={0.5}
                      strokeDasharray="2 3"
                    />
                    <circle cx={f1(q.x)} cy={f1(q.y)} r={2.2} fill={s.color} fillOpacity={0.7} />
                  </g>
                );
              })}
            </g>
          ))}

          {/* point shadows on the floor */}
          {publication || !floorShown ? null : (
            <g fill={t.ink} fillOpacity={0.07} pointerEvents="none">
              {drawn.map((dp) => {
                const q = proj.at(floorOf(dp.c));
                return <circle key={dp.p.id} cx={f1(q.x)} cy={f1(q.y)} r={2.2} />;
              })}
            </g>
          )}

          {/* tick labels and axis titles */}
          {axisLabels.map((al) => (
            <g key={al.a} pointerEvents="none">
              {al.marks.map((mk) => (
                <text
                  key={mk.label}
                  x={f1(mk.x)}
                  y={f1(mk.y)}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={t.inkSecondary}
                  fontSize={fontSize - 1}
                >
                  {mk.label}
                </text>
              ))}
              <text x={f1(al.title.x)} y={f1(al.title.y)} textAnchor={al.title.anchor} fill={t.ink}>
                <tspan x={f1(al.title.x)} dy="-0.15em" fontSize={fontSize + 1} fontWeight={600}>
                  {axisTitle(al.a as 0 | 1 | 2, scaled)}
                </tspan>
                <tspan x={f1(al.title.x)} dy="1.25em" fontSize={fontSize - 1} fill={t.inkSecondary}>
                  {AXIS_NAMES[al.a]}
                </tspan>
              </text>
            </g>
          ))}

          {/* blends: tie-lines behind the points */}
          {props.blends?.map((b, i) => {
            const bc = proj.at(plotCoords(b.hsp, scaled));
            return (
              <g key={`tie-${i}`} pointerEvents="none">
                {b.components.map((comp) => {
                  const cc = proj.at(plotCoords(comp.hsp, scaled));
                  return (
                    <line
                      key={comp.id}
                      x1={f1(bc.x)}
                      y1={f1(bc.y)}
                      x2={f1(cc.x)}
                      y2={f1(cc.y)}
                      stroke={t.blend}
                      strokeOpacity={0.55}
                      strokeWidth={1.5}
                    />
                  );
                })}
              </g>
            );
          })}

          {/* points and spheres, far to near */}
          <g pointerEvents="none">
            {items.map((it) => (
              <g key={it.key}>{it.node}</g>
            ))}
          </g>

          {props.blends?.map((b, i) => {
            const bc = proj.at(plotCoords(b.hsp, scaled));
            const r = 6;
            return (
              <path
                key={`blend-${i}`}
                d={`M${f1(bc.x)},${f1(bc.y - r)}L${f1(bc.x + r)},${f1(bc.y)}L${f1(bc.x)},${f1(bc.y + r)}L${f1(bc.x - r)},${f1(bc.y)}Z`}
                fill={t.blend}
                stroke={t.surface}
                strokeWidth={1}
                pointerEvents="none"
              />
            );
          })}

          {ringSet.size
            ? drawn
                .filter((d) => ringSet.has(d.p.id))
                .map(({ p, s }) => (
                  <rect
                    key={`ring-${p.id}`}
                    x={f1(s.x - 7.5)}
                    y={f1(s.y - 7.5)}
                    width={15}
                    height={15}
                    fill="none"
                    stroke={t.ink}
                    strokeWidth={1.5}
                    pointerEvents="none"
                  />
                ))
            : null}

          {named.length
            ? named.map(({ p }, i) => (
                <text
                  key={`lbl-${p.id}`}
                  x={f1(namePos[i]!.x)}
                  y={f1(namePos[i]!.y)}
                  textAnchor={namePos[i]!.anchor}
                  fontSize={fontSize - 1}
                  fill={t.ink}
                  stroke={t.surface}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {p.name}
                </text>
              ))
            : null}

          {/* hovered / selected points: halo, drop line to the floor, name */}
          {markedPts.map((d) => {
            const q = proj.at(floorOf(d.c));
            return (
              <g key={`hl-${d.p.id}`} pointerEvents="none">
                {floorShown ? (
                  <>
                    <line
                      x1={f1(d.s.x)}
                      y1={f1(d.s.y)}
                      x2={f1(q.x)}
                      y2={f1(q.y)}
                      stroke={t.highlight}
                      strokeOpacity={0.6}
                      strokeDasharray="3 3"
                    />
                    <circle cx={f1(q.x)} cy={f1(q.y)} r={3} fill={t.highlight} fillOpacity={0.5} />
                  </>
                ) : null}
                <circle
                  cx={f1(d.s.x)}
                  cy={f1(d.s.y)}
                  r={10}
                  fill="none"
                  stroke={t.highlight}
                  strokeWidth={2}
                />
                {/* the hovered point already has a tooltip */}
                {d.p.id === props.selectedId ? (
                  <text
                    x={f1(d.s.x)}
                    y={f1(d.s.y - 15)}
                    textAnchor="middle"
                    fontSize={fontSize}
                    fontWeight={600}
                    fill={t.ink}
                    stroke={t.surface}
                    strokeWidth={3.5}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                  >
                    {d.p.name}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* Exports and publication figures say when points are left out; on screen the
              control bar says it (the class only applies in the page, not in a saved file). */}
          {hiddenCount > 0 ? (
            <text
              className={publication ? undefined : 'hidden'}
              x={12}
              y={H - 12}
              fontSize={fontSize - 1}
              fill={t.inkSecondary}
            >
              {`${hiddenCount} distant solvent${hiddenCount === 1 ? ' is' : 's are'} outside this view.`}
            </text>
          ) : null}

          {/* legend */}
          {legend.rows.length ? (
            <g transform="translate(12 12)" fontSize={fontSize} pointerEvents="none">
              <rect
                width={f1(legend.width)}
                height={legend.height}
                rx={8}
                fill={t.surface}
                fillOpacity={0.92}
                stroke={t.grid}
              />
              {legend.rows.map((row, i) => {
                const y = 6 + i * legend.rowH + legend.rowH / 2;
                const icon = (() => {
                  switch (row.kind) {
                    case 'sphere':
                      return (
                        <circle
                          cx={16}
                          cy={y}
                          r={6}
                          fill={row.color}
                          fillOpacity={0.22}
                          stroke={row.color}
                          strokeWidth={1.5}
                        />
                      );
                    case 'symbol':
                      return row.cls === 'poor' ? (
                        <circle
                          cx={16}
                          cy={y}
                          r={3.5}
                          fill={row.color}
                          fillOpacity={0.14}
                          stroke={row.color}
                          strokeWidth={1.4}
                        />
                      ) : row.cls === 'borderline' ? (
                        <path
                          d={`M16,${y - 5.5}L21.5,${y}L16,${y + 5.5}L10.5,${y}Z`}
                          fill={row.color}
                        />
                      ) : (
                        <g>
                          <circle cx={16} cy={y} r={5} fill={row.color} />
                          <circle cx={16} cy={y} r={5} fill={`url(#${uid}-shade)`} />
                        </g>
                      );
                    case 'ring':
                      return (
                        <rect
                          x={10}
                          y={y - 6}
                          width={12}
                          height={12}
                          fill="none"
                          stroke={t.ink}
                          strokeWidth={1.5}
                        />
                      );
                    case 'blend':
                      return (
                        <path d={`M16,${y - 6}L22,${y}L16,${y + 6}L10,${y}Z`} fill={t.blend} />
                      );
                    case 'scale':
                      return null;
                  }
                })();
                if (row.kind === 'scale')
                  return (
                    <g key={i}>
                      <text x={10} y={y} dominantBaseline="middle" fill={t.inkSecondary}>
                        RED
                      </text>
                      <rect
                        x={44}
                        y={y - 4}
                        width={90}
                        height={8}
                        rx={2}
                        fill={`url(#${uid}-red)`}
                      />
                      {[
                        [0, '0'],
                        [0.5, '1'],
                        [1, '≥2'],
                      ].map(([o, l]) => (
                        <text
                          key={l as string}
                          x={44 + 90 * (o as number)}
                          y={y + 12}
                          textAnchor="middle"
                          fontSize={fontSize - 2}
                          fill={t.inkSecondary}
                        >
                          {l}
                        </text>
                      ))}
                    </g>
                  );
                return (
                  <g key={i}>
                    {icon}
                    <text x={30} y={y} dominantBaseline="middle" fill={t.inkSecondary}>
                      {row.label}
                    </text>
                  </g>
                );
              })}
            </g>
          ) : null}
        </svg>
      ) : null}

      {hoverPt ? (
        <div
          data-testid="scene-tooltip"
          className="pointer-events-none absolute z-10 w-max max-w-64 rounded-lg border px-2.5 py-2 text-xs shadow-raised"
          style={{
            left: clamp(hoverPt.s.x + 14, 4, W - 236),
            top: clamp(hoverPt.s.y - 78, 4, H - 90),
            background: t.surface,
            borderColor: t.axis,
            color: t.ink,
          }}
        >
          <p className="font-semibold">{hoverPt.p.name}</p>
          <p className="font-mono tabular-nums" style={{ color: t.inkSecondary }}>
            δD {hoverPt.p.hsp[0].toFixed(1)} · δP {hoverPt.p.hsp[1].toFixed(1)} · δH{' '}
            {hoverPt.p.hsp[2].toFixed(1)}
          </p>
          <p className="font-mono tabular-nums">
            Ra {hoverPt.p.ra.toFixed(2)}
            {hoverPt.p.red !== undefined ? ` · RED ${hoverPt.p.red.toFixed(3)}` : ''}
          </p>
        </div>
      ) : null}

      {publication || !size ? null : (
        <>
          {W >= 600 ? (
            <p
              className="pointer-events-none absolute top-3 right-3 text-[11px]"
              style={{ color: t.inkSecondary }}
            >
              Drag to rotate · scroll to zoom · double-click to reset
            </p>
          ) : null}
          <div
            className={cn(
              'pointer-events-none absolute inset-x-3 bottom-3 z-10 flex gap-2',
              compactBar ? 'flex-col items-end' : 'items-end justify-between',
            )}
          >
            {compactBar ? (
              <>
                {presetsCtl}
                <div className="flex w-full items-end justify-between gap-2">
                  {framingCtl ?? <span />}
                  {iconsCtl}
                </div>
              </>
            ) : (
              <>
                {framingCtl ?? <span />}
                <div className="flex items-center gap-1.5">
                  {presetsCtl}
                  {iconsCtl}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export const HansenSpace3D = memo(HansenSpace3DImpl);
