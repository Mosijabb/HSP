/**
 * WebGL-free 3-D Hansen space. Plotly's 3-D scenes need WebGL, which some browsers lack
 * (hardware acceleration off, blocklisted GPU, locked-down profiles). This renderer draws
 * the same scene as SVG with an orthographic camera: back walls with grid lines, the
 * solubility sphere (its exact projected outline, also for the plain-axes ellipsoid), the
 * great-circle rings and depth-sorted solvent points. Drag or use the arrow keys to rotate.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { REDClass } from '@/core';
import { RED_LABEL, RED_SCALE_MAX } from './colors';
import { axisTitle, plotCoords, sphereRings } from './geometry';
import type { HansenSpaceProps, PointDatum } from './HansenSpace3D';

type V3 = [number, number, number];
interface View {
  az: number;
  el: number;
}

const DEG = Math.PI / 180;
const DEFAULT_VIEW: View = { az: -135 * DEG, el: 24 * DEG };
const EL_LIMIT = 88 * DEG;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Screen-right (u), screen-up (v) and depth (w, away from the viewer) in data space. */
function basis({ az, el }: View): { u: V3; v: V3; w: V3 } {
  const [sa, ca, se, ce] = [Math.sin(az), Math.cos(az), Math.sin(el), Math.cos(el)];
  return {
    u: [ca, -sa, 0],
    v: [sa * se, ca * se, ce],
    w: [sa * ce, ca * ce, -se],
  };
}

function niceStep(range: number): number {
  const raw = range / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
}

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Linear interpolation in a Plotly-style colourscale ([0..1, '#rrggbb'] stops). */
function scaleColor(stops: [number, string][], t: number): string {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i]!;
    const [p0, c0] = stops[i - 1]!;
    if (x <= p1) {
      const f = p1 === p0 ? 0 : (x - p0) / (p1 - p0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      const m = a.map((v, k) => Math.round(v + (b[k]! - v) * f));
      return `rgb(${m[0]} ${m[1]} ${m[2]})`;
    }
  }
  return stops[stops.length - 1]![1];
}

