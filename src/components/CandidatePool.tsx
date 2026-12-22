import { useMemo, useState } from 'react';
import { countSets, raSquared, type HSP } from '@/core';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/NumberField';
import { flagLabel, flagMatches } from '@/lib/flags';
import type { SolventRecord } from '@/lib/types';

interface Props {
  solvents: SolventRecord[];
  selected: string[];
  onChange: (ids: string[]) => void;
  target: HSP;
  counts: number[];
}

/** Rough worst-case throughput of the exact solver (sets/s) in a browser worker, for the estimate. */
const SETS_PER_SECOND: Record<number, number> = { 1: 1e5, 2: 4e4, 3: 4.5e4, 4: 3e4 };

/** Candidate pool picker (spec §3.5: "user-selected candidate pool"). */
export function CandidatePool({ solvents, selected, onChange, target, counts }: Props) {
  const [q, setQ] = useState('');
  const [closestN, setClosestN] = useState(30);
  const sel = useMemo(() => new Set(selected), [selected]);
  const byDistance = useMemo(
    () => solvents.slice().sort((a, b) => raSquared(a.hsp, target) - raSquared(b.hsp, target)),
    [solvents, target],
  );
  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return byDistance.filter(
      (x) =>
        !s ||
        x.name.toLowerCase().includes(s) ||
        (x.cas ?? '').includes(s) ||
        x.tags.some((t) => t.toLowerCase().includes(s)) ||
        x.flags.some((f) => flagMatches(f, s)),
    );
  }, [byDistance, q]);
  const n = selected.filter((id) => solvents.some((s) => s.id === id)).length;
  const sets = countSets(n, counts);
  const seconds = counts.reduce(
    (acc, k) => acc + countSets(n, [k]) / (SETS_PER_SECOND[k] ?? 3e4),
    0,
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <NumberField
          className="w-24"
          label="How many"
          value={closestN}
          min={1}
          max={500}
          step={1}
          onCommit={(v) => setClosestN(Math.round(v))}
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => onChange(byDistance.slice(0, closestN).map((s) => s.id))}
        >
          Select closest {closestN}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => onChange(solvents.filter((s) => s.favorite).map((s) => s.id))}
        >
          Favourites
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onChange(solvents.map((s) => s.id))}>
          All
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onChange([])}>
          None
        </Button>
      </div>
      <Input
        aria-label="Filter candidate solvents"
        placeholder="Filter by name, CAS, tag or flag…"
        className="h-8 text-sm"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ul
        className="max-h-72 overflow-auto rounded-md border p-1 text-sm"
        aria-label="Candidate solvents (sorted by distance to the target)"
      >
        {visible.map((s) => (
          <li key={s.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-accent">
              <Checkbox
                checked={sel.has(s.id)}
                onCheckedChange={(v) =>
                  onChange(v === true ? [...selected, s.id] : selected.filter((x) => x !== s.id))
                }
              />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                Ra {Math.sqrt(raSquared(s.hsp, target)).toFixed(1)}
              </span>
              {s.flags.length ? (
                <span
                  className="w-10 shrink-0 text-right text-[11px] text-muted-foreground"
                  title={s.flags.map(flagLabel).join(', ')}
                >
                  {s.flags.length} flag{s.flags.length > 1 ? 's' : ''}
                </span>
              ) : (
                <span aria-hidden className="w-10 shrink-0" />
              )}
            </label>
          </li>
        ))}
      </ul>
      <p className={sets > 3e6 ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
        {n} selected · {sets.toLocaleString()} sets to solve exactly
        {sets > 0 ? ` · ≈ ${seconds < 1 ? '< 1' : Math.round(seconds)} s` : ''}
        {sets > 3e6 ? ': very large. Narrow the pool or drop the 4-component option.' : ''}
      </p>
    </div>
  );
}
