/**
 * Explore: the Hansen-space workbench. A sphere readout on top (material or manual
 * sphere), then the HSPiP-style quad (3-D scene and its three planes) beside a compact
 * solvent list, all with linked hover and selection. The RED chart and the full ranking
 * table sit below. Compare mode overlays several material spheres (spec §5.7).
 */
import { useMemo } from 'react';
import { Atom, BarChart3, SlidersHorizontal, X } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { classifyRED, raSquared } from '@/core';
import { ChartCard, EmptyState } from '@/components/ChartCard';
import { DisplaySettings, SolventDetails } from '@/components/Inspector';
import { NumberField } from '@/components/NumberField';
import { RankingTable, type RankingRow } from '@/components/RankingTable';
import { SolventList } from '@/components/SolventList';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import type { GroupStyle, PointDatum, SphereOverlay } from '@/charts/HansenSpace3D';
import { HansenQuad } from '@/charts/HansenQuad';
import { RedBarChart } from '@/charts/RedBarChart';
import { useChartTokens } from '@/charts/plotUtils';
import { useMaterials, useSolvents, useTarget, type ResolvedTarget } from '@/hooks/useData';
import { navigate } from '@/lib/router';
import { useEffectiveMode } from '@/lib/theme';
import type { MaterialRecord } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useApp } from '@/store/app';
import { ReportButton } from '@/report/ReportButton';

/** Workbench height: the viewport below the top bar, the sphere bar and the page padding. */
const BENCH_H = 'max(34rem, calc(100dvh - 10.75rem))';
/** The same with the one-line getting-started strip above it. */
const BENCH_H_INTRO = 'max(34rem, calc(100dvh - 14.1rem))';

const COMPONENTS = ['δD', 'δP', 'δH'] as const;

const INTRO_LINK =
  'rounded font-medium text-foreground underline decoration-primary underline-offset-2 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring';

