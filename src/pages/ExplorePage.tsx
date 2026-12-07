/**
 * Explore: choose a material or a manual sphere, then see the 3-D Hansen space, the 2-D
 * projections, the RED bar chart and the ranking table, all with linked hover and
 * selection. Compare mode overlays several material spheres (spec §5.7).
 */
import { useMemo } from 'react';
import { Atom, BarChart3, Crosshair, Grid2x2, Radius, Sparkles, Target } from 'lucide-react';
import { classifyRED, raSquared } from '@/core';
import { ChartCard, EmptyState } from '@/components/ChartCard';
import { RankingTable, type RankingRow } from '@/components/RankingTable';
import { Scene3DControls } from '@/components/Scene3DControls';
import { StatTile } from '@/components/StatTile';
import { TargetPicker } from '@/components/TargetPicker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  HansenSpace3D,
  type GroupStyle,
  type PointDatum,
  type SphereOverlay,
} from '@/charts/HansenSpace3D';
import { Projections2D } from '@/charts/Projections2D';
import { RedBarChart } from '@/charts/RedBarChart';
import { useChartTokens } from '@/charts/plotUtils';
import { useMaterials, useSolvents, useTarget } from '@/hooks/useData';
import { navigate } from '@/lib/router';
import { useEffectiveMode } from '@/lib/theme';
import { useApp } from '@/store/app';
import { ReportButton } from '@/report/ReportButton';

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
  const counts = {
    good: points.filter((p) => p.cls === 'good').length,
    borderline: points.filter((p) => p.cls === 'borderline').length,
    total: points.length,
  };
  const best = points[0];
  const blends = s.showBlends && !comparing ? s.blendOverlay?.results : undefined;
  const fileTag = target.name.replace(/\W+/g, '_');

  return (
    <div className="@container flex flex-col gap-4">
      <div className="chrome panel flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="eyebrow">{comparing ? 'Comparing materials' : 'Target sphere'}</p>
          <div className="flex flex-wrap items-center gap-4">
            <div
              className="flex items-center gap-2"
              title={
                materials.length < 2
                  ? 'Needs at least 2 saved materials (Library or Fit)'
                  : undefined
              }
            >
              <Switch
                id="compare"
                checked={s.compareMode}
                onCheckedChange={(v) => s.set({ compareMode: v })}
                disabled={materials.length < 2}
              />
              <Label htmlFor="compare" className="text-sm">
                Compare materials
              </Label>
            </div>
            <ReportButton />
          </div>
        </div>
        {comparing ? (
          <p className="text-sm">
            <strong>{compareMats.map((m) => m.name).join(', ')}</strong>
          </p>
        ) : (
          <TargetPicker materials={materials} />
        )}
        {materials.length < 2 ? (
          <p className="text-xs text-muted-foreground">
            Compare needs ≥ 2 saved materials (Library or Fit).
          </p>
        ) : null}
      </div>

      {s.compareMode && materials.length >= 2 ? (
        <fieldset className="chrome panel flex flex-wrap gap-3 p-4">
          <legend className="sr-only">Choose 2–3 materials to overlay</legend>
          <p className="eyebrow w-full">Choose 2–3 materials to overlay</p>
          {materials.map((m) => {
            const checked = s.compareIds.includes(m.id);
            return (
              <label
                key={m.id}
                className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-accent"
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
            <span className="self-center text-xs text-muted-foreground">Select at least two.</span>
          ) : null}
        </fieldset>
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
          {comparing ? (
            <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
              {(groups ?? []).map((g) => (
                <StatTile
                  key={g.key}
                  label={g.label}
                  value={
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-2.5 rounded-full"
                        style={{ background: g.color }}
                      />
                      {points.filter((p) => p.group === g.key).length}
                    </span>
                  }
                  sub={`of ${counts.total} solvents`}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
              <StatTile
                label="Inside the sphere"
                icon={<Target />}
                value={
                  <span>
                    {counts.good}
                    <span className="ml-1 text-sm font-normal text-muted-foreground">
                      / {counts.total}
                    </span>
                  </span>
                }
                meter={counts.total ? counts.good / counts.total : 0}
                sub={
                  <p>
                    {counts.good} of {counts.total} solvents inside
                    {counts.borderline ? ` · ${counts.borderline} borderline` : ''}
                  </p>
                }
              />
              <StatTile
                label="Best match"
                icon={<Sparkles />}
                value={
                  best ? (
                    <button
                      type="button"
                      className="max-w-full truncate rounded text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      onClick={() => s.select(best.id)}
                      title="Show details"
                    >
                      {best.name}
                    </button>
                  ) : (
                    '—'
                  )
                }
                sub={
                  best ? (
                    <span className="font-mono">
                      RED {best.red?.toFixed(2)} · Ra {best.ra.toFixed(2)}
                    </span>
                  ) : null
                }
              />
              <StatTile
                label="Target centre"
                icon={<Crosshair />}
                value={
                  <span className="font-mono text-base">
                    {target.center.map((v) => v.toFixed(1)).join(' / ')}
                  </span>
                }
                sub="δD / δP / δH (MPa½)"
              />
              <StatTile
                label="Interaction radius"
                icon={<Radius />}
                value={<span className="font-mono">{target.r0.toFixed(2)}</span>}
                sub="R0 (MPa½) · RED = Ra / R0"
              />
            </div>
          )}

          <ChartCard
            className="shadow-raised"
            bodyClassName="h-[clamp(28rem,calc(100dvh-19rem),50rem)] p-0"
            icon={<Atom />}
            title="Hansen space (3-D)"
            subtitle={
              comparing
                ? 'Spheres overlaid; points coloured by membership'
                : `Target: ${target.name}, R0 ${target.r0.toFixed(2)} MPa½ · drag to rotate, scroll to zoom, click a point for details`
            }
            filename={`hansen3d_${fileTag}`}
            controls={(gd) => <Scene3DControls gd={gd} />}
            expandable
          >
            {(onGd) => (
              <HansenSpace3D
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
                onGraphDiv={onGd}
              />
            )}
          </ChartCard>

          <div className="grid gap-4 @5xl:grid-cols-5">
            <ChartCard
              className="@5xl:col-span-2"
              bodyClassName="h-[28rem]"
              icon={<BarChart3 />}
              title={`RED — best ${Math.min(s.topN, points.length)} solvents`}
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
            <ChartCard
              className="@5xl:col-span-3"
              bodyClassName="h-[28rem]"
              icon={<Grid2x2 />}
              title="2-D projections"
              subtitle={
                s.scaledView
                  ? 'Ra-scaled: δD plotted as 2δD, so the projected sphere is a circle of radius R0'
                  : 'Plain axes: the projected sphere is an ellipse (δD semi-axis R0/2)'
              }
              filename={`projections_${fileTag}`}
            >
              {(onGd) => (
                <Projections2D
                  points={points}
                  spheres={spheres}
                  scaled={s.scaledView}
                  colorBy={colorBy}
                  {...(groups ? { groups } : {})}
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
          </div>
          <RankingTable
            rows={rows}
            hoveredId={s.hoveredId}
            selectedId={s.selectedId}
            onHover={s.setHovered}
            onSelect={s.select}
            targetName={target.name}
            {...(comparing ? { compareNames: compareMats.map((m) => m.name) } : {})}
          />
        </>
      )}
    </div>
  );
}
