/**
 * One 2-D plane of Hansen space (δP–δH, δD–δH or δD–δP), drawn as SVG like the 3-D scene,
 * so the two read as one instrument: the same symbols, colours and framing.
 *
 * - Equal scaling on both axes, with square grid cells, so the sphere's projection keeps
 *   its true shape: a circle of radius R0 on Ra-scaled axes (2δD), an ellipse with δD
 *   semi-axis R0/2 on plain axes.
 * - The panel fills its box: the axis with spare room is widened, never stretched.
 * - Hovering a solvent draws cross-hairs to both axes with the read-off values. Point
 *   colours come from the 3-D RED, so a point inside a projected disk can still be outside
 *   the sphere.
 */
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { BlendResult, REDClass } from '@/core';
import { RED_SCALE_MAX, type ChartTokens } from './colors';
import { PLANES, planeAxisLabel, plotCoords, type Plane } from './geometry';
import type { GroupStyle, PointDatum, SphereOverlay } from './HansenSpace3D';
import { CHART_FONT } from './plotUtils';
import { inBounds, niceStep, sceneBounds, sphereEllipsoid, ticks, type Framing } from './scene3d';

export interface ProjectionPlaneProps {
  plane: Plane;
  points: PointDatum[];
  spheres: SphereOverlay[];
  scaled: boolean;
  colorBy: 'red' | 'class' | 'group';
  groups?: GroupStyle[];
  framing?: Framing;
  blends?: BlendResult[];
  ringIds?: string[];
  hoveredId: string | null;
  selectedId: string | null;
  tokens: ChartTokens;
  publication: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  onGraphDiv?: (gd: HTMLElement) => void;
}

const SYM = ['δD', 'δP', 'δH'] as const;
const f1 = (v: number) => v.toFixed(1);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function scaleColor(stops: [number, string][], v: number): string {
  const x = clamp(v, 0, 1);
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i]!;
    const [p0, c0] = stops[i - 1]!;
    if (x <= p1) {
      const f = p1 === p0 ? 0 : (x - p0) / (p1 - p0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      const m = a.map((q, k) => Math.round(q + (b[k]! - q) * f));
      return `rgb(${m[0]},${m[1]},${m[2]})`;
    }
  }
  return stops[stops.length - 1]![1];
}

