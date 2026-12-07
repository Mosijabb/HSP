/**
 * Sortable, filterable solvent ranking table (spec §5.3). Hovering a row highlights the
 * point in every plot; clicking selects it (same as clicking the point). It also serves as
 * the text equivalent of the charts.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Download, Star } from 'lucide-react';
import type { HSP, REDClass } from '@/core';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { RED_LABEL } from '@/charts/colors';
import { toCSV } from '@/lib/csv';
import { downloadCSV } from '@/lib/download';
import { cn } from '@/lib/utils';

export interface RankingRow {
  id: string;
  name: string;
  hsp: HSP;
  ra: number;
  red?: number;
  cls?: REDClass;
  bp?: number;
  flags: string[];
  favorite?: boolean;
  /** Compare mode: per-material RED values. */
  compare?: { name: string; red: number }[];
  group?: string;
}

type Key = 'name' | 'dD' | 'dP' | 'dH' | 'ra' | 'red' | 'bp';

const COLS: { key: Key; label: string; numeric: boolean }[] = [
  { key: 'name', label: 'Solvent', numeric: false },
  { key: 'dD', label: 'δD', numeric: true },
  { key: 'dP', label: 'δP', numeric: true },
  { key: 'dH', label: 'δH', numeric: true },
  { key: 'ra', label: 'Ra', numeric: true },
  { key: 'red', label: 'RED', numeric: true },
  { key: 'bp', label: 'bp (°C)', numeric: true },
];

const val = (r: RankingRow, k: Key): number | string | undefined =>
  k === 'name'
    ? r.name.toLowerCase()
    : k === 'dD'
      ? r.hsp[0]
      : k === 'dP'
        ? r.hsp[1]
        : k === 'dH'
          ? r.hsp[2]
          : k === 'bp'
            ? r.bp
            : r[k];

const CLASS_DOT: Record<REDClass, string> = {
  good: 'bg-red-good',
  borderline: 'bg-red-borderline',
  poor: 'bg-red-poor',
};

interface Props {
  rows: RankingRow[];
  hoveredId: string | null;
  selectedId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  targetName: string;
  compareNames?: string[];
}