export function HansenSpaceSVG(props: HansenSpaceProps) {
  const { points, spheres, scaled, colorBy, tokens: t, publication } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 480 });
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [hover, setHover] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const drag = useRef<{ x: number; y: number; id: number; active: boolean } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) setSize({ w: width, h: height });
    });
    ro.observe(el);
    // wheel zoom (a non-passive listener, so the page does not scroll at the same time)
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(4, Math.max(0.5, z * Math.exp(-e.deltaY * 0.0015))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  // Data bounds (points and sphere extents), rounded out to whole ticks.
  const box = useMemo(() => {
    const lo: V3 = [Infinity, Infinity, Infinity];
    const hi: V3 = [-Infinity, -Infinity, -Infinity];
    const add = (c: V3) =>
      c.forEach((v, k) => ((lo[k] = Math.min(lo[k]!, v)), (hi[k] = Math.max(hi[k]!, v))));
    points.forEach((p) => add(plotCoords(p.hsp, scaled)));
    spheres.forEach((s) => {
      const c = plotCoords(s.center, scaled);
      const ax = scaled ? s.r0 : s.r0 / 2;
      add([c[0] - ax, c[1] - s.r0, c[2] - s.r0]);
      add([c[0] + ax, c[1] + s.r0, c[2] + s.r0]);
    });
    if (!Number.isFinite(lo[0])) {
      lo.splice(0, 3, 0, 0, 0);
      hi.splice(0, 3, 10, 10, 10);
    }
    // Pad the data range a little (like Plotly's autorange); ticks at "nice" multiples.
    const steps = lo.map((l, k) => niceStep(Math.max(hi[k]! - l, 1))) as V3;
    const blo = lo.map((l, k) => l - 0.03 * (hi[k]! - l)) as V3;
    const bhi = hi.map((h, k) => h + 0.03 * (h - lo[k]!)) as V3;
    const ticks = [0, 1, 2].map((k) => {
      const out: number[] = [];
      for (let v = Math.ceil(blo[k]! / steps[k]!) * steps[k]!; v <= bhi[k]! + 1e-9; v += steps[k]!)
        out.push(Math.round(v * 1e6) / 1e6);
      return out;
    });
    return { lo: blo, hi: bhi, steps, ticks };
  }, [points, spheres, scaled]);

  const proj = useMemo(() => {
    const { u, v, w } = basis(view);
    const mid: V3 = [0, 1, 2].map((k) => (box.lo[k]! + box.hi[k]!) / 2) as V3;
    const half =
      Math.hypot(box.hi[0] - box.lo[0], box.hi[1] - box.lo[1], box.hi[2] - box.lo[2]) / 2;
    const k = ((Math.min(size.w, size.h) * 0.44) / half) * zoom;
    const ox = size.w / 2;
    const oy = size.h / 2 + 6;
    const at = (c: V3) => {
      const p: V3 = [c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]];
      return { x: ox + k * dot(p, u), y: oy - k * dot(p, v), d: dot(p, w) };
    };
    return { u, v, w, k, at, ox, oy, mid };
  }, [view, box, size, zoom]);

  const corner = (ix: number, iy: number, iz: number): V3 => [
    ix ? box.hi[0] : box.lo[0],
    iy ? box.hi[1] : box.lo[1],
    iz ? box.hi[2] : box.lo[2],
  ];

  // Back walls: for each axis, the face whose outward normal points away from the viewer.
  const back = [0, 1, 2].map((a) => (proj.w[a]! > 0 ? 1 : 0));
  const walls = [0, 1, 2].map((a) => {
    const fixed = back[a]!;
    const [b, c] = [0, 1, 2].filter((x) => x !== a) as [number, number];
    const quad = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([i, j]) => {
      const idx = [0, 0, 0];
      idx[a] = fixed;
      idx[b] = i!;
      idx[c] = j!;
      return proj.at(corner(idx[0]!, idx[1]!, idx[2]!));
    });
    // grid lines on this wall, one family per in-plane axis
    const lines: string[] = [];
    for (const [g, o] of [
      [b, c],
      [c, b],
    ] as const) {
      for (const val of box.ticks[g]!) {
        const p0: V3 = [0, 0, 0];
        const p1: V3 = [0, 0, 0];
        p0[a] = p1[a] = fixed ? box.hi[a]! : box.lo[a]!;
        p0[g] = p1[g] = val;
        p0[o] = box.lo[o]!;
        p1[o] = box.hi[o]!;
        const s0 = proj.at(p0);
        const s1 = proj.at(p1);
        lines.push(`M${s0.x},${s0.y}L${s1.x},${s1.y}`);
      }
    }
    return { a, d: `M${quad.map((q) => `${q.x},${q.y}`).join('L')}Z`, grid: lines.join('') };
  });

  // Tick labels on the front edges, pushed outward from the box centre on screen.
  const centre = proj.at(proj.mid);
  const axisLabels = [0, 1, 2].map((a) => {
    const others = [0, 1, 2].filter((x) => x !== a) as [number, number];
    // edges parallel to axis a: δD/δP labels go on the lower floor edge, δH on the leftmost one
    const cands = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ].map(([i, j]) => {
      const fix = [0, 0, 0];
      fix[others[0]] = i!;
      fix[others[1]] = j!;
      const m: V3 = [0, 0, 0];
      m[a] = (box.lo[a]! + box.hi[a]!) / 2;
      m[others[0]] = fix[others[0]] ? box.hi[others[0]]! : box.lo[others[0]]!;
      m[others[1]] = fix[others[1]] ? box.hi[others[1]]! : box.lo[others[1]]!;
      return { m, s: proj.at(m) };
    });
    const best =
      a === 2
        ? cands.reduce((p, q) => (q.s.x < p.s.x ? q : p))
        : cands.filter((c) => c.m[2] === box.lo[2]).reduce((p, q) => (q.s.y > p.s.y ? q : p));
    const ticks: { x: number; y: number; label: string }[] = [];
    let dx = best.s.x - centre.x;
    let dy = best.s.y - centre.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    for (const val of box.ticks[a]!) {
      const p: V3 = [...best.m] as V3;
      p[a] = val;
      const s = proj.at(p);
      const tick = { x: s.x + dx * 14, y: s.y + dy * 14, label: String(val) };
      // skip labels that would overlap on a foreshortened edge
      const prev = ticks[ticks.length - 1];
      if (!prev || Math.hypot(tick.x - prev.x, tick.y - prev.y) >= 26) ticks.push(tick);
    }
    return {
      a,
      ticks,
      title: {
        x: best.s.x + dx * 42,
        y: best.s.y + dy * 42,
        text: axisTitle(a as 0 | 1 | 2, scaled),
      },
    };
  });

  // Sphere outlines: orthographic projection of an axis-aligned ellipsoid is an ellipse with
  // shape matrix P·M·Pᵀ (P = screen basis, M = diag of squared semi-axes).
  const sphereShapes = spheres.map((s) => {
    const ax = scaled ? s.r0 : s.r0 / 2;
    const m: V3 = [ax * ax, s.r0 * s.r0, s.r0 * s.r0];
    const { u, v } = proj;
    const s11 = u[0] ** 2 * m[0] + u[1] ** 2 * m[1] + u[2] ** 2 * m[2];
    const s22 = v[0] ** 2 * m[0] + v[1] ** 2 * m[1] + v[2] ** 2 * m[2];
    const s12 = u[0] * v[0] * m[0] + u[1] * v[1] * m[1] + u[2] * v[2] * m[2];
    const l11 = Math.sqrt(s11);
    const l21 = s12 / l11;
    const l22 = Math.sqrt(Math.max(s22 - l21 * l21, 0));
    const c = proj.at(plotCoords(s.center, scaled));
    const outline: string[] = [];
    for (let i = 0; i <= 96; i++) {
      const th = (i / 96) * 2 * Math.PI;
      const X = l11 * Math.cos(th);
      const Y = l21 * Math.cos(th) + l22 * Math.sin(th);
      outline.push(`${i ? 'L' : 'M'}${c.x + proj.k * X},${c.y - proj.k * Y}`);
    }
    const r = sphereRings(s.center, s.r0, scaled, 72);
    let ring = '';
    let pen = false;
    r.x.forEach((x, i) => {
      if (Number.isNaN(x)) {
        pen = false;
        return;
      }
      const q = proj.at([x, r.y[i]!, r.z[i]!]);
      ring += `${pen ? 'L' : 'M'}${q.x},${q.y}`;
      pen = true;
    });
    return { s, c, outline: `${outline.join('')}Z`, ring };
  });

  const colorOf = (p: PointDatum): string => {
    if (colorBy === 'group' && props.groups)
      return props.groups.find((g) => g.key === p.group)?.color ?? t.compare.none;
    if (colorBy === 'red')
      return scaleColor(t.redScale, Math.min(p.red ?? 0, RED_SCALE_MAX) / RED_SCALE_MAX);
    return t.red[p.cls ?? 'poor'];
  };

  const drawn = useMemo(() => {
    const items = points.map((p) => ({ p, s: proj.at(plotCoords(p.hsp, scaled)) }));
    const ds = items.map((i) => i.s.d);
    const dMin = Math.min(...ds);
    const dMax = Math.max(...ds);
    return items
      .map((i) => ({ ...i, fade: dMax > dMin ? (i.s.d - dMin) / (dMax - dMin) : 0 }))
      .sort((a, b) => b.s.d - a.s.d);
  }, [points, proj, scaled]);

  const hoveredId = hover ?? props.hoveredId;
  const marked = [props.selectedId, hoveredId].filter((x): x is string => !!x);
  const goodCount = points.filter((p) => p.cls === 'good').length;
  const labelled = props.showLabels && goodCount > 0 && goodCount <= 15;
  const hoverPt = hover ? drawn.find((d) => d.p.id === hover) : undefined;

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, active: false };
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active && Math.hypot(dx, dy) < 3) return;
    if (!d.active) {
      d.active = true;
      e.currentTarget.setPointerCapture(d.id);
    }
    d.x = e.clientX;
    d.y = e.clientY;
    setView((vw) => ({
      az: vw.az - dx * 0.01,
      el: Math.max(-EL_LIMIT, Math.min(EL_LIMIT, vw.el + dy * 0.01)),
    }));
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const step = 5 * DEG;
    const moves: Record<string, (v: View) => View> = {
      ArrowLeft: (v) => ({ ...v, az: v.az + step }),
      ArrowRight: (v) => ({ ...v, az: v.az - step }),
      ArrowUp: (v) => ({ ...v, el: Math.min(EL_LIMIT, v.el + step) }),
      ArrowDown: (v) => ({ ...v, el: Math.max(-EL_LIMIT, v.el - step) }),
      Home: () => DEFAULT_VIEW,
    };
    const f = moves[e.key];
    if (f) {
      e.preventDefault();
      setView(f);
      if (e.key === 'Home') setZoom(1);
    }
  };

  const symbol = (cls: REDClass, x: number, y: number, color: string, opacity: number) => {
    if (cls === 'good' || colorBy === 'group')
      return (
        <circle
          cx={x}
          cy={y}
          r={4.5}
          fill={color}
          stroke={t.surface}
          strokeWidth={1}
          opacity={opacity}
        />
      );
    if (cls === 'borderline')
      return (
        <rect
          x={x - 4}
          y={y - 4}
          width={8}
          height={8}
          transform={`rotate(45 ${x} ${y})`}
          fill={color}
          stroke={t.surface}
          strokeWidth={1}
          opacity={opacity}
        />
      );
    return (
      <circle cx={x} cy={y} r={3} fill="none" stroke={color} strokeWidth={1.3} opacity={opacity} />
    );
  };

  const legend: { key: string; label: string; color: string; cls: REDClass }[] =
    colorBy === 'group' && props.groups
      ? props.groups.map((g) => ({
          key: g.key,
          label: `${g.label} (${points.filter((p) => p.group === g.key).length})`,
          color: g.color,
          cls: 'good',
        }))
      : (['good', 'borderline', 'poor'] as const)
          .map((cls) => ({ cls, n: points.filter((p) => (p.cls ?? 'poor') === cls).length }))
          .filter((x) => x.n > 0)
          .map(({ cls, n }) => ({
            key: cls,
            label: `${(props.classLabels ?? RED_LABEL)[cls]} (${n})`,
            color: t.red[cls],
            cls,
          }));

  const fontSize = publication ? 13 : 11;

  return (
    <div
      ref={wrap}
      className="relative h-full w-full select-none"
      style={{ background: t.surface }}
    >
      <svg
        width={size.w}
        height={size.h}
        role="img"
        aria-label="Three-dimensional Hansen space drawn without WebGL. Drag or use the arrow keys to rotate, scroll to zoom; Home resets the view."
        tabIndex={0}
        className="cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKey}
        style={{ fontFamily: 'inherit' }}
      >
        {walls.map((wl) => (
          <g key={wl.a}>
            <path d={wl.d} fill={t.wall} stroke={t.axis} strokeWidth={1} />
            <path d={wl.grid} stroke={t.grid} strokeWidth={1} fill="none" />
          </g>
        ))}
        {axisLabels.map((al) => (
          <g key={al.a} fill={t.inkSecondary} fontSize={fontSize - 1}>
            {al.ticks.map((tk) => (
              <text key={tk.label} x={tk.x} y={tk.y} textAnchor="middle" dominantBaseline="middle">
                {tk.label}
              </text>
            ))}
            <text
              x={al.title.x}
              y={al.title.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={t.ink}
              fontSize={fontSize + 1}
              fontWeight={600}
            >
              {al.title.text}
            </text>
          </g>
        ))}
        {sphereShapes.map(({ s, outline }) => (
          <path
            key={`fill-${s.name}`}
            d={outline}
            fill={s.color}
            fillOpacity={Math.max(props.sphereOpacity, 0.06)}
            stroke={s.color}
            strokeWidth={1.5}
          />
        ))}
        {props.blends?.map((b, i) => {
          const bc = proj.at(plotCoords(b.hsp, scaled));
          return (
            <g key={`blend-${i}`}>
              {b.components.map((c) => {
                const cc = proj.at(plotCoords(c.hsp, scaled));
                return (
                  <line
                    key={c.id}
                    x1={bc.x}
                    y1={bc.y}
                    x2={cc.x}
                    y2={cc.y}
                    stroke={t.blend}
                    strokeOpacity={0.5}
                  />
                );
              })}
            </g>
          );
        })}
        {drawn.map(({ p, s, fade }) => (
          <g
            key={p.id}
            onPointerEnter={() => {
              setHover(p.id);
              props.onHover?.(p.id);
            }}
            onPointerLeave={() => {
              setHover(null);
              props.onHover?.(null);
            }}
            onClick={() => props.onSelect?.(p.id)}
            className="cursor-pointer"
          >
            <circle cx={s.x} cy={s.y} r={8} fill="transparent" />
            {symbol(p.cls ?? 'poor', s.x, s.y, colorOf(p), 1 - fade * 0.45)}
          </g>
        ))}
        {sphereShapes.map(({ s, c, ring }) => (
          <g key={`ring-${s.name}`} pointerEvents="none">
            <path d={ring} fill="none" stroke={s.color} strokeWidth={1.2} strokeOpacity={0.55} />
            <path
              d={`M${c.x - 6},${c.y}h12M${c.x},${c.y - 6}v12`}
              stroke={s.color}
              strokeWidth={2}
            />
          </g>
        ))}
        {props.blends?.map((b, i) => {
          const bc = proj.at(plotCoords(b.hsp, scaled));
          return (
            <rect
              key={`bm-${i}`}
              x={bc.x - 4.5}
              y={bc.y - 4.5}
              width={9}
              height={9}
              transform={`rotate(45 ${bc.x} ${bc.y})`}
              fill={t.blend}
              pointerEvents="none"
            />
          );
        })}
        {props.ringIds?.length
          ? drawn
              .filter((d) => props.ringIds!.includes(d.p.id))
              .map(({ p, s }) => (
                <rect
                  key={`ring-${p.id}`}
                  x={s.x - 7}
                  y={s.y - 7}
                  width={14}
                  height={14}
                  fill="none"
                  stroke={t.ink}
                  strokeWidth={1.5}
                  pointerEvents="none"
                />
              ))
          : null}
        {labelled
          ? drawn
              .filter((d) => d.p.cls === 'good')
              .map(({ p, s }) => (
                <text
                  key={`lbl-${p.id}`}
                  x={s.x}
                  y={s.y - 9}
                  textAnchor="middle"
                  fontSize={fontSize - 1}
                  fill={t.inkSecondary}
                  pointerEvents="none"
                >
                  {p.name}
                </text>
              ))
          : null}
        {marked.map((id) => {
          const d = drawn.find((x) => x.p.id === id);
          if (!d) return null;
          return (
            <g key={`hl-${id}`} pointerEvents="none">
              <circle
                cx={d.s.x}
                cy={d.s.y}
                r={9}
                fill="none"
                stroke={t.highlight}
                strokeWidth={2}
              />
              <text
                x={d.s.x}
                y={d.s.y - 14}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight={600}
                fill={t.ink}
              >
                {d.p.name}
              </text>
            </g>
          );
        })}
      </svg>

      <ul
        className="pointer-events-none absolute top-2 left-2 flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-[11px]"
        style={{ background: `${t.surface}e6`, borderColor: t.grid, color: t.inkSecondary }}
      >
        {spheres.map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-0.5 w-3 rounded"
              style={{ background: s.color }}
            />
            {s.name} (R0 {s.r0.toFixed(2)})
          </li>
        ))}
        {legend.map((l) => (
          <li key={l.key} className="flex items-center gap-1.5">
            <svg aria-hidden width="10" height="10" viewBox="0 0 10 10">
              {l.cls === 'poor' ? (
                <circle cx="5" cy="5" r="3.2" fill="none" stroke={l.color} strokeWidth="1.4" />
              ) : l.cls === 'borderline' ? (
                <rect x="2" y="2" width="6" height="6" transform="rotate(45 5 5)" fill={l.color} />
              ) : (
                <circle cx="5" cy="5" r="4" fill={l.color} />
              )}
            </svg>
            {l.label}
          </li>
        ))}
      </ul>

      {hoverPt ? (
        <div
          className="pointer-events-none absolute z-10 rounded-md border px-2 py-1.5 text-xs shadow-raised"
          style={{
            left: Math.min(hoverPt.s.x + 12, size.w - 200),
            top: Math.max(hoverPt.s.y - 64, 4),
            background: t.surface,
            borderColor: t.axis,
            color: t.ink,
          }}
        >
          <p className="font-semibold">{hoverPt.p.name}</p>
          <p className="font-mono tabular-nums" style={{ color: t.inkSecondary }}>
            δD {hoverPt.p.hsp[0].toFixed(2)} · δP {hoverPt.p.hsp[1].toFixed(2)} · δH{' '}
            {hoverPt.p.hsp[2].toFixed(2)}
          </p>
          <p className="font-mono tabular-nums">
            Ra {hoverPt.p.ra.toFixed(2)}
            {hoverPt.p.red !== undefined ? ` · RED ${hoverPt.p.red.toFixed(3)}` : ''}
          </p>
        </div>
      ) : null}

      {publication ? null : (
        <p
          className="pointer-events-none absolute top-2 right-2 rounded-md px-2 py-1 text-[11px]"
          style={{ background: `${t.surface}e6`, color: t.inkSecondary }}
        >
          SVG 3-D view (WebGL unavailable) · drag or arrow keys to rotate, scroll to zoom
        </p>
      )}
    </div>
  );
}
