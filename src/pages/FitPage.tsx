/**
 * Fit: enter or import solvent test results (solvent + score), fit the Hansen sphere in a
 * Web Worker, review the diagnostics (misclassified solvents, fitted sphere vs data,
 * convergence trace) and save the result as a material (spec §6.2, §5.6).
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Download,
  FlaskConical,
  Play,
  Plus,
  Save,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_FIT_BOUNDS,
  LEGACY_FIT_BOUNDS,
  type FitObjective,
  type FitResult,
  type REDClass,
} from '@/core';
import { ChartCard, EmptyState } from '@/components/ChartCard';
import { NativeSelect } from '@/components/NativeSelect';
import { NumberField } from '@/components/NumberField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConvergenceChart } from '@/charts/ConvergenceChart';
import type { PointDatum } from '@/charts/HansenSpace3D';
import { HansenQuad } from '@/charts/HansenQuad';
import { useChartTokens } from '@/charts/plotUtils';
import { useJob } from '@/hooks/useJob';
import { useSolvents, useTestSets } from '@/hooks/useData';
import { exportTestsCSV, importTestsCSV, TEMPLATES, toCSV } from '@/lib/csv';
import { db, newId } from '@/lib/db';
import { downloadCSV, readFileText } from '@/lib/download';
import { navigate } from '@/lib/router';
import { SAMPLE_LABEL, sampleTestRows } from '@/lib/sampleData';
import { useEffectiveMode } from '@/lib/theme';
import type { TestRow } from '@/lib/types';
import type { JobResult } from '@/workers/protocol';
import { useApp } from '@/store/app';

const SCORE_LABEL: Record<REDClass, string> = {
  good: 'Dissolves (score 1)',
  borderline: 'Partial (0 < score < 1)',
  poor: 'Does not dissolve (score 0)',
};

function scoreClass(s: number): REDClass {
  return s > 0 && s < 1 ? 'borderline' : s >= 0.5 ? 'good' : 'poor';
}

export function FitPage() {
  const solvents = useSolvents();
  const testSets = useTestSets();
  const mode = useEffectiveMode();
  const s = useApp();
  const t = useChartTokens(mode, s.publication);
  const fileRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState('');
  const [newScore, setNewScore] = useState('1');
  const [addError, setAddError] = useState<string | null>(null);
  const [materialName, setMaterialName] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [bounds, setBounds] = useState(DEFAULT_FIT_BOUNDS);
  const [generations, setGenerations] = useState(200);

  const onDone = useCallback(
    (r: JobResult) => {
      if (r.kind !== 'fit') return;
      s.set({ fitResult: r.result });
      toast.success(
        `Fit done: DATA FIT ${r.result.dataFit.toFixed(4)}, ${r.result.misclassified.length} of ${r.result.points.length} misclassified.`,
      );
    },
    [s],
  );
  const job = useJob(onDone);

  const rows = s.fitRows;
  const setRows = (r: TestRow[]) => s.set({ fitRows: r, fitResult: null });
  const nGood = rows.filter((r) => r.score >= 0.5).length;
  const canFit = rows.length >= 3 && nGood >= 1;

  const addRow = () => {
    const name = newName.trim();
    const lib = solvents?.find(
      (x) => x.name.toLowerCase() === name.toLowerCase() || x.cas === name,
    );
    if (!lib) {
      setAddError(
        `"${name}" is not in the solvent library. Add it in the Library first, or import a CSV with δD/δP/δH.`,
      );
      return;
    }
    const score = Number(newScore);
    if (!(score >= 0 && score <= 1)) {
      setAddError('Score must be between 0 and 1.');
      return;
    }
    if (rows.some((r) => r.solventId === lib.id)) {
      setAddError(`${lib.name} is already in the list.`);
      return;
    }
    setAddError(null);
    setRows([...rows, { solventId: lib.id, name: lib.name, hsp: lib.hsp, score }]);
    setNewName('');
  };

  const importFile = async (file: File | undefined) => {
    if (!file || !solvents) return;
    try {
      const res = importTestsCSV(await readFileText(file), solvents);
      if (res.errors.length) {
        toast.error(
          `Import failed:\n${res.errors.slice(0, 6).join('\n')}${res.errors.length > 6 ? `\n…and ${res.errors.length - 6} more` : ''}`,
        );
        return;
      }
      setRows(res.rows);
      s.set({ fitName: file.name.replace(/\.csv$/i, '') });
      toast.success(`Imported ${res.rows.length} test results.`);
      res.warnings.forEach((w) => toast.warning(w));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runFit = () => {
    job.run({
      kind: 'fit',
      points: rows.map((r) => ({
        id: r.solventId ?? r.name,
        name: r.name,
        hsp: r.hsp,
        score: r.score,
      })),
      options: {
        objective: s.fitObjective,
        bounds: s.fitObjective === 'legacy' && !showAdvanced ? LEGACY_FIT_BOUNDS : bounds,
        seed: s.fitSeed,
        maxGenerations: generations,
      },
    });
  };

  // the amber banner under the header says that these data are synthetic
  const loadDemo = () =>
    s.set({ fitRows: sampleTestRows(), fitName: SAMPLE_LABEL, fitResult: null });

  const saveTestSet = async () => {
    const existing = testSets?.find((x) => x.name === s.fitName);
    await db.testSets.put({
      id: existing?.id ?? newId('t'),
      name: s.fitName,
      rows,
      updatedAt: Date.now(),
    });
    toast.success(`Test set "${s.fitName}" saved.`);
  };

  const fit = s.fitResult;
  const saveMaterial = async (andExplore: boolean) => {
    if (!fit) return;
    const name = materialName.trim() || `${s.fitName} (fit)`;
    const id = newId('m');
    await db.materials.put({
      id,
      name,
      hsp: fit.center,
      r0: fit.r0,
      source: `Fitted in HSP Solvent Optimizer from "${s.fitName}" (${fit.points.length} tests, ${fit.objective} objective)`,
      tags: ['fitted'],
      fit: {
        dataFit: fit.dataFit,
        nWrong: fit.misclassified.length,
        n: fit.points.length,
        objective: fit.objective,
        date: Date.now(),
      },
      updatedAt: Date.now(),
    });
    toast.success(`Saved material "${name}".`);
    if (andExplore) {
      s.set({ target: { kind: 'material', id } });
      navigate('explore');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Test data" className="chrome panel">
        <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span
              aria-hidden
              className="grid size-5 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
            >
              1
            </span>
            <span>
              <span className="sr-only">Step 1: </span>Test data
            </span>
          </h2>
          <Input
            aria-label="Test set name"
            className="h-8 w-56 text-sm"
            value={s.fitName}
            onChange={(e) => s.set({ fitName: e.target.value })}
          />
          <div className="ml-auto flex flex-wrap gap-1">
            {testSets && testSets.length > 0 ? (
              <NativeSelect
                aria-label="Load a saved test set"
                value=""
                onChange={(e) => {
                  const ts = testSets.find((x) => x.id === e.target.value);
                  if (ts) {
                    s.set({ fitRows: ts.rows, fitName: ts.name, fitResult: null });
                  }
                }}
              >
                <option value="">Load saved set…</option>
                {testSets.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.rows.length})
                  </option>
                ))}
              </NativeSelect>
            ) : null}
            <Button variant="outline" size="sm" onClick={loadDemo}>
              <FlaskConical className="size-4" aria-hidden /> Load demo data
            </Button>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" aria-hidden /> Import CSV
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={(e) => importFile(e.target.files?.[0])}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => downloadCSV('tests_template.csv', TEMPLATES['tests_template.csv'])}
            >
              <Download className="size-4" aria-hidden /> Template
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!rows.length}
              onClick={() => downloadCSV(`${s.fitName}.csv`, exportTestsCSV(rows))}
            >
              <Download className="size-4" aria-hidden /> Export
            </Button>
            <Button variant="ghost" size="sm" disabled={!rows.length} onClick={saveTestSet}>
              <Save className="size-4" aria-hidden /> Save set
            </Button>
            <Button variant="ghost" size="sm" disabled={!rows.length} onClick={() => setRows([])}>
              <Trash2 className="size-4" aria-hidden /> Clear
            </Button>
          </div>
        </header>
        {s.fitName === SAMPLE_LABEL ? (
          <p className="border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            Synthetic demonstration data: the scores come from a fictional sphere (18.0 / 9.0 / 7.0,
            R0 7.5). Not experimental results.
          </p>
        ) : null}
        <div className="flex flex-wrap items-end gap-2 border-b px-3 py-2">
          <div className="flex w-full flex-col gap-1 sm:w-72">
            <Label htmlFor="add-solvent" className="text-xs text-muted-foreground">
              Add a solvent (name or CAS from the Library)
            </Label>
            <Input
              id="add-solvent"
              list="solvent-names"
              className="h-8 text-sm"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addRow()}
              aria-invalid={addError ? true : undefined}
            />
            <datalist id="solvent-names">
              {solvents?.map((x) => (
                <option key={x.id} value={x.name} />
              ))}
            </datalist>
          </div>
          <NativeSelect
            label="Result"
            value={newScore}
            onChange={(e) => setNewScore(e.target.value)}
          >
            <option value="1">Dissolves (1)</option>
            <option value="0">Does not dissolve (0)</option>
            <option value="0.5">Partial / swells (0.5)</option>
          </NativeSelect>
          <Button size="sm" onClick={addRow} disabled={!newName.trim()}>
            <Plus className="size-4" aria-hidden /> Add
          </Button>
          {addError ? (
            <p role="alert" className="w-full text-xs text-destructive">
              {addError}
            </p>
          ) : null}
        </div>
        {rows.length === 0 ? (
          <EmptyState
            title="No test results yet"
            icon={<FlaskConical />}
            action={
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                <Button onClick={loadDemo}>Try it with demo data</Button>
                <Button variant="outline" onClick={() => fileRef.current?.click()}>
                  <Upload className="size-4" aria-hidden /> Choose a CSV file
                </Button>
              </div>
            }
          >
            Record which solvents dissolve your material and which do not. Add them one by one
            above, or import a CSV with the columns <code>solvent</code> and <code>score</code>.
          </EmptyState>
        ) : (
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-1.5 text-left font-medium">
                    Solvent
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    δD
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    δP
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    δH
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">
                    Score (0–1)
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.name}-${i}`} className="border-t border-border/50">
                    <td className="px-3 py-1">{r.name}</td>
                    {r.hsp.map((v, k) => (
                      <td key={k} className="px-2 py-1 text-right font-mono tabular-nums">
                        {v.toFixed(1)}
                      </td>
                    ))}
                    <td className="px-2 py-1">
                      <Input
                        aria-label={`Score for ${r.name}`}
                        className="h-7 w-20 font-mono text-sm"
                        inputMode="decimal"
                        defaultValue={r.score}
                        onBlur={(e) => {
                          const v = Number(e.target.value.replace(',', '.'));
                          if (v >= 0 && v <= 1)
                            setRows(rows.map((x, j) => (j === i ? { ...x, score: v } : x)));
                          else {
                            e.target.value = String(r.score);
                            toast.error('Score must be between 0 and 1.');
                          }
                        }}
                      />
                    </td>
                    <td className="px-2 py-1 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${r.name}`}
                        onClick={() => setRows(rows.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">
          {rows.length} tests · {nGood} good ·{' '}
          {rows.filter((r) => r.score > 0 && r.score < 1).length} partial ·{' '}
          {rows.filter((r) => r.score < 0.5).length} bad
        </p>
      </section>

      <section aria-label="Fit settings" className="chrome panel p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <span
            aria-hidden
            className="grid size-5 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
          >
            2
          </span>
          <span>
            <span className="sr-only">Step 2: </span>Fit
          </span>
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-80">
            <NativeSelect
              label="Objective"
              value={s.fitObjective}
              onChange={(e) =>
                s.set({ fitObjective: e.target.value as FitObjective, fitResult: null })
              }
            >
              <option value="desirability">Desirability, HSPiP-style DATA FIT (default)</option>
              <option value="legacy">Legacy v2.1: misclassified + 0.01·R0</option>
            </NativeSelect>
          </div>
          <NumberField
            className="w-24"
            label="Seed"
            value={s.fitSeed}
            min={0}
            max={1e9}
            step={1}
            onCommit={(v) => s.set({ fitSeed: Math.round(v) })}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
          >
            {showAdvanced ? 'Hide' : 'Show'} search bounds
          </Button>
          {job.running ? (
            <Button variant="destructive" size="sm" onClick={job.cancel}>
              <Square className="size-4" aria-hidden /> Cancel
            </Button>
          ) : (
            <Button size="sm" onClick={runFit} disabled={!canFit} data-testid="run-fit">
              <Play className="size-4" aria-hidden /> Fit sphere
            </Button>
          )}
        </div>
        {showAdvanced ? (
          <div className="mt-3 flex flex-wrap gap-3 rounded-md border p-2">
            {(['dD', 'dP', 'dH', 'r0'] as const).map((k) => (
              <div key={k} className="flex gap-1">
                <NumberField
                  className="w-20"
                  label={`${k === 'r0' ? 'R0' : 'δ' + k[1]} min`}
                  value={bounds[k][0]}
                  min={0}
                  max={100}
                  onCommit={(v) => setBounds({ ...bounds, [k]: [v, bounds[k][1]] })}
                />
                <NumberField
                  className="w-20"
                  label="max"
                  value={bounds[k][1]}
                  min={0}
                  max={100}
                  onCommit={(v) => setBounds({ ...bounds, [k]: [bounds[k][0], v] })}
                />
              </div>
            ))}
            <NumberField
              className="w-28"
              label="DE generations"
              value={generations}
              min={10}
              max={2000}
              step={10}
              onCommit={(v) => setGenerations(Math.round(v))}
            />
          </div>
        ) : null}
        {!canFit && rows.length > 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            A fit needs at least 3 tests and at least one good solvent.
          </p>
        ) : null}
        {job.running ? (
          <div className="mt-3 flex items-center gap-3" role="status" aria-live="polite">
            <progress
              className="h-2 w-64"
              value={job.progress?.done ?? 0}
              max={job.progress?.total ?? 1}
              aria-label="Fit progress"
            />
            <span className="text-xs text-muted-foreground">
              Generation {job.progress?.done ?? 0} / {job.progress?.total ?? '…'}
              {job.progress?.best !== undefined ? ` · best ${job.progress.best.toFixed(4)}` : ''}
            </span>
          </div>
        ) : null}
        {job.error ? (
          <Alert variant="destructive" className="mt-3">
            <AlertTitle>Fit failed</AlertTitle>
            <AlertDescription>{job.error}</AlertDescription>
          </Alert>
        ) : null}
      </section>

      {fit ? (
        <FitResults
          fit={fit}
          tokens={t}
          materialName={materialName}
          setMaterialName={setMaterialName}
          saveMaterial={saveMaterial}
          ms={job.ms}
        />
      ) : null}
    </div>
  );
}

function FitResults({
  fit,
  tokens,
  materialName,
  setMaterialName,
  saveMaterial,
  ms,
}: {
  fit: FitResult;
  tokens: ReturnType<typeof useChartTokens>;
  materialName: string;
  setMaterialName: (v: string) => void;
  saveMaterial: (andExplore: boolean) => void;
  ms: number | null;
}) {
  const s = useApp();
  const points: PointDatum[] = useMemo(
    () =>
      fit.points.map((p) => ({
        id: p.id ?? p.name,
        name: p.name,
        hsp: p.hsp,
        ra: p.ra,
        red: p.red,
        cls: scoreClass(p.score),
      })),
    [fit],
  );
  const ringIds = useMemo(() => fit.misclassified.map((p) => p.id ?? p.name), [fit]);
  const spheres = useMemo(
    () => [{ name: 'Fitted sphere', center: fit.center, r0: fit.r0, color: tokens.sphere }],
    [fit, tokens],
  );

  return (
    <section aria-label="Fit results" className="flex flex-col gap-4">
      <div className="panel p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <span
            aria-hidden
            className="grid size-5 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
          >
            3
          </span>
          <span>
            <span className="sr-only">Step 3: </span>Result
          </span>
        </h2>
        <dl
          className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7"
          data-testid="fit-summary"
        >
          {[
            ['δD', fit.center[0].toFixed(2)],
            ['δP', fit.center[1].toFixed(2)],
            ['δH', fit.center[2].toFixed(2)],
            ['R0', fit.r0.toFixed(2)],
            ['DATA FIT', fit.dataFit.toFixed(4)],
            ['Misclassified', `${fit.misclassified.length} / ${fit.points.length}`],
            ['Accuracy', `${(fit.accuracy * 100).toFixed(1)} %`],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-mono text-lg tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">
          Objective:{' '}
          {fit.objective === 'desirability'
            ? 'desirability (1 − DATA FIT'
            : 'legacy (misclassified + 0.01·R0'}{' '}
          = {fit.objectiveValue.toFixed(6)}) · {fit.evaluations.toLocaleString()} evaluations
          {ms ? ` · ${(ms / 1000).toFixed(2)} s` : ''} · centre and R0 in MPa½ · seed {s.fitSeed}
        </p>
        <div className="chrome mt-3 flex flex-wrap items-end gap-2">
          <div className="flex w-64 flex-col gap-1">
            <Label htmlFor="mat-name" className="text-xs text-muted-foreground">
              Material name
            </Label>
            <Input
              id="mat-name"
              className="h-8 text-sm"
              placeholder={`${s.fitName} (fit)`}
              value={materialName}
              onChange={(e) => setMaterialName(e.target.value)}
            />
          </div>
          <Button size="sm" onClick={() => saveMaterial(false)}>
            <Save className="size-4" aria-hidden /> Save as material
          </Button>
          <Button size="sm" variant="outline" onClick={() => saveMaterial(true)}>
            Save and explore
          </Button>
        </div>
      </div>
      <div className="grid gap-4">
        <HansenQuad
          height="clamp(30rem, calc(100dvh - 8rem), 44rem)"
          title="Fitted sphere vs test data"
          subtitle="Squares mark misclassified solvents"
          filename="fit_sphere"
          points={points}
          spheres={spheres}
          scaled={s.scaledView}
          colorBy="class"
          classLabels={SCORE_LABEL}
          ringIds={ringIds}
          ringLabel="Misclassified"
          sphereOpacity={s.sphereOpacity}
          showLabels={false}
          hoveredId={s.hoveredId}
          selectedId={null}
          tokens={tokens}
          publication={s.publication}
          onHover={s.setHovered}
        />
        <ChartCard
          bodyClassName="h-[20rem]"
          icon={<Activity />}
          title="Convergence"
          subtitle="Best value per generation"
          filename="fit_convergence"
        >
          {(onGd) => (
            <ConvergenceChart
              trace={fit.trace}
              yLabel={fit.objective === 'desirability' ? 'DATA FIT' : 'Misclassified + 0.01·R0'}
              tokens={tokens}
              publication={s.publication}
              onGraphDiv={onGd}
            />
          )}
        </ChartCard>
      </div>
      <FitPointTable fit={fit} />
    </section>
  );
}

function FitPointTable({ fit }: { fit: FitResult }) {
  const [all, setAll] = useState(false);
  const rows = (all ? fit.points : fit.misclassified).slice().sort((a, b) => a.red - b.red);
  const exportCsv = () =>
    downloadCSV(
      'fit_points.csv',
      toCSV(
        ['solvent', 'score', 'dD', 'dP', 'dH', 'Ra', 'RED', 'desirability', 'misclassified'],
        fit.points.map((p) => [
          p.name,
          p.score,
          p.hsp[0],
          p.hsp[1],
          p.hsp[2],
          p.ra,
          p.red,
          p.desirability,
          p.misclassified,
        ]),
      ),
    );
  return (
    <section aria-label="Misclassified solvents" className="panel">
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <h2 className="text-sm font-semibold">
          {all ? 'All tested solvents' : `Misclassified solvents (${fit.misclassified.length})`}
        </h2>
        <Button variant="ghost" size="sm" onClick={() => setAll((v) => !v)}>
          {all ? 'Show misclassified only' : 'Show all'}
        </Button>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={exportCsv}>
          <Download className="size-4" aria-hidden /> CSV
        </Button>
      </header>
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          None: every good solvent lies inside the sphere and every bad one outside.
        </p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">
                  Solvent
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Score
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Ra
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  RED
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Desirability Aᵢ
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id ?? p.name} className="border-t border-border/50">
                  <td className="px-3 py-1">{p.name}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{p.score}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{p.ra.toFixed(2)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">
                    {p.red.toFixed(3)}
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">
                    {p.desirability.toFixed(4)}
                  </td>
                  <td className="px-2 py-1 text-xs">
                    {p.misclassified
                      ? p.score >= 0.5
                        ? 'Good solvent outside sphere'
                        : 'Bad solvent inside sphere'
                      : 'Correct'}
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