/** The sphere as an instrument readout: editable for a manual sphere, fixed for a material. */
function SphereReadout({
  materials,
  target,
}: {
  materials: MaterialRecord[];
  target: ResolvedTarget;
}) {
  const sel = useApp((s) => s.target);
  const manual = useApp((s) => s.manual);
  const set = useApp((s) => s.set);
  const value =
    sel.kind === 'material' && materials.some((m) => m.id === sel.id) ? sel.id : '__manual';
  const editable = value === '__manual';

  const fieldCls = 'min-w-0 flex-1 gap-0.5 sm:w-[4.6rem] sm:flex-none';
  const labelCls = 'text-[11.5px] font-medium';
  const inputCls =
    'h-8 rounded-md border-transparent bg-muted/70 px-2 font-mono text-[17px] font-medium tracking-tight md:text-[17px] dark:bg-muted';

  return (
    <div className="flex w-full flex-wrap items-end gap-x-3 gap-y-2 sm:w-auto">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:w-52 sm:flex-none">
        <label htmlFor="target-select" className="eyebrow">
          Target sphere
        </label>
        <select
          id="target-select"
          value={value}
          onChange={(e) =>
            set({
              target:
                e.target.value === '__manual'
                  ? { kind: 'manual' }
                  : { kind: 'material', id: e.target.value },
            })
          }
          className="h-8 rounded-md border border-input bg-card px-2 text-sm font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="__manual">Manual sphere…</option>
          {materials.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>
      {editable ? (
        <div className="flex w-32 flex-col gap-0.5 sm:w-36">
          <label htmlFor="manual-name" className={cn('text-muted-foreground', labelCls)}>
            Name
          </label>
          <input
            id="manual-name"
            value={manual.name}
            onChange={(e) => set({ manual: { ...manual, name: e.target.value } })}
            className="h-8 rounded-md border border-transparent bg-muted/70 px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-muted"
          />
        </div>
      ) : null}
      <div
        className="flex w-full items-end gap-1.5 sm:w-auto"
        role="group"
        aria-label="Sphere centre and radius (MPa½)"
      >
        {editable ? (
          <>
            {COMPONENTS.map((l, k) => (
              <NumberField
                key={l}
                className={fieldCls}
                labelClassName={labelCls}
                inputClassName={inputCls}
                label={l}
                min={0}
                max={100}
                value={manual.hsp[k]!}
                onCommit={(v) => {
                  const hsp = [...manual.hsp] as [number, number, number];
                  hsp[k] = v;
                  set({ manual: { ...manual, hsp } });
                }}
              />
            ))}
            <span aria-hidden className="mx-0.5 mb-1.5 h-5 w-px bg-border" />
            <NumberField
              className={fieldCls}
              labelClassName={cn(labelCls, 'text-primary')}
              inputClassName={inputCls}
              label="R0"
              gt={0}
              max={100}
              value={manual.r0}
              onCommit={(v) => set({ manual: { ...manual, r0: v } })}
            />
          </>
        ) : (
          <dl className="flex min-w-0 flex-1 items-end gap-1.5">
            {[...COMPONENTS, 'R0'].map((l, k) => (
              <div
                key={l}
                className="flex min-w-0 flex-1 flex-col gap-0.5 sm:w-[4.6rem] sm:flex-none"
              >
                <dt className={cn(labelCls, k === 3 ? 'text-primary' : 'text-muted-foreground')}>
                  {l}
                </dt>
                <dd className="readout flex h-8 items-center rounded-md border border-dashed px-2 text-[17px] font-medium">
                  {(k < 3 ? target.center[k]! : target.r0).toFixed(1)}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <span className="mb-2 text-xs text-muted-foreground">MPa½</span>
      </div>
    </div>
  );
}

export function ExplorePage() {
  const solvents = useSolvents();
  const materials = useMaterials();
  const target = useTarget(materials);
  const mode = useEffectiveMode();
  const s = useApp();
  const t = useChartTokens(mode, s.publication);

  const compareMats = useMemo(
    () =>
      s.compareMode ? (materials ?? []).filter((m) => s.compareIds.includes(m.id)).slice(0, 3) : [],
    [s.compareMode, s.compareIds, materials],
  );
  const comparing = compareMats.length >= 2;

  const spheres: SphereOverlay[] = useMemo(() => {
    if (comparing) {
      const colors = [t.compare.a, t.compare.b, t.compare.c];
      return compareMats.map((m, i) => ({
        name: m.name,
        center: m.hsp,
        r0: m.r0,
        color: colors[i]!,
      }));
    }
    return [{ name: target.name, center: target.center, r0: target.r0, color: t.sphere }];
  }, [comparing, compareMats, target, t]);

  const groups: GroupStyle[] | undefined = useMemo(() => {
    if (!comparing) return undefined;
    if (compareMats.length === 2) {
      return [
        { key: 'a', label: `${compareMats[0]!.name} only`, color: t.compare.a },
        { key: 'b', label: `${compareMats[1]!.name} only`, color: t.compare.b },
        { key: 'both', label: 'Both', color: t.compare.both },
        { key: 'none', label: 'Neither', color: t.compare.none },
      ];
    }
    return [
      { key: 'all', label: 'Inside all', color: t.compare.both },
      { key: 'some', label: 'Inside some', color: t.compare.a },
      { key: 'none', label: 'Inside none', color: t.compare.none },
    ];
  }, [comparing, compareMats, t]);

  const { points, rows } = useMemo(() => {
    const pts: PointDatum[] = [];
    const rws: RankingRow[] = [];
    for (const sv of solvents ?? []) {
      const ra = Math.sqrt(raSquared(sv.hsp, target.center));
      const red = ra / target.r0;
      const cls = classifyRED(red, s.borderlineBand);
      let group: string | undefined;
      let compare: RankingRow['compare'];
      if (comparing) {
        const reds = compareMats.map((m) => Math.sqrt(raSquared(sv.hsp, m.hsp)) / m.r0);
        const inside = reds.map((r) => r < 1);
        const n = inside.filter(Boolean).length;
        group =
          compareMats.length === 2
            ? inside[0] && inside[1]
              ? 'both'
              : inside[0]
                ? 'a'
                : inside[1]
                  ? 'b'
                  : 'none'
            : n === compareMats.length
              ? 'all'
              : n > 0
                ? 'some'
                : 'none';
        compare = compareMats.map((m, i) => ({ name: m.name, red: reds[i]! }));
      }
      pts.push({
        id: sv.id,
        name: sv.name,
        hsp: sv.hsp,
        ra,
        red,
        cls,
        ...(group ? { group } : {}),
      });
      rws.push({
        id: sv.id,
        name: sv.name,
        hsp: sv.hsp,
        ra,
        red,
        cls,
        flags: sv.flags,
        favorite: sv.favorite,
        ...(sv.boilingPoint !== undefined ? { bp: sv.boilingPoint } : {}),
        ...(compare ? { compare } : {}),
        ...(group ? { group } : {}),
      });
    }
    pts.sort((a, b) => (a.red ?? 0) - (b.red ?? 0));
    return { points: pts, rows: rws };
  }, [solvents, target, s.borderlineBand, comparing, compareMats]);

  if (!solvents || !materials)
    return <p className="text-sm text-muted-foreground">Loading library…</p>;

  const colorBy = comparing ? 'group' : s.colorBy;
  const good = points.filter((p) => p.cls === 'good').length;
  const borderline = points.filter((p) => p.cls === 'borderline').length;
  const total = points.length;
  const best = points[0];
  const blends = s.showBlends && !comparing ? s.blendOverlay?.results : undefined;
  const fileTag = target.name.replace(/\W+/g, '_');
  const selected = solvents.find((x) => x.id === s.selectedId);
  const showIntro = !s.introSeen && !s.publication && !comparing && solvents.length > 0;

  return (
    <div className="flex flex-col gap-3">
      {/* sphere bar */}
      <section
        aria-label={comparing ? 'Compared materials' : 'Target sphere'}
        className="panel flex flex-wrap items-end gap-x-6 gap-y-3 px-3 py-2.5"
      >
        {comparing ? (
          <div className="flex flex-col gap-0.5">
            <p className="eyebrow">Comparing materials</p>
            <p className="flex h-8 flex-wrap items-center gap-x-3 text-sm font-medium">
              {spheres.map((sp) => (
                <span key={sp.name} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full border-2"
                    style={{ borderColor: sp.color }}
                  />
                  {sp.name}
                  <span className="readout text-xs text-muted-foreground">
                    R0 {sp.r0.toFixed(1)}
                  </span>
                </span>
              ))}
            </p>
          </div>
        ) : (
          <SphereReadout materials={materials} target={target} />
        )}

        {comparing ? (
          <dl className="flex h-8 items-center gap-4 text-sm">
            {(groups ?? []).map((g) => (
              <div key={g.key} className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ background: g.color }}
                />
                <dt className="text-muted-foreground">{g.label}</dt>
                <dd className="readout font-semibold">
                  {points.filter((p) => p.group === g.key).length}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <div className="flex w-full flex-col gap-1 pb-0.5 sm:w-56">
            <p className="text-sm">
              <span className="readout text-[17px] font-semibold">{good}</span>{' '}
              <span className="text-muted-foreground">
                of {total} solvents inside
                {borderline ? ` · ${borderline} borderline` : ''}
              </span>
            </p>
            <div aria-hidden className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-red-good" style={{ width: `${(good / total) * 100}%` }} />
              <div
                className="h-full bg-red-borderline"
                style={{ width: `${(borderline / total) * 100}%` }}
              />
            </div>
            {best ? (
              <p className="truncate text-xs text-muted-foreground">
                Best match{' '}
                <button
                  type="button"
                  onClick={() => s.select(best.id)}
                  className="rounded font-medium text-foreground underline decoration-border underline-offset-2 outline-none hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {best.name}
                </button>{' '}
                <span className="readout">RED {best.red?.toFixed(2)}</span>
              </p>
            ) : null}
          </div>
        )}

        <div className="chrome ml-auto flex flex-wrap items-center gap-2 pb-0.5">
          <div
            className="flex h-8 items-center gap-2 rounded-md px-1"
            title={
              materials.length < 2 ? 'Needs at least 2 saved materials (Library or Fit)' : undefined
            }
          >
            <Switch
              id="compare"
              checked={s.compareMode}
              onCheckedChange={(v) => s.set({ compareMode: v })}
              disabled={materials.length < 2}
            />
            <Label htmlFor="compare" className="text-sm">
              Compare
            </Label>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm">
                <SlidersHorizontal aria-hidden /> View
              </Button>
            </PopoverTrigger>
            <PopoverContent className="max-h-[80dvh] overflow-y-auto">
              <DisplaySettings />
            </PopoverContent>
          </Popover>
          <ReportButton />
        </div>
      </section>

      {s.compareMode ? (
        materials.length >= 2 ? (
          <fieldset className="chrome panel flex flex-wrap items-center gap-2 px-3 py-2">
            <legend className="sr-only">Choose 2–3 materials to overlay</legend>
            <p className="eyebrow mr-1">Overlay 2–3 materials</p>
            {materials.map((m) => {
              const checked = s.compareIds.includes(m.id);
              return (
                <label
                  key={m.id}
                  className="flex items-center gap-2 rounded-md border px-2.5 py-1 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-accent"
                >
                  <Checkbox
                    checked={checked}
                    disabled={!checked && s.compareIds.length >= 3}
                    onCheckedChange={(v) =>
                      s.set({
                        compareIds:
                          v === true
                            ? [...s.compareIds, m.id]
                            : s.compareIds.filter((x) => x !== m.id),
                      })
                    }
                  />
                  {m.name}
                </label>
              );
            })}
            {!comparing ? (
              <span className="text-xs text-muted-foreground">Select at least two.</span>
            ) : null}
          </fieldset>
        ) : (
          <p className="chrome px-1 text-xs text-muted-foreground">
            Compare needs at least 2 saved materials. Save one from Fit or add it in the Library.
          </p>
        )
      ) : null}

      {showIntro ? (
        <aside
          aria-label="Getting started"
          className="chrome panel flex items-start gap-2 py-1.5 pr-1.5 pl-3 text-[13px]"
        >
          <p className="min-w-0 flex-1 py-1 leading-snug text-muted-foreground">
            <strong className="font-semibold text-foreground">Example sphere.</strong> Solvents
            inside it (RED below 1) are likely to dissolve the material. Enter your own values
            above,{' '}
            <a className={INTRO_LINK} href="#/fit">
              fit a sphere to solvent tests
            </a>
            , or{' '}
            <a className={INTRO_LINK} href="#/optimize">
              search for blends
            </a>
            .
          </p>
          <IconButton label="Dismiss" onClick={() => s.set({ introSeen: true })}>
            <X aria-hidden />
          </IconButton>
        </aside>
      ) : null}

      {solvents.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="The solvent library is empty"
            icon={<Atom />}
            action={
              <Button size="sm" onClick={() => navigate('library')}>
                Open Library
              </Button>
            }
          >
            Reset to the default database or import a CSV in the Library.
          </EmptyState>
        </div>
      ) : (
        <>
          {/* workbench: solvent list | 3-D scene | planes */}
          <div className="@container/bench">
            <div className="grid grid-cols-1 gap-3 @[78rem]/bench:grid-cols-[20.5rem_minmax(0,1fr)]">
              <div className="relative order-2 h-[30rem] @[78rem]/bench:order-1 @[78rem]/bench:h-auto">
                <SolventList
                  className="absolute inset-0"
                  rows={rows}
                  {...(groups ? { groups } : {})}
                  hoveredId={s.hoveredId}
                  selectedId={s.selectedId}
                  onHover={s.setHovered}
                  onSelect={s.select}
                  details={
                    selected ? (
                      <SolventDetails
                        solvent={selected}
                        target={target}
                        onClose={() => s.select(null)}
                      />
                    ) : undefined
                  }
                />
              </div>
              <HansenQuad
                className="order-1 @[78rem]/bench:order-2"
                height={showIntro ? BENCH_H_INTRO : BENCH_H}
                title="Hansen space (3-D)"
                subtitle={
                  comparing
                    ? 'Spheres overlaid; points coloured by membership'
                    : `${target.name} · centre ${target.center.map((v) => v.toFixed(1)).join(' / ')} · R0 ${target.r0.toFixed(2)} MPa½`
                }
                filename={`hansen3d_${fileTag}`}
                points={points}
                spheres={spheres}
                scaled={s.scaledView}
                colorBy={colorBy}
                {...(groups ? { groups } : {})}
                sphereOpacity={s.sphereOpacity}
                showLabels={s.showLabels}
                {...(blends ? { blends } : {})}
                hoveredId={s.hoveredId}
                selectedId={s.selectedId}
                tokens={t}
                publication={s.publication}
                onHover={s.setHovered}
                onSelect={s.select}
              />
            </div>
          </div>

          <div className="@container/rank">
            <div className="grid gap-3 @5xl/rank:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <ChartCard
                bodyClassName="h-[30rem]"
                icon={<BarChart3 />}
                title={`Lowest RED: best ${Math.min(s.topN, points.length)} solvents`}
                subtitle={comparing ? `RED to ${target.name}` : 'Line at RED = 1'}
                filename={`red_bar_${fileTag}`}
              >
                {(onGd) => (
                  <RedBarChart
                    points={points}
                    topN={s.topN}
                    hoveredId={s.hoveredId}
                    selectedId={s.selectedId}
                    tokens={t}
                    publication={s.publication}
                    onHover={s.setHovered}
                    onSelect={s.select}
                    onGraphDiv={onGd}
                  />
                )}
              </ChartCard>
              <div className="min-w-0 @5xl/rank:h-[calc(30rem+2.75rem+2px)] [&>section]:h-full">
                <RankingTable
                  rows={rows}
                  hoveredId={s.hoveredId}
                  selectedId={s.selectedId}
                  onHover={s.setHovered}
                  onSelect={s.select}
                  targetName={target.name}
                  {...(comparing ? { compareNames: compareMats.map((m) => m.name) } : {})}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
