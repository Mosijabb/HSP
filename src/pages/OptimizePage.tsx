/**
 * Optimize (spec §3.5, §6.3): rank single solvents and find the best 2–4 component blends
 * from a user-selected pool under constraints, or run target-set mode (dissolve A, not
 * B). Searches run in the Web Worker.
 */
import { useCallback, useMemo, useRef } from 'react';
import { Download, Eye, FlaskConical, Play, Square } from 'lucide-react';
import { toast } from 'sonner';
import {
  LEGACY_ALPHA,
  raSquared,
  temperatureCorrectHSP,
  type BlendResult,
  type BlendSearchConfig,
  type CandidateSolvent,
  type SelectiveConfig,
} from '@/core';
import { BlendExplorer } from '@/components/BlendExplorer';
import { CandidatePool } from '@/components/CandidatePool';
import { EmptyState } from '@/components/ChartCard';
import { FlagBadge } from '@/components/FlagBadge';
import { NativeSelect } from '@/components/NativeSelect';
import { NumberField, OptionalNumberField } from '@/components/NumberField';
import { TargetPicker } from '@/components/TargetPicker';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { RED_LABEL } from '@/charts/colors';
import { useChartTokens } from '@/charts/plotUtils';
import { useJob } from '@/hooks/useJob';
import { useMaterials, useSolvents, useTarget } from '@/hooks/useData';
import { useLiveQuery } from 'dexie-react-hooks';
import { toCSV } from '@/lib/csv';
import { db } from '@/lib/db';
import { FLAG_DEFINITIONS } from '@/lib/defaultData';
import { downloadCSV } from '@/lib/download';
import { flagLabel } from '@/lib/flags';
import { reveal } from '@/lib/reveal';
import { navigate } from '@/lib/router';
import { useEffectiveMode } from '@/lib/theme';
import { cn } from '@/lib/utils';
import type { SolventRecord } from '@/lib/types';
import type { JobResult } from '@/workers/protocol';
import { useApp, type OptimizeSettings } from '@/store/app';

function toCandidate(s: SolventRecord, temperature: number): CandidateSolvent {
  const hsp =
    temperature === 25
      ? s.hsp
      : temperatureCorrectHSP(s.hsp, temperature, 25, s.thermalExpansion ?? LEGACY_ALPHA);
  return {
    id: s.id,
    name: s.name,
    hsp,
    flags: s.flags,
    ...(s.boilingPoint !== undefined ? { boilingPoint: s.boilingPoint } : {}),
    ...(s.cost !== undefined ? { cost: s.cost } : {}),
    ...(s.nfpaHealth !== undefined ? { nfpaHealth: s.nfpaHealth } : {}),
  };
}

const composition = (b: BlendResult) =>
  b.components.map((c) => `${c.name} ${(c.fraction * 100).toFixed(1)}%`).join(' + ');