function ProjectionPlaneImpl(props: ProjectionPlaneProps) {
  const { plane, points, spheres, scaled, colorBy, tokens: t, publication } = props;
  const uid = `pp${useId().replace(/[^\w-]/g, '')}`;
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const { x: ix, y: iy } = PLANES[plane];

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const onGraphDiv = props.onGraphDiv;
  const ready = size !== null;
  useEffect(() => {
    if (ready && wrap.current) onGraphDiv?.(wrap.current);
  }, [ready, onGraphDiv]);

  const coords = useMemo(() => points.map((p) => plotCoords(p.hsp, scaled)), [points, scaled]);
  const ellipsoids = useMemo(
    () => spheres.map((s) => sphereEllipsoid(s.center, s.r0, scaled)),
    [spheres, scaled],
  );
  const bounds = useMemo(
    () => sceneBounds(coords, ellipsoids, props.framing ?? 'focus'),
    [coords, ellipsoids, props.framing],
  );

  const fs = publication ? 13 : 10.5;
  const W = size?.w ?? 320;
  const H = size?.h ?? 260;
  const m = { l: publication ? 44 : 34, r: 10, t: 10, b: publication ? 40 : 32 };
  const pw = Math.max(W - m.l - m.r, 20);
  const ph = Math.max(H - m.t - m.b, 20);

  // equal aspect: one scale for both axes, the roomier axis widened about its centre
  const rx = bounds.hi[ix]! - bounds.lo[ix]!;
  const ry = bounds.hi[iy]! - bounds.lo[iy]!;
  const k = Math.min(pw / rx, ph / ry);
  // widen about the centre, but never into negative values the data do not reach
  const widen = (lo: number, hi: number, span: number): [number, number] => {
    const floor = Math.min(lo, 0);
    const start = Math.max((lo + hi) / 2 - span / 2, floor);
    return [start, start + span];
  };
  const [x0, x1] = widen(bounds.lo[ix]!, bounds.hi[ix]!, pw / k);
  const [y0, y1] = widen(bounds.lo[iy]!, bounds.hi[iy]!, ph / k);
  const sx = (v: number) => m.l + (v - x0) * k;
  const sy = (v: number) => m.t + ph - (v - y0) * k;
  const step = niceStep(Math.max(x1 - x0, y1 - y0), Math.max(3, Math.round(Math.max(pw, ph) / 70)));
  const xt = ticks(x0, x1, step);
  const yt = ticks(y0, y1, step);
  // finer graph-paper grid between the labelled lines
  const minor = step / 5;
  const minorPx = minor * k;
  const xm = minorPx >= 6 ? ticks(x0, x1, minor) : [];
  const ym = minorPx >= 6 ? ticks(y0, y1, minor) : [];

  const colorOf = (p: PointDatum): string => {
    if (colorBy === 'group' && props.groups)
      return props.groups.find((g) => g.key === p.group)?.color ?? t.compare.none;
    if (colorBy === 'red')
      return scaleColor(t.redScale, Math.min(p.red ?? 0, RED_SCALE_MAX) / RED_SCALE_MAX);
    return t.red[p.cls ?? 'poor'];
  };

  const drawn = useMemo(() => {
    const rank: Record<REDClass, number> = { poor: 0, borderline: 1, good: 2 };
    return points
      .map((p, i) => ({ p, c: coords[i]! }))
      .filter((d) => inBounds(d.c, bounds))
      .sort((a, b) => rank[a.p.cls ?? 'poor'] - rank[b.p.cls ?? 'poor']);
  }, [points, coords, bounds]);

  const at = (c: readonly number[]) => ({ x: sx(c[ix]!), y: sy(c[iy]!) });

  const nearest = (x: number, y: number, radius: number) => {
    let best: (typeof drawn)[number] | null = null;
    let bd = radius;
    for (const d of drawn) {
      const s = at(d.c);
      const dist = Math.hypot(s.x - x, s.y - y);
      if (dist <= bd) {
        bd = dist;
        best = d;
      }
    }
    return best;
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const setHoverId = (id: string | null) => {
    if (id === hover) return;
    setHover(id);
    props.onHover?.(id);
  };

  const shownHover = hover ?? props.hoveredId;
  const hoverPt = shownHover ? drawn.find((d) => d.p.id === shownHover) : undefined;
  const selPt = props.selectedId ? drawn.find((d) => d.p.id === props.selectedId) : undefined;
  const ringSet = useMemo(() => new Set(props.ringIds ?? []), [props.ringIds]);
  const xLabel = planeAxisLabel(ix, scaled);
  const yLabel = planeAxisLabel(iy, scaled);
  const scale = publication ? 1.1 : 1;

  const symbol = (d: (typeof drawn)[number]) => {
    const { x, y } = at(d.c);
    const color = colorOf(d.p);
    const cls = colorBy === 'group' ? 'good' : (d.p.cls ?? 'poor');
    if (cls === 'poor')
      return (
        <circle
          key={d.p.id}
          cx={f1(x)}
          cy={f1(y)}
          r={(3 * scale).toFixed(2)}
          fill={color}
          fillOpacity={0.12}
          stroke={color}
          strokeWidth={1.2}
          opacity={0.85}
        />
      );
    if (cls === 'borderline') {
      const r = 5 * scale;
      return (
        <path
          key={d.p.id}
          d={`M${f1(x)},${f1(y - r)}L${f1(x + r)},${f1(y)}L${f1(x)},${f1(y + r)}L${f1(x - r)},${f1(y)}Z`}
          fill={color}
          stroke={t.surface}
          strokeWidth={0.8}
        />
      );
    }
    const r = 4 * scale;
    return (
      <g key={d.p.id}>
        <circle cx={f1(x)} cy={f1(y)} r={r} fill={color} stroke={t.surface} strokeWidth={0.8} />
        <circle cx={f1(x)} cy={f1(y)} r={r} fill={`url(#${uid}-shade)`} />
      </g>
    );
  };

  const chip = (x: number, y: number, text: string, anchor: 'x' | 'y') => {
    const w = text.length * (fs * 0.62) + 8;
    const h = fs + 6;
    const bx = anchor === 'x' ? clamp(x - w / 2, m.l, m.l + pw - w) : Math.max(1, m.l - w - 3);
    const by = anchor === 'x' ? m.t + ph + 3 : clamp(y - h / 2, m.t, m.t + ph - h);
    return (
      <g>
        <rect x={f1(bx)} y={f1(by)} width={f1(w)} height={h} rx={3} fill={t.ink} />
        <text
          x={f1(bx + w / 2)}
          y={f1(by + h / 2)}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={fs}
          fontFamily="'IBM Plex Mono', ui-monospace, monospace"
          fill={t.surface}
        >
          {text}
        </text>
      </g>
    );
  };

  const insideLabel = `${xLabel} × ${yLabel}`;
  const ariaLabel = `Hansen space projection onto the ${SYM[ix]}–${SYM[iy]} plane: ${drawn.length} solvents and the projected sphere. The ranking table lists the same data.`;

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden select-none">
      {size ? (
        <svg
          data-export
          width={W}
          height={H}
          role="img"
          aria-label={ariaLabel}
          fontFamily={CHART_FONT}
          className="block"
          onPointerMove={(e) => {
            const p = local(e);
            setHoverId(nearest(p.x, p.y, e.pointerType === 'mouse' ? 9 : 16)?.p.id ?? null);
          }}
          onPointerLeave={() => setHoverId(null)}
          onClick={(e) => {
            const p = local(e);
            const hit = nearest(p.x, p.y, 12);
            if (hit) props.onSelect?.(hit.p.id);
          }}
          style={{ cursor: hoverPt && hover ? 'pointer' : 'crosshair' }}
        >
          <defs>
            <radialGradient id={`${uid}-shade`} cx="0.5" cy="0.5" r="0.5" fx="0.34" fy="0.3">
              <stop offset="0" stopColor="#fff" stopOpacity={0.75} />
              <stop offset="0.35" stopColor="#fff" stopOpacity={0.12} />
              <stop offset="0.7" stopColor="#000" stopOpacity={0} />
              <stop offset="1" stopColor="#000" stopOpacity={0.25} />
            </radialGradient>
            <clipPath id={`${uid}-clip`}>
              <rect x={m.l} y={m.t} width={pw} height={ph} />
            </clipPath>
          </defs>
          <rect width={W} height={H} fill={t.surface} />
          <rect x={m.l} y={m.t} width={pw} height={ph} fill={t.wall} />

          {/* graph paper */}
          <g stroke={t.grid} fill="none" pointerEvents="none">
            <path
              strokeOpacity={0.5}
              d={
                xm.map((v) => `M${f1(sx(v))},${m.t}V${m.t + ph}`).join('') +
                ym.map((v) => `M${m.l},${f1(sy(v))}H${m.l + pw}`).join('')
              }
            />
            <path
              d={
                xt.map((v) => `M${f1(sx(v))},${m.t}V${m.t + ph}`).join('') +
                yt.map((v) => `M${m.l},${f1(sy(v))}H${m.l + pw}`).join('')
              }
            />
          </g>

          <g clipPath={`url(#${uid}-clip)`}>
            {/* the sphere's projection */}
            {spheres.map((s, i) => {
              const c = plotCoords(s.center, scaled);
              const erx = (ix === 0 && !scaled ? s.r0 / 2 : s.r0) * k;
              const ery = s.r0 * k;
              const p = at(c);
              return (
                <g key={i} pointerEvents="none">
                  <ellipse
                    cx={f1(p.x)}
                    cy={f1(p.y)}
                    rx={f1(erx)}
                    ry={f1(ery)}
                    fill={s.color}
                    fillOpacity={spheres.length > 1 ? 0.06 : 0.09}
                    stroke={s.color}
                    strokeWidth={1.6}
                  />
                  <path
                    d={`M${f1(p.x - 5)},${f1(p.y)}h10M${f1(p.x)},${f1(p.y - 5)}v10`}
                    stroke={s.color}
                    strokeWidth={1.8}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            {/* blends: tie-lines, then the blend */}
            {props.blends?.map((b, i) => {
              const bc = at(plotCoords(b.hsp, scaled));
              return (
                <g key={`b-${i}`} pointerEvents="none">
                  {b.components.map((comp) => {
                    const cc = at(plotCoords(comp.hsp, scaled));
                    return (
                      <line
                        key={comp.id}
                        x1={f1(bc.x)}
                        y1={f1(bc.y)}
                        x2={f1(cc.x)}
                        y2={f1(cc.y)}
                        stroke={t.blend}
                        strokeOpacity={0.45}
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* hover cross-hairs, behind the points */}
            {hoverPt ? (
              <g
                pointerEvents="none"
                stroke={t.highlight}
                strokeOpacity={0.55}
                strokeDasharray="3 3"
              >
                <line
                  x1={f1(at(hoverPt.c).x)}
                  y1={f1(at(hoverPt.c).y)}
                  x2={f1(at(hoverPt.c).x)}
                  y2={m.t + ph}
                />
                <line
                  x1={m.l}
                  y1={f1(at(hoverPt.c).y)}
                  x2={f1(at(hoverPt.c).x)}
                  y2={f1(at(hoverPt.c).y)}
                />
              </g>
            ) : null}

            <g pointerEvents="none">{drawn.map(symbol)}</g>

            {props.blends?.map((b, i) => {
              const bc = at(plotCoords(b.hsp, scaled));
              const r = 5;
              return (
                <path
                  key={`bd-${i}`}
                  d={`M${f1(bc.x)},${f1(bc.y - r)}L${f1(bc.x + r)},${f1(bc.y)}L${f1(bc.x)},${f1(bc.y + r)}L${f1(bc.x - r)},${f1(bc.y)}Z`}
                  fill={t.blend}
                  stroke={t.surface}
                  pointerEvents="none"
                />
              );
            })}

            {ringSet.size
              ? drawn
                  .filter((d) => ringSet.has(d.p.id))
                  .map((d) => {
                    const p = at(d.c);
                    return (
                      <rect
                        key={`r-${d.p.id}`}
                        x={f1(p.x - 6.5)}
                        y={f1(p.y - 6.5)}
                        width={13}
                        height={13}
                        fill="none"
                        stroke={t.ink}
                        strokeWidth={1.3}
                        pointerEvents="none"
                      />
                    );
                  })
              : null}

            {[selPt, hoverPt]
              .filter((d, i, a): d is (typeof drawn)[number] => !!d && a.indexOf(d) === i)
              .map((d) => {
                const p = at(d.c);
                const named = d === selPt || !!hover;
                const right = p.x < m.l + pw * 0.62;
                return (
                  <g key={`hl-${d.p.id}`} pointerEvents="none">
                    <circle
                      cx={f1(p.x)}
                      cy={f1(p.y)}
                      r={8.5}
                      fill="none"
                      stroke={t.highlight}
                      strokeWidth={1.8}
                    />
                    {named ? (
                      <text
                        x={f1(p.x + (right ? 12 : -12))}
                        y={f1(p.y - 9)}
                        textAnchor={right ? 'start' : 'end'}
                        fontSize={fs + 0.5}
                        fontWeight={600}
                        fill={t.ink}
                        stroke={t.wall}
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
          </g>

          <rect
            x={m.l}
            y={m.t}
            width={pw}
            height={ph}
            fill="none"
            stroke={t.axis}
            pointerEvents="none"
          />

          {/* plane name, top-left inside the plot (kept in exports) */}
          <text
            x={m.l + 8}
            y={m.t + 8}
            dominantBaseline="hanging"
            fontSize={fs + 1}
            fontWeight={600}
            fill={t.ink}
            stroke={t.wall}
            strokeWidth={4}
            strokeLinejoin="round"
            paintOrder="stroke"
            pointerEvents="none"
          >
            {insideLabel}
          </text>

          {/* ticks */}
          <g
            fontSize={fs - 0.5}
            fill={t.inkSecondary}
            fontFamily="'IBM Plex Mono', ui-monospace, monospace"
            pointerEvents="none"
          >
            {xt.map((v) => (
              <text key={`x${v}`} x={f1(sx(v))} y={m.t + ph + 12} textAnchor="middle">
                {v}
              </text>
            ))}
            {yt.map((v) => (
              <text
                key={`y${v}`}
                x={m.l - 5}
                y={f1(sy(v))}
                textAnchor="end"
                dominantBaseline="central"
              >
                {v}
              </text>
            ))}
          </g>
          <text
            x={m.l + pw / 2}
            y={H - 5}
            textAnchor="middle"
            fontSize={fs}
            fontWeight={600}
            fill={t.ink}
            pointerEvents="none"
          >
            {xLabel}{' '}
            <tspan fontWeight={400} fill={t.inkSecondary}>
              (MPa½)
            </tspan>
          </text>
          <text
            transform={`translate(${publication ? 12 : 10} ${f1(m.t + ph / 2)}) rotate(-90)`}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={fs}
            fontWeight={600}
            fill={t.ink}
            pointerEvents="none"
          >
            {yLabel}{' '}
            <tspan fontWeight={400} fill={t.inkSecondary}>
              (MPa½)
            </tspan>
          </text>

          {/* read-off values for the hovered solvent */}
          {hoverPt ? (
            <g pointerEvents="none">
              {chip(at(hoverPt.c).x, 0, hoverPt.c[ix]!.toFixed(1), 'x')}
              {chip(0, at(hoverPt.c).y, hoverPt.c[iy]!.toFixed(1), 'y')}
            </g>
          ) : null}
        </svg>
      ) : null}
    </div>
  );
}

export const ProjectionPlane = memo(ProjectionPlaneImpl);
