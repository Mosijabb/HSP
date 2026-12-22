/**
 * Library: CRUD for solvents (tags, favourites, flags), materials and immiscible pairs;
 * CSV import/export with templates; reset to the default database (spec §4, §6.4).
 */
import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Target,
  Telescope,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { HSP_MAX } from '@/core';
import { EmptyState } from '@/components/ChartCard';
import { FlagBadge } from '@/components/FlagBadge';
import { NumberField } from '@/components/NumberField';
import { NativeSelect } from '@/components/NativeSelect';
import { SolventForm } from '@/components/SolventForm';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMaterials, useSolvents } from '@/hooks/useData';
import {
  exportMaterialsCSV,
  exportSolventsCSV,
  importMaterialsCSV,
  importSolventsCSV,
  mergeImportedSolvents,
  TEMPLATES,
} from '@/lib/csv';
import {
  db,
  deleteSolvents,
  newId,
  resetSolventsToDefaults,
  restoreSolvents,
  saveSolvent,
  setFavorite,
} from '@/lib/db';
import { flagMatches } from '@/lib/flags';
import { downloadCSV, readFileText } from '@/lib/download';
import { navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import type { MaterialRecord, SolventRecord } from '@/lib/types';
import { useApp } from '@/store/app';

export function LibraryPage() {
  return (
    <Tabs defaultValue="solvents" className="flex flex-col gap-3">
      <TabsList>
        <TabsTrigger value="solvents">Solvents</TabsTrigger>
        <TabsTrigger value="materials">Materials</TabsTrigger>
        <TabsTrigger value="pairs">Immiscible pairs</TabsTrigger>
      </TabsList>
      <TabsContent value="solvents">
        <SolventsTab />
      </TabsContent>
      <TabsContent value="materials">
        <MaterialsTab />
      </TabsContent>
      <TabsContent value="pairs">
        <PairsTab />
      </TabsContent>
    </Tabs>
  );
}

const blankSolvent = (): SolventRecord => ({
  id: newId('u'),
  name: '',
  hsp: [17, 8, 9],
  flags: [],
  tags: [],
  favorite: false,
  isDefault: false,
  updatedAt: Date.now(),
});

function SolventsTab() {
  const solvents = useSolvents();
  const fileRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<
    'all' | 'favorites' | 'custom' | 'modified' | 'unchecked' | 'flagged'
  >('all');
  const [editing, setEditing] = useState<SolventRecord | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [keepCustom, setKeepCustom] = useState(true);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (solvents ?? []).filter((x) => {
      if (
        s &&
        !(
          x.name.toLowerCase().includes(s) ||
          (x.cas ?? '').includes(s) ||
          x.tags.some((t) => t.toLowerCase().includes(s)) ||
          x.flags.some((f) => flagMatches(f, s))
        )
      )
        return false;
      if (filter === 'favorites') return x.favorite;
      if (filter === 'custom') return !x.isDefault;
      if (filter === 'modified') return !!x.modified;
      if (filter === 'unchecked') return x.isDefault && !x.crossChecked;
      if (filter === 'flagged') return x.flags.length > 0;
      return true;
    });
  }, [solvents, q, filter]);

  if (!solvents) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const unchecked = solvents.filter((x) => x.isDefault && !x.crossChecked).length;

  /** Deletes at once and offers undo, which also brings back the immiscible pairs. */
  const remove = async (ids: string[], what: string) => {
    const deleted = await deleteSolvents(ids);
    setSelected((sel) => sel.filter((id) => !ids.includes(id)));
    toast.success(`Deleted ${what}.`, {
      action: { label: 'Undo', onClick: () => void restoreSolvents(deleted) },
    });
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const res = importSolventsCSV(await readFileText(file), () => newId('u'));
      if (res.errors.length) {
        toast.error(
          `Import failed (nothing imported):\n${res.errors.slice(0, 6).join('\n')}${res.errors.length > 6 ? `\n…and ${res.errors.length - 6} more` : ''}`,
        );
        return;
      }
      const { records: recs, replaced } = mergeImportedSolvents(
        solvents,
        res.rows,
        res.columns ?? [],
      );
      await db.solvents.bulkPut(recs);
      toast.success(`Imported ${recs.length} solvents (${replaced} updated by name).`);
      res.warnings.forEach((w) => toast.warning(w));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Alert className="border-amber-300/70 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100 [&_[data-slot=alert-description]]:text-amber-900 dark:[&_[data-slot=alert-description]]:text-amber-200/90">
        <TriangleAlert aria-hidden />
        <AlertTitle>Verify values against the primary source before publication use</AlertTitle>
        <AlertDescription className="text-xs">
          <p>
            Parameters are Hansen (2007) handbook values where available. {unchecked} default rows
            rest on a single source and are marked “Single source”. Hazard flags are indicative:
            always consult the current ECHA C&amp;L Inventory and the supplier SDS.
          </p>
        </AlertDescription>
      </Alert>
      <div className="chrome flex flex-wrap items-end gap-2">
        <Input
          aria-label="Search solvents"
          placeholder="Search name, CAS, tag or flag…"
          className="h-8 w-full bg-card sm:w-64"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <NativeSelect
          aria-label="Filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
        >
          <option value="all">All ({solvents.length})</option>
          <option value="favorites">Favourites</option>
          <option value="custom">Added by me</option>
          <option value="modified">Edited defaults</option>
          <option value="unchecked">Not cross-checked</option>
          <option value="flagged">Flagged</option>
        </NativeSelect>
        <Button size="sm" onClick={() => setEditing(blankSolvent())}>
          <Plus className="size-4" aria-hidden /> Add solvent
        </Button>
        <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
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
          size="sm"
          variant="ghost"
          onClick={() => downloadCSV('solvents.csv', exportSolventsCSV(visible))}
        >
          <Download className="size-4" aria-hidden /> Export{' '}
          {visible.length === solvents.length ? 'all' : `${visible.length} shown`}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => downloadCSV('solvents_template.csv', TEMPLATES['solvents_template.csv'])}
        >
          <Download className="size-4" aria-hidden /> Template
        </Button>
        {selected.length ? (
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              remove(selected, `${selected.length} solvent${selected.length > 1 ? 's' : ''}`)
            }
          >
            <Trash2 className="size-4" aria-hidden /> Delete {selected.length}
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {confirmReset ? (
            <>
              <label className="flex items-center gap-1.5 text-xs">
                <Checkbox checked={keepCustom} onCheckedChange={(v) => setKeepCustom(v === true)} />{' '}
                keep my added solvents
              </label>
              <Button
                size="sm"
                variant="destructive"
                onClick={async () => {
                  await resetSolventsToDefaults(keepCustom);
                  setConfirmReset(false);
                  toast.success('Solvent library reset to the default database.');
                }}
              >
                Confirm reset
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setConfirmReset(true)}>
              <RotateCcw className="size-4" aria-hidden /> Reset to defaults
            </Button>
          )}
        </div>
      </div>
      {editing ? (
        <SolventForm
          initial={editing}
          existingNames={solvents.filter((s) => s.id !== editing.id).map((s) => s.name)}
          onSave={async (s) => {
            await saveSolvent(s);
            toast.success(`Saved ${s.name}.`);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      <div className="max-h-[max(26rem,calc(100dvh-19rem))] overflow-auto panel">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground shadow-[0_1px_0_var(--border)]">
            <tr>
              <th scope="col" className="w-8 px-2 py-1.5">
                <span className="sr-only">Select</span>
              </th>
              <th scope="col" className="w-8 px-1 py-1.5">
                <span className="sr-only">Favourite</span>
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Solvent
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                CAS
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
              <th scope="col" className="px-2 py-1.5 text-right font-medium whitespace-nowrap">
                <abbr title="Molar volume, cm³/mol" className="no-underline">
                  V<sub>m</sub>
                </abbr>
              </th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium whitespace-nowrap">
                <abbr title="Boiling point, °C" className="no-underline">
                  bp °C
                </abbr>
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Flags and tags
              </th>
              <th scope="col" className="px-2 py-1.5 text-left font-medium">
                Data
              </th>
              <th scope="col" className="px-2 py-1.5">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((s) => (
              <tr key={s.id} className="border-t border-border/50 hover:bg-accent/40">
                <td className="px-2 py-1">
                  <Checkbox
                    aria-label={`Select ${s.name}`}
                    checked={selected.includes(s.id)}
                    onCheckedChange={(v) =>
                      setSelected(
                        v === true ? [...selected, s.id] : selected.filter((x) => x !== s.id),
                      )
                    }
                  />
                </td>
                <td className="px-1 py-1">
                  <button
                    type="button"
                    className="rounded p-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    aria-label={s.favorite ? `Unfavourite ${s.name}` : `Favourite ${s.name}`}
                    aria-pressed={s.favorite}
                    onClick={() => void setFavorite(s.id, !s.favorite)}
                  >
                    <Star
                      className={cn(
                        'size-4',
                        s.favorite ? 'fill-current text-amber-500' : 'text-muted-foreground',
                      )}
                      aria-hidden
                    />
                  </button>
                </td>
                <td className="max-w-56 truncate px-2 py-1">{s.name}</td>
                <td className="px-2 py-1 font-mono text-xs whitespace-nowrap">{s.cas ?? '—'}</td>
                {s.hsp.map((v, k) => (
                  <td key={k} className="px-2 py-1 text-right font-mono tabular-nums">
                    {v.toFixed(1)}
                  </td>
                ))}
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {s.molarVolume?.toFixed(1) ?? '—'}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {s.boilingPoint?.toFixed(0) ?? '—'}
                </td>
                <td className="px-2 py-1">
                  <div className="flex gap-1 xl:flex-wrap">
                    {s.flags.map((f) => (
                      <FlagBadge key={f} flag={f} />
                    ))}
                    {s.tags.map((t) => (
                      <Badge
                        key={t}
                        variant="secondary"
                        className="px-1.5 py-0 text-[11px] font-normal"
                      >
                        #{t}
                      </Badge>
                    ))}
                  </div>
                </td>
                <td className="px-2 py-1 text-xs whitespace-nowrap">
                  {!s.isDefault ? (
                    'Added by you'
                  ) : s.modified ? (
                    'Edited'
                  ) : s.crossChecked ? (
                    <span className="text-muted-foreground">✓ Checked</span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-400">⚠ Single source</span>
                  )}
                </td>
                <td className="px-2 py-1 text-right whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${s.name}`}
                    onClick={() => setEditing(s)}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${s.name}`}
                    onClick={() => remove([s.id], s.name)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No solvents match. Clear the search or add one.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function MaterialsTab() {
  const materials = useMaterials();
  const set = useApp((s) => s.set);
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<MaterialRecord | null>(null);
  if (!materials) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const res = importMaterialsCSV(await readFileText(file), () => newId('m'));
      if (res.errors.length) {
        toast.error(`Import failed (nothing imported):\n${res.errors.slice(0, 6).join('\n')}`);
        return;
      }
      await db.materials.bulkPut(res.rows);
      toast.success(`Imported ${res.rows.length} materials.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        A material (polymer, solute, coating) is a solubility sphere: its centre δD, δP, δH and its
        radius R0. Record where each one comes from.
      </p>
      <div className="chrome flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() =>
            setDraft({
              id: newId('m'),
              name: '',
              hsp: [18, 9, 7],
              r0: 7,
              tags: [],
              updatedAt: Date.now(),
            })
          }
        >
          <Plus className="size-4" aria-hidden /> Add material
        </Button>
        <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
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
          size="sm"
          variant="ghost"
          disabled={!materials.length}
          onClick={() => downloadCSV('materials.csv', exportMaterialsCSV(materials))}
        >
          <Download className="size-4" aria-hidden /> Export CSV
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => downloadCSV('materials_template.csv', TEMPLATES['materials_template.csv'])}
        >
          <Download className="size-4" aria-hidden /> Template
        </Button>
      </div>
      {draft ? (
        <MaterialForm draft={draft} existing={materials} onDone={() => setDraft(null)} />
      ) : null}
      {materials.length === 0 && !draft ? (
        <div className="panel">
          <EmptyState
            title="No materials yet"
            icon={<Target />}
            action={
              <Button className="mt-1" variant="outline" onClick={() => navigate('fit')}>
                Fit a sphere from solvent tests
              </Button>
            }
          >
            Enter published values by hand, import a CSV, or fit a sphere to your own tests. Saved
            materials can be compared in Explore and used as targets in Optimize.
          </EmptyState>
        </div>
      ) : (
        <div className="overflow-auto panel">
          <table className="w-full text-sm">
            <thead className="bg-card text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  Material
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
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  R0
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  Source / fit
                </th>
                <th scope="col" className="px-2 py-1.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {materials.map((m) => (
                <tr key={m.id} className="border-t border-border/50">
                  <td className="px-2 py-1">{m.name}</td>
                  {m.hsp.map((v, k) => (
                    <td key={k} className="px-2 py-1 text-right font-mono tabular-nums">
                      {v.toFixed(2)}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{m.r0.toFixed(2)}</td>
                  <td className="max-w-80 px-2 py-1 text-xs text-muted-foreground">
                    {m.source ?? '—'}
                    {m.fit
                      ? ` · DATA FIT ${m.fit.dataFit.toFixed(3)}, ${m.fit.nWrong}/${m.fit.n} wrong`
                      : ''}
                  </td>
                  <td className="px-2 py-1 text-right whitespace-nowrap">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Explore ${m.name}`}
                      onClick={() => {
                        set({ target: { kind: 'material', id: m.id } });
                        navigate('explore');
                      }}
                    >
                      <Telescope className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${m.name}`}
                      onClick={() => setDraft(m)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${m.name}`}
                      onClick={async () => {
                        await db.materials.delete(m.id);
                        toast.success(`Deleted ${m.name}.`, {
                          action: { label: 'Undo', onClick: () => void db.materials.put(m) },
                        });
                      }}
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
    </div>
  );
}

function MaterialForm({
  draft,
  existing,
  onDone,
}: {
  draft: MaterialRecord;
  existing: MaterialRecord[];
  onDone: () => void;
}) {
  const [m, setM] = useState(draft);
  const dup = existing.some(
    (x) => x.id !== m.id && x.name.trim().toLowerCase() === m.name.trim().toLowerCase(),
  );
  const invalid = !m.name.trim() || dup;
  return (
    <form
      className="flex flex-col gap-3 panel p-4"
      aria-label="Material"
      onSubmit={async (e) => {
        e.preventDefault();
        if (invalid) return;
        await db.materials.put({ ...m, name: m.name.trim(), updatedAt: Date.now() });
        toast.success(`Saved ${m.name.trim()}.`);
        onDone();
      }}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex w-56 flex-col gap-1">
          <Label htmlFor="mf-name" className="text-xs text-muted-foreground">
            Name *
          </Label>
          <Input
            id="mf-name"
            className="h-8"
            value={m.name}
            onChange={(e) => setM({ ...m, name: e.target.value })}
            autoFocus
          />
          {dup ? (
            <span role="alert" className="text-xs text-destructive">
              A material with this name exists.
            </span>
          ) : null}
        </div>
        {(['δD', 'δP', 'δH'] as const).map((l, k) => (
          <NumberField
            key={l}
            className="w-24"
            label={l}
            unit="MPa½"
            min={0}
            max={HSP_MAX}
            value={m.hsp[k]!}
            onCommit={(v) => {
              const hsp = [...m.hsp] as [number, number, number];
              hsp[k] = v;
              setM({ ...m, hsp });
            }}
          />
        ))}
        <NumberField
          className="w-24"
          label="R0"
          unit="MPa½"
          gt={0}
          max={HSP_MAX}
          value={m.r0}
          onCommit={(v) => setM({ ...m, r0: v })}
        />
        <div className="flex min-w-64 flex-1 flex-col gap-1">
          <Label htmlFor="mf-src" className="text-xs text-muted-foreground">
            Source note
          </Label>
          <Input
            id="mf-src"
            className="h-8"
            value={m.source ?? ''}
            onChange={(e) => setM({ ...m, source: e.target.value })}
            placeholder="e.g. Hansen (2007), Table A.2; or own fit"
          />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={invalid}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function PairsTab() {
  const pairs = useLiveQuery(() => db.immisciblePairs.toArray(), []);
  const solvents = useSolvents();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  if (!pairs || !solvents) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const name = (id: string) => solvents.find((s) => s.id === id)?.name ?? id;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Experimental (legacy v2.1): solvent pairs that are known to be immiscible. The Optimize page
        can skip blends that contain one of these pairs. The list starts with the 24 v2.1 pairs, and
        you can edit it.
      </p>
      <div className="chrome flex flex-wrap items-end gap-2">
        {[
          [a, setA, 'Solvent A'],
          [b, setB, 'Solvent B'],
        ].map(([v, setV, label]) => (
          <NativeSelect
            key={label as string}
            label={label as string}
            value={v as string}
            onChange={(e) => (setV as (x: string) => void)(e.target.value)}
          >
            <option value="">Choose…</option>
            {solvents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        ))}
        <Button
          size="sm"
          disabled={!a || !b || a === b}
          onClick={async () => {
            await db.immisciblePairs.put({ id: newId('imm'), a, b });
            setA('');
            setB('');
          }}
        >
          <Plus className="size-4" aria-hidden /> Add pair
        </Button>
      </div>
      <ul className="panel max-w-3xl divide-y">
        {pairs.map((p) => (
          <li key={p.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span className="flex-1">
              {name(p.a)} ⟷ {name(p.b)}
            </span>
            {p.note ? <span className="text-xs text-muted-foreground">{p.note}</span> : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove pair ${name(p.a)} and ${name(p.b)}`}
              onClick={() => db.immisciblePairs.delete(p.id)}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </li>
        ))}
        {pairs.length === 0 ? (
          <li className="p-4 text-center text-sm text-muted-foreground">No pairs.</li>
        ) : null}
      </ul>
    </div>
  );
}