export function OptimizePage() {
  const solvents = useSolvents();
  const materials = useMaterials();
  const target = useTarget(materials);
  const pairs = useLiveQuery(() => db.immisciblePairs.toArray(), []);
  const mode = useEffectiveMode();
  const s = useApp();
  const o = s.opt;
  const t = useChartTokens(mode, s.publication);
  const setO = (patch: Partial<OptimizeSettings>) => s.set({ opt: { ...o, ...patch } });

  const resultsRef = useRef<HTMLDivElement>(null);
  const onDone = useCallback(
    (r: JobResult) => {
      const st = useApp.getState();
      reveal(resultsRef.current);
      if (r.kind === 'blend') {
        st.set({
          optResults: {
            ...r.result,
            temperature: st.opt.temperature,
            targetName: target.name,
            target: target.center,
            r0: target.r0,
          },
          selectedBlendKey: r.result.results[0]?.key ?? null,
        });
        toast.success(
          `${r.result.setsConsidered.toLocaleString()} sets solved. ${r.result.distinctBlends.toLocaleString()} distinct blends passed the filters.`,
        );
      } else if (r.kind === 'selective') {
        st.set({ selResults: r.result });
        toast.success(
          `${r.result.setsConsidered.toLocaleString()} sets evaluated. ${r.result.selectiveCount} selective in the top list.`,
        );
      }
    },
    [target],
  );
  const job = useJob(onDone);

  const allFlags = useMemo(() => {
    const set = new Set<string>(Object.keys(FLAG_DEFINITIONS));
    for (const sv of solvents ?? []) sv.flags.forEach((f) => set.add(f));
    return [...set];
  }, [solvents]);

  if (!solvents || !materials) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const pool = solvents.filter((x) => o.poolIds.includes(x.id));

  const baseConfig = (from: SolventRecord[]) => ({
    candidates: from.map((x) => toCandidate(x, o.temperature)),
    componentCounts: o.counts,
    minFraction: o.minFraction,
    maxFraction: o.maxFraction,
    excludeFlags: o.excludeFlags,
    topN: o.topN,
    ...(o.maxBp !== null ? { maxBoilingPoint: o.maxBp } : {}),
    ...(o.minBp !== null ? { minBoilingPoint: o.minBp } : {}),
    ...(o.maxDeltaP !== null ? { maxDeltaP: o.maxDeltaP } : {}),
    ...(o.useImmiscible && pairs
      ? { immisciblePairs: pairs.map((p) => [p.a, p.b] as [string, string]) }
      : {}),
  });

  const run = (from = pool) => {
    if (from.length === 0) {
      toast.error('Select at least one candidate solvent.');
      return;
    }
    if (o.counts.length === 0) {
      toast.error('Choose at least one component count.');
      return;
    }
    if (o.mode === 'single') {
      const config: BlendSearchConfig = {
        ...baseConfig(from),
        target: target.center,
        r0: target.r0,
        sort: o.costWeight > 0 && o.sort === 'ra' ? 'objective' : o.sort,
        borderlineBand: s.borderlineBand,
        ...(o.maxRED !== null ? { maxRED: o.maxRED } : {}),
        ...(o.costWeight > 0 ? { costWeight: o.costWeight } : {}),
      };
      job.run({ kind: 'blend', config });
    } else {
      const dissolve = materials
        .filter((m) => o.dissolveIds.includes(m.id))
        .map((m) => ({ center: m.hsp, r0: m.r0 }));
      const avoid = materials
        .filter((m) => o.avoidIds.includes(m.id))
        .map((m) => ({ center: m.hsp, r0: m.r0 }));
      if (!dissolve.length || !avoid.length) {
        toast.error('Choose at least one material to dissolve and one to avoid.');
        return;
      }
      const config: SelectiveConfig = {
        ...baseConfig(from),
        dissolve,
        avoid,
        selectiveOnly: o.selectiveOnly,
      };
      job.run({ kind: 'selective', config });
    }
  };

  /** One-click start: the solvents closest to the target, as many as the exact search handles at once. */
  const runClosest = () => {
    const closest = solvents
      .slice()
      .sort((a, b) => raSquared(a.hsp, target.center) - raSquared(b.hsp, target.center))
      .slice(0, 30);
    setO({ poolIds: closest.map((x) => x.id) });
    run(closest);
  };

  const res = s.optResults;
  const selected = res?.results.find((b) => b.key === s.selectedBlendKey) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Optimization setup" className="chrome flex flex-col gap-3 panel p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold">Mode</h2>
          <div
            role="radiogroup"
            aria-label="Optimization mode"
            className="flex rounded-md border p-0.5"
          >
            {(
              [
                ['single', 'Single target (minimise Ra)'],
                ['set', 'Target set (dissolve A, not B)'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                role="radio"
                aria-checked={o.mode === m}
                onClick={() => setO({ mode: m })}
                className={cn(
                  'rounded px-3 py-1 text-sm',
                  o.mode === m ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {o.mode === 'single' ? (
          <TargetPicker materials={materials} />
        ) : materials.length < 2 ? (
          <Alert>
            <AlertTitle>Target-set mode needs saved materials</AlertTitle>
            <AlertDescription>
              Create at least two materials in the Library, or save a fitted sphere from the Fit
              page.{' '}
              <Button variant="link" className="h-auto p-0" onClick={() => navigate('library')}>
                Open Library
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ['dissolveIds', 'Dissolve (RED < 1)'],
                ['avoidIds', 'Do not dissolve (RED > 1)'],
              ] as const
            ).map(([key, label]) => (
              <fieldset key={key} className="rounded-md border p-2">
                <legend className="px-1 text-xs text-muted-foreground">{label}</legend>
                {materials.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={o[key].includes(m.id)}
                      onCheckedChange={(v) =>
                        setO({
                          [key]: v === true ? [...o[key], m.id] : o[key].filter((x) => x !== m.id),
                        })
                      }
                    />
                    {m.name}{' '}
                    <span className="font-mono text-xs text-muted-foreground">
                      R0 {m.r0.toFixed(1)}
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={o.selectiveOnly}
                onCheckedChange={(v) => setO({ selectiveOnly: v === true })}
              />
              Show only selective blends (all RED_A &lt; 1 and all RED_B &gt; 1)
            </label>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section aria-label="Candidate pool" className="chrome panel p-4">
          <h2 className="mb-2 text-sm font-semibold">Candidate pool</h2>
          <CandidatePool
            solvents={solvents}
            selected={o.poolIds}
            onChange={(ids) => setO({ poolIds: ids })}
            target={target.center}
            counts={o.counts}
          />
        </section>
        <section aria-label="Constraints" className="chrome flex flex-col gap-3 panel p-4">
          <h2 className="text-sm font-semibold">Constraints</h2>
          <fieldset className="flex flex-wrap items-center gap-3">
            <legend className="mb-1 text-xs text-muted-foreground">Components per blend</legend>
            {[1, 2, 3, 4].map((k) => (
              <label key={k} className="flex items-center gap-1.5 text-sm">
                <Checkbox
                  checked={o.counts.includes(k)}
                  onCheckedChange={(v) =>
                    setO({
                      counts:
                        v === true ? [...o.counts, k].sort() : o.counts.filter((x) => x !== k),
                    })
                  }
                />
                {k === 1 ? 'Single solvents' : `${k} solvents`}
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3">
            <OptionalNumberField
              label="Min boiling point"
              unit="°C"
              value={o.minBp}
              min={-273}
              max={1000}
              onCommit={(v) => setO({ minBp: v })}
            />
            <OptionalNumberField
              label="Max boiling point"
              unit="°C"
              value={o.maxBp}
              min={-273}
              max={1000}
              onCommit={(v) => setO({ maxBp: v })}
            />
            <NumberField
              label="Results to keep"
              value={o.topN}
              min={1}
              max={1000}
              step={1}
              onCommit={(v) => setO({ topN: Math.round(v) })}
            />
            <NumberField
              label="Min fraction of each"
              value={o.minFraction}
              min={0}
              max={0.5}
              step={0.01}
              onCommit={(v) => setO({ minFraction: v })}
            />
            <NumberField
              label="Max fraction of each"
              value={o.maxFraction}
              min={0.05}
              max={1}
              step={0.01}
              onCommit={(v) => setO({ maxFraction: v })}
            />
          </div>
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
            <legend className="mb-1 text-xs text-muted-foreground">
              Exclude solvents flagged as
            </legend>
            {allFlags.map((f) => (
              <label
                key={f}
                className="flex items-center gap-1.5 text-sm"
                title={FLAG_DEFINITIONS[f]}
              >
                <Checkbox
                  checked={o.excludeFlags.includes(f)}
                  onCheckedChange={(v) =>
                    setO({
                      excludeFlags:
                        v === true ? [...o.excludeFlags, f] : o.excludeFlags.filter((x) => x !== f),
                    })
                  }
                />
                {flagLabel(f)}
              </label>
            ))}
          </fieldset>
          <details>
            <summary className="cursor-pointer text-sm">
              More limits: ΔP, RED, cost, immiscible pairs, temperature
            </summary>
            <div className="mt-3 grid grid-cols-2 items-start gap-3 sm:grid-cols-3">
              <OptionalNumberField
                label="Max ΔP"
                unit="heuristic"
                value={o.maxDeltaP}
                min={0}
                max={1000}
                onCommit={(v) => setO({ maxDeltaP: v })}
              />
              {o.mode === 'single' ? (
                <OptionalNumberField
                  label="Max RED"
                  value={o.maxRED}
                  min={0}
                  max={1000}
                  onCommit={(v) => setO({ maxRED: v })}
                />
              ) : null}
              {o.mode === 'single' ? (
                <NumberField
                  label="Cost weight w"
                  unit="MPa/cost"
                  value={o.costWeight}
                  min={0}
                  max={1e6}
                  onCommit={(v) => setO({ costWeight: v })}
                  hint="objective = Ra² + w·cost"
                />
              ) : null}
              <NumberField
                label="Temperature"
                unit="°C, experimental"
                value={o.temperature}
                min={-50}
                max={250}
                step={1}
                onCommit={(v) => setO({ temperature: v })}
                hint="25 = no correction"
              />
              <div className="col-span-full flex items-center gap-2">
                <Switch
                  id="immisc"
                  checked={o.useImmiscible}
                  onCheckedChange={(v) => setO({ useImmiscible: v })}
                />
                <Label htmlFor="immisc" className="text-sm">
                  Skip immiscible pairs ({pairs?.length ?? 0})
                </Label>
              </div>
              {o.mode === 'single' ? (
                <NativeSelect
                  label="Rank by"
                  value={o.sort}
                  onChange={(e) => setO({ sort: e.target.value as OptimizeSettings['sort'] })}
                >
                  <option value="ra">Ra / RED (default)</option>
                  <option value="objective">Ra² + w·cost</option>
                  <option value="legacy">Legacy order: ΔP → Ra → health index</option>
                </NativeSelect>
              ) : null}
            </div>
            {o.temperature !== 25 ? (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                Experimental: candidate HSPs are corrected to {o.temperature} °C with the
                Hansen–Beerbower relations (α = 1×10⁻³ K⁻¹ unless set per solvent). Target spheres
                are not corrected.
              </p>
            ) : null}
          </details>
          <div className="flex items-center gap-3">
            {job.running ? (
              <Button variant="destructive" onClick={job.cancel}>
                <Square className="size-4" aria-hidden /> Cancel
              </Button>
            ) : (
              <Button onClick={() => run()} disabled={pool.length === 0}>
                <Play className="size-4" aria-hidden /> Run optimization
              </Button>
            )}
            {job.running ? (
              <div className="flex items-center gap-2" role="status" aria-live="polite">
                <progress
                  className="h-2 w-48"
                  value={job.progress?.done ?? 0}
                  max={job.progress?.total || 1}
                  aria-label="Search progress"
                />
                <span className="text-xs text-muted-foreground">
                  {(job.progress?.done ?? 0).toLocaleString()} /{' '}
                  {(job.progress?.total ?? 0).toLocaleString()} sets
                </span>
              </div>
            ) : job.ms !== null ? (
              <span className="text-xs text-muted-foreground">
                Finished in {(job.ms / 1000).toFixed(2)} s
              </span>
            ) : null}
          </div>
          {job.error ? (
            <Alert variant="destructive">
              <AlertTitle>Optimization failed</AlertTitle>
              <AlertDescription>{job.error}</AlertDescription>
            </Alert>
          ) : null}
        </section>
      </div>

      <div ref={resultsRef} className="flex scroll-mt-4 flex-col gap-4">
        {o.mode === 'single' ? (
          res ? (
            <>
              <BlendResultsTable
                res={res}
                selectedKey={s.selectedBlendKey}
                onSelect={(k) => s.set({ selectedBlendKey: k })}
                showHealth={o.showHealth}
                setShowHealth={(v) => setO({ showHealth: v })}
              />
              {selected ? (
                <BlendExplorer
                  key={selected.key}
                  blend={selected}
                  target={res.target}
                  r0={res.r0}
                  targetName={res.targetName}
                  lo={selected.components.map(() =>
                    selected.components.length === 1 ? 1 : o.minFraction,
                  )}
                  hi={selected.components.map(() =>
                    selected.components.length === 1 ? 1 : o.maxFraction,
                  )}
                  library={solvents}
                  tokens={t}
                />
              ) : null}
            </>
          ) : (
            <div className="panel">
              <EmptyState
                title="No results yet"
                icon={<FlaskConical />}
                action={
                  <Button
                    className="mt-1"
                    variant="outline"
                    onClick={runClosest}
                    disabled={job.running || solvents.length === 0}
                  >
                    <Play className="size-4" aria-hidden /> Search the 30 closest solvents
                  </Button>
                }
              >
                Pick candidates and limits above, or let the search start from the solvents closest
                to {target.name}.
              </EmptyState>
            </div>
          )
        ) : s.selResults ? (
          <SelectiveTable />
        ) : (
          <div className="panel">
            <EmptyState title="No target-set results yet" icon={<FlaskConical />}>
              Choose materials to dissolve and to avoid, select candidates, then run.
            </EmptyState>
          </div>
        )}
      </div>
    </div>
  );
}

function BlendResultsTable({
  res,
  selectedKey,
  onSelect,
  showHealth,
  setShowHealth,
}: {
  res: NonNullable<ReturnType<typeof useApp.getState>['optResults']>;
  selectedKey: string | null;
  onSelect: (k: string) => void;
  showHealth: boolean;
  setShowHealth: (v: boolean) => void;
}) {
  const set = useApp((s) => s.set);
  const exportCsv = () =>
    downloadCSV(
      `blends_${res.targetName.replace(/\W+/g, '_')}.csv`,
      toCSV(
        [
          'rank',
          'composition_vol_pct',
          'n_components',
          'dD_mix',
          'dP_mix',
          'dH_mix',
          'Ra',
          'RED',
          'class',
          'deltaP',
          'cost',
          'compliance_flags',
          'legacy_health_index',
          'temperature_C',
          'assumptions',
        ],
        res.results.map((b, i) => [
          i + 1,
          composition(b),
          b.components.length,
          b.hsp[0],
          b.hsp[1],
          b.hsp[2],
          b.ra,
          b.red,
          b.redClass,
          b.deltaP,
          b.cost,
          b.compliance.map((c) => `${c.name}: ${c.flag}`).join('; '),
          b.legacyHealthIndex,
          res.temperature,
          'Linear volume-fraction mixing; miscibility not checked',
        ]),
      ),
    );
  return (
    <section aria-label="Blend results" className="panel">
      <header className="chrome flex flex-wrap items-center gap-3 border-b px-3 py-2">
        <h2 className="text-sm font-semibold">Results: {res.targetName}</h2>
        <span className="text-xs text-muted-foreground">
          {res.setsConsidered.toLocaleString()} sets · pool {res.poolSize}
          {res.excluded.length ? ` · ${res.excluded.length} excluded` : ''} · showing{' '}
          {res.results.length}
          {res.temperature !== 25 ? ` · HSP corrected to ${res.temperature} °C (experimental)` : ''}
        </span>
        <label
          className="flex items-center gap-2 text-xs sm:ml-auto"
          title="φ-weighted NFPA health index from Jabbari 2018. Legacy only, with no toxicological basis."
        >
          <Switch checked={showHealth} onCheckedChange={setShowHealth} /> Legacy health index
        </label>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            set({
              blendOverlay: { label: 'Optimize', results: res.results.slice(0, 15) },
              showBlends: true,
            });
            navigate('explore');
          }}
        >
          <Eye className="size-4" aria-hidden /> Show top 15 in Explore
        </Button>
        <Button variant="ghost" size="sm" onClick={exportCsv}>
          <Download className="size-4" aria-hidden /> CSV
        </Button>
      </header>
      {res.excluded.length ? (
        <details className="border-b px-3 py-1.5 text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            Excluded candidates ({res.excluded.length})
          </summary>
          <ul className="mt-1 columns-2 text-muted-foreground">
            {res.excluded.map((e) => (
              <li key={e.id}>
                {e.name}: {e.reason.replace(/^flag: (.+)$/, (_, f: string) => flagLabel(f))}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {showHealth ? (
        <p className="border-b bg-amber-50 px-3 py-1 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Legacy health index = Σφ·NFPA health (Jabbari et al. 2018). Averaging an ordinal hazard
          scale has no toxicological basis. It is shown only to reproduce the papers.
        </p>
      ) : null}
      {res.results.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          No blend met the constraints. Relax the limits or widen the pool.
        </p>
      ) : (
        <div className="max-h-[26rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground shadow-[0_1px_0_var(--border)]">
              <tr>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  #
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  Composition (vol %)
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Ra
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  RED
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  ΔP
                </th>
                {res.results.some((b) => b.cost !== undefined) ? (
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    Cost
                  </th>
                ) : null}
                {showHealth ? (
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    Health idx
                  </th>
                ) : null}
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  Compliance flags
                </th>
              </tr>
            </thead>
            <tbody>
              {res.results.map((b, i) => (
                <tr
                  key={b.key}
                  tabIndex={0}
                  aria-selected={b.key === selectedKey}
                  onClick={() => onSelect(b.key)}
                  onKeyDown={(e) =>
                    (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(b.key))
                  }
                  className={cn(
                    'cursor-pointer border-t border-border/50 outline-none hover:bg-accent/60 focus-visible:bg-accent',
                    b.key === selectedKey && 'bg-primary/10',
                  )}
                >
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{i + 1}</td>
                  <td className="px-2 py-1">
                    {b.components.map((c) => (
                      <span key={c.id} className="mr-2 whitespace-nowrap">
                        {c.name}{' '}
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {(c.fraction * 100).toFixed(1)}%
                        </span>
                      </span>
                    ))}
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{b.ra.toFixed(3)}</td>
                  <td
                    className="px-2 py-1 text-right font-mono tabular-nums"
                    title={b.redClass ? RED_LABEL[b.redClass] : undefined}
                  >
                    {b.red?.toFixed(3) ?? '—'}
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">
                    {b.deltaP.toFixed(1)}
                  </td>
                  {res.results.some((x) => x.cost !== undefined) ? (
                    <td className="px-2 py-1 text-right font-mono tabular-nums">
                      {b.cost?.toFixed(2) ?? '—'}
                    </td>
                  ) : null}
                  {showHealth ? (
                    <td className="px-2 py-1 text-right font-mono tabular-nums">
                      {b.legacyHealthIndex?.toFixed(3) ?? '—'}
                    </td>
                  ) : null}
                  <td className="px-2 py-1">
                    {b.compliance.length === 0 ? (
                      <span className="text-xs text-muted-foreground">none listed</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {b.compliance.map((c) => (
                          <FlagBadge key={`${c.id}-${c.flag}`} flag={c.flag} of={c.name} />
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SelectiveTable() {
  const res = useApp((s) => s.selResults)!;
  const exportCsv = () =>
    downloadCSV(
      'target_set_results.csv',
      toCSV(
        [
          'rank',
          'composition_vol_pct',
          'separation_S',
          'selective',
          'RED_dissolve',
          'RED_avoid',
          'deltaP',
          'compliance_flags',
        ],
        res.results.map((r, i) => [
          i + 1,
          r.components.map((c) => `${c.name} ${(c.fraction * 100).toFixed(1)}%`).join(' + '),
          r.separation,
          r.selective,
          r.redDissolve.map((x) => x.toFixed(4)).join(';'),
          r.redAvoid.map((x) => x.toFixed(4)).join(';'),
          r.deltaP,
          r.compliance.map((c) => `${c.name}: ${c.flag}`).join('; '),
        ]),
      ),
    );
  return (
    <section aria-label="Target-set results" className="panel">
      <header className="flex flex-wrap items-center gap-3 border-b px-3 py-2">
        <h2 className="text-sm font-semibold">Target-set results</h2>
        <span className="text-xs text-muted-foreground">
          {res.setsConsidered.toLocaleString()} sets · {res.selectiveCount} selective shown · S =
          min(1 − RED dissolve, RED avoid − 1), heuristic search for blends
        </span>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={exportCsv}>
          <Download className="size-4" aria-hidden /> CSV
        </Button>
      </header>
      <div className="max-h-[26rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">
                #
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Composition (vol %)
              </th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">
                S
              </th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">
                RED dissolve
              </th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">
                RED avoid
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Selective
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Flags
              </th>
            </tr>
          </thead>
          <tbody>
            {res.results.map((r, i) => (
              <tr key={r.key} className="border-t border-border/50">
                <td className="px-2 py-1 text-right font-mono tabular-nums">{i + 1}</td>
                <td className="px-2 py-1">
                  {r.components
                    .map((c) => `${c.name} ${(c.fraction * 100).toFixed(1)}%`)
                    .join(' + ')}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {r.separation.toFixed(3)}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {r.redDissolve.map((x) => x.toFixed(2)).join(', ')}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {r.redAvoid.map((x) => x.toFixed(2)).join(', ')}
                </td>
                <td className="px-2 py-1">{r.selective ? '✓ yes' : 'no'}</td>
                <td className="px-2 py-1 text-xs">
                  {r.compliance.map((c) => `${flagLabel(c.flag)} (${c.name})`).join(', ') || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
