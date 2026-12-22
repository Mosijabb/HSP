/**
 * Blend explorer for one blend (spec §5.5): fraction sliders that update the blend point
 * in 3-D live, a ternary RED map (3 components) or RED-vs-fraction curve (2 components),
 * and the experimental evaporation path.
 */
import { useMemo, useState } from 'react';
import { Atom, RotateCcw } from 'lucide-react';
import {
  classifyRED,
  evaporationPath,
  mixUnchecked,
  raSquared,
  type BlendResult,
  type HSP,
} from '@/core';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { ChartCard } from '@/components/ChartCard';
import { NumberField } from '@/components/NumberField';
import { BinaryRedChart, EvaporationChart, TernaryChart } from '@/charts/BlendCharts';
import { RED_LABEL, type ChartTokens } from '@/charts/colors';
import { HansenSpace3D, type PointDatum } from '@/charts/HansenSpace3D';
import { setFraction } from '@/charts/ternary';
import type { SolventRecord } from '@/lib/types';
import { useApp } from '@/store/app';

interface Props {
  blend: BlendResult;
  target: HSP;
  r0: number;
  targetName: string;
  lo: number[];
  hi: number[];
  library: SolventRecord[];
  tokens: ChartTokens;
}

export function BlendExplorer({
  blend,
  target,
  r0,
  targetName,
  lo,
  hi,
  library,
  tokens: t,
}: Props) {
  const s = useApp();
  const optimum = useMemo(() => blend.components.map((c) => c.fraction), [blend]);
  const [phi, setPhi] = useState<number[]>(optimum);
  const [rates, setRates] = useState<number[]>(() =>
    blend.components.map((c) => library.find((x) => x.id === c.id)?.evaporationRate ?? 1),
  );
  const [showEvap, setShowEvap] = useState(false);
  const pts = useMemo(() => blend.components.map((c) => c.hsp), [blend]);
  const names = blend.components.map((c) => c.name);
  const mix = mixUnchecked(pts, phi);
  const ra = Math.sqrt(raSquared(mix, target));
  const red = ra / r0;
  const cls = classifyRED(red, s.borderlineBand);
  const outOfBounds = phi.some((v, i) => v < (lo[i] ?? 0) - 1e-9 || v > (hi[i] ?? 1) + 1e-9);

  const points3d: PointDatum[] = useMemo(
    () =>
      blend.components.map((c) => {
        const r = Math.sqrt(raSquared(c.hsp, target));
        return { id: c.id, name: c.name, hsp: c.hsp, ra: r, red: r / r0, cls: classifyRED(r / r0) };
      }),
    [blend, target, r0],
  );
  const current: BlendResult = useMemo(
    () => ({
      ...blend,
      hsp: mix,
      ra,
      red,
      components: blend.components.map((c, i) => ({ ...c, fraction: phi[i]! })),
    }),
    [blend, mix, ra, red, phi],
  );
  const spheres = useMemo(
    () => [{ name: targetName, center: target, r0, color: t.sphere }],
    [targetName, target, r0, t],
  );
  const evap = useMemo(
    () =>
      showEvap
        ? evaporationPath(
            pts.map((h, i) => ({ hsp: h, phi: phi[i]!, evaporationRate: rates[i]! })),
            target,
          ).map((p) => ({ t: p.t, red: p.ra! / r0 }))
        : [],
    [showEvap, pts, phi, rates, target, r0],
  );

  return (
    <section aria-label="Blend explorer" className="flex flex-col gap-4 panel p-4">
      <header className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-sm font-semibold">Blend explorer</h2>
        <span className="text-sm text-muted-foreground">{names.join(' + ')}</span>
      </header>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          {blend.components.map((c, i) => (
            <div key={c.id} className="flex flex-col gap-1">
              <div className="flex justify-between text-sm">
                <span className="truncate">{c.name}</span>
                <span className="font-mono tabular-nums">{(phi[i]! * 100).toFixed(1)} %</span>
              </div>
              <Slider
                min={0}
                max={1}
                step={0.001}
                value={[phi[i]!]}
                aria-label={`Volume fraction of ${c.name}`}
                onValueChange={(v) => setPhi(setFraction(phi, i, v[0] ?? 0))}
              />
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setPhi(optimum)}>
            <RotateCcw className="size-4" aria-hidden /> Reset to optimum
          </Button>
          <dl
            className="grid grid-cols-3 gap-2 rounded-md border p-2 text-center"
            aria-live="polite"
          >
            {(['δD', 'δP', 'δH'] as const).map((l, k) => (
              <div key={l}>
                <dt className="text-xs text-muted-foreground">{l} mix</dt>
                <dd className="font-mono text-sm tabular-nums">{mix[k]!.toFixed(2)}</dd>
              </div>
            ))}
            <div className="col-span-3">
              <dt className="sr-only">Distance</dt>
              <dd className="flex flex-wrap items-center justify-center gap-x-4 border-t pt-2 font-mono text-sm tabular-nums">
                <span>Ra {ra.toFixed(3)}</span>
                <span className="font-semibold">RED {red.toFixed(3)}</span>
                <span className="inline-flex items-center gap-1.5 font-sans">
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ background: `var(--red-${cls})` }}
                  />
                  {RED_LABEL[cls]}
                </span>
              </dd>
            </div>
          </dl>
          {outOfBounds ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              This composition is outside the fraction limits used in the search.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Linear volume-fraction mixing is assumed. Miscibility is not checked (ΔP{' '}
            {blend.deltaP.toFixed(1)} is only a heuristic).
          </p>
        </div>
        <div>
          <ChartCard
            bodyClassName="h-[26rem] p-0"
            icon={<Atom />}
            expandable
            title="Blend in Hansen space"
            subtitle="Moves live with the sliders"
            filename="blend_3d"
          >
            {(onGd) => (
              <HansenSpace3D
                points={points3d}
                spheres={spheres}
                scaled={s.scaledView}
                colorBy="class"
                sphereOpacity={s.sphereOpacity}
                showLabels
                blends={[current]}
                hoveredId={null}
                selectedId={null}
                tokens={t}
                publication={s.publication}
                onGraphDiv={onGd}
              />
            )}
          </ChartCard>
        </div>
      </div>
      <div>
        {pts.length === 3 ? (
          <ChartCard
            bodyClassName="h-[30rem]"
            title="RED over the composition triangle"
            subtitle="Line: RED = 1 boundary · star: optimum"
            filename="blend_ternary"
          >
            {(onGd) => (
              <TernaryChart
                names={names as [string, string, string]}
                points={pts as [HSP, HSP, HSP]}
                target={target}
                r0={r0}
                optimum={optimum}
                current={phi}
                lo={lo}
                hi={hi}
                tokens={t}
                publication={s.publication}
                onGraphDiv={onGd}
              />
            )}
          </ChartCard>
        ) : pts.length === 2 ? (
          <ChartCard
            bodyClassName="h-80"
            title="RED vs volume fraction"
            subtitle="Shaded: RED < 1 · grey: outside the fraction limits"
            filename="blend_binary"
          >
            {(onGd) => (
              <BinaryRedChart
                names={names as [string, string]}
                points={pts as [HSP, HSP]}
                target={target}
                r0={r0}
                optimum={optimum}
                current={phi}
                lo={lo}
                hi={hi}
                tokens={t}
                publication={s.publication}
                onGraphDiv={onGd}
              />
            )}
          </ChartCard>
        ) : (
          <div className="grid place-items-center rounded-lg border p-4 text-center text-sm text-muted-foreground">
            {pts.length === 1
              ? 'Single solvent: no composition to explore.'
              : 'Four-component blend: use the sliders. Composition maps are drawn for 2- and 3-component blends.'}
          </div>
        )}
      </div>
      {pts.length > 1 ? (
        <details
          className="rounded-md border p-2"
          onToggle={(e) => setShowEvap((e.target as HTMLDetailsElement).open)}
        >
          <summary className="cursor-pointer text-sm font-medium">
            Evaporation path (experimental, legacy v2.1 model)
          </summary>
          <div className="mt-2 grid gap-3 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                First-order model: φᵢ(t) ∝ φᵢ⁰·e<sup>−12·Eᵢ·t</sup>, where Eᵢ is the relative
                evaporation rate (n-butyl acetate = 1). Rates default to the library value, or 1.0
                as in v2.1. It shows tendencies only: no activity coefficients or azeotropes.
              </p>
              {blend.components.map((c, i) => (
                <NumberField
                  key={c.id}
                  label={`E (${c.name})`}
                  value={rates[i]!}
                  min={0}
                  max={100}
                  onCommit={(v) => setRates(rates.map((x, j) => (j === i ? v : x)))}
                />
              ))}
            </div>
            <div className="h-64">
              {showEvap ? (
                <EvaporationChart path={evap} tokens={t} publication={s.publication} />
              ) : null}
            </div>
          </div>
        </details>
      ) : null}
    </section>
  );
}