export function RankingTable({
  rows,
  hoveredId,
  selectedId,
  onHover,
  onSelect,
  targetName,
  compareNames,
}: Props) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: 'ra', dir: 1 });
  const [query, setQuery] = useState('');
  const [hideFlagged, setHideFlagged] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter(
        (r) =>
          (!q || r.name.toLowerCase().includes(q) || r.flags.some((f) => f.includes(q))) &&
          (!hideFlagged || r.flags.length === 0) &&
          (!favOnly || r.favorite),
      )
      .sort((a, b) => {
        const x = val(a, sort.key);
        const y = val(b, sort.key);
        if (x === undefined && y === undefined) return 0;
        if (x === undefined) return 1;
        if (y === undefined) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
  }, [rows, sort, query, hideFlagged, favOnly]);

  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const el = e.currentTarget;
      const next = (
        e.key === 'ArrowDown' ? el.nextElementSibling : el.previousElementSibling
      ) as HTMLElement | null;
      next?.focus();
    }
  };

  const exportCsv = () => {
    const header = [
      'solvent',
      'dD',
      'dP',
      'dH',
      'Ra',
      'RED',
      'class',
      'bp_C',
      'flags',
      ...(compareNames ?? []).map((n) => `RED_${n}`),
    ];
    downloadCSV(
      `ranking_${targetName.replace(/\W+/g, '_')}.csv`,
      toCSV(
        header,
        visible.map((r) => [
          r.name,
          r.hsp[0],
          r.hsp[1],
          r.hsp[2],
          r.ra,
          r.red,
          r.cls,
          r.bp,
          r.flags.join(';'),
          ...(r.compare ?? []).map((c) => c.red),
        ]),
      ),
    );
  };

  return (
    <section
      aria-label="Solvent ranking"
      className="flex min-h-0 flex-col rounded-lg border bg-card"
    >
      <div className="flex flex-wrap items-center gap-3 border-b px-3 py-2 chrome">
        <h2 className="text-sm font-semibold">Ranking — {targetName}</h2>
        <span className="text-xs text-muted-foreground">
          {visible.length} of {rows.length}
        </span>
        <Input
          aria-label="Filter solvents by name or flag"
          placeholder="Filter by name or flag…"
          className="h-8 w-48 text-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex items-center gap-2 text-xs">
          <Checkbox checked={hideFlagged} onCheckedChange={(v) => setHideFlagged(v === true)} />{' '}
          Hide flagged
        </label>
        <label className="flex items-center gap-2 text-xs">
          <Checkbox checked={favOnly} onCheckedChange={(v) => setFavOnly(v === true)} /> Favourites
          only
        </label>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={exportCsv}>
          <Download className="size-4" aria-hidden /> CSV
        </Button>
      </div>
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full border-collapse text-sm" aria-rowcount={visible.length}>
          <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
            <tr>
              <th scope="col" className="w-8 px-2 py-1.5">
                <span className="sr-only">Class</span>
              </th>
              {COLS.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={
                    sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'
                  }
                  className={cn(
                    'px-2 py-1.5 font-medium text-muted-foreground',
                    c.numeric ? 'text-right' : 'text-left',
                  )}
                >
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() =>
                      setSort((s) => ({
                        key: c.key,
                        dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : 1,
                      }))
                    }
                  >
                    {c.label}
                    {sort.key === c.key ? (
                      sort.dir === 1 ? (
                        <ArrowUp className="size-3" aria-hidden />
                      ) : (
                        <ArrowDown className="size-3" aria-hidden />
                      )
                    ) : null}
                  </button>
                </th>
              ))}
              {(compareNames ?? []).map((n) => (
                <th
                  key={n}
                  scope="col"
                  className="px-2 py-1.5 text-right font-medium text-muted-foreground"
                >
                  RED {n}
                </th>
              ))}
              <th scope="col" className="px-2 py-1.5 text-left font-medium text-muted-foreground">
                Flags
              </th>
            </tr>
          </thead>
          <tbody ref={bodyRef} onMouseLeave={() => onHover(null)}>
            {visible.map((r) => (
              <tr
                key={r.id}
                tabIndex={0}
                aria-selected={selectedId === r.id}
                data-solvent-id={r.id}
                onMouseEnter={() => onHover(r.id)}
                onFocus={() => onHover(r.id)}
                onClick={() => onSelect(r.id)}
                onKeyDown={(e) => onKey(e, r.id)}
                className={cn(
                  'cursor-pointer border-b border-border/50 outline-none focus-visible:bg-accent',
                  hoveredId === r.id && 'bg-accent/70',
                  selectedId === r.id && 'bg-primary/10 font-medium',
                )}
              >
                <td className="px-2 py-1">
                  {r.cls ? (
                    <span
                      title={RED_LABEL[r.cls]}
                      className={cn('inline-block size-2.5 rounded-full', CLASS_DOT[r.cls])}
                    >
                      <span className="sr-only">{RED_LABEL[r.cls]}</span>
                    </span>
                  ) : null}
                </td>
                <td className="max-w-56 truncate px-2 py-1">
                  {r.favorite ? (
                    <Star
                      className="mr-1 inline size-3 fill-current text-amber-500"
                      aria-label="Favourite"
                    />
                  ) : null}
                  {r.name}
                </td>
                {[r.hsp[0], r.hsp[1], r.hsp[2]].map((v, i) => (
                  <td key={i} className="px-2 py-1 text-right font-mono tabular-nums">
                    {v.toFixed(1)}
                  </td>
                ))}
                <td className="px-2 py-1 text-right font-mono tabular-nums">{r.ra.toFixed(2)}</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {r.red !== undefined ? r.red.toFixed(3) : '—'}
                </td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">
                  {r.bp !== undefined ? r.bp.toFixed(0) : '—'}
                </td>
                {(r.compare ?? []).map((c) => (
                  <td key={c.name} className="px-2 py-1 text-right font-mono tabular-nums">
                    {c.red.toFixed(3)}
                  </td>
                ))}
                <td className="px-2 py-1">
                  <div className="flex flex-wrap gap-1">
                    {r.flags.map((f) => (
                      <Badge
                        key={f}
                        variant="outline"
                        className="px-1 py-0 text-[10px] font-normal"
                      >
                        {f}
                      </Badge>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">
            No solvents match the filter.
          </p>
        ) : null}
      </div>
    </section>
  );
}
