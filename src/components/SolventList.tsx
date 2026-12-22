/**
 * Compact solvent list beside the Hansen space (the HSPiP-style left column): solvents by
 * RED with their δD, δP, δH, a rule where the sphere boundary (RED = 1) falls, and the
 * selected solvent's details underneath. Hover and selection are linked to every chart.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDownAZ, ArrowDownWideNarrow, Search, Star } from 'lucide-react';
import type { REDClass } from '@/core';
import type { GroupStyle } from '@/charts/HansenSpace3D';
import { cn } from '@/lib/utils';
import type { RankingRow } from './RankingTable';

interface Props {
  rows: RankingRow[];
  groups?: GroupStyle[];
  hoveredId: string | null;
  selectedId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  /** Shown under the list when a solvent is selected. */
  details?: ReactNode;
  className?: string;
}

function Mark({ cls, color }: { cls: REDClass; color?: string }) {
  const c = color ?? `var(--red-${cls})`;
  if (cls === 'borderline')
    return (
      <svg viewBox="0 0 10 10" className="size-2.5 shrink-0" aria-hidden>
        <path d="M5 0.5L9.5 5L5 9.5L0.5 5Z" fill={c} />
      </svg>
    );
  return (
    <svg viewBox="0 0 10 10" className="size-2.5 shrink-0" aria-hidden>
      {cls === 'poor' ? (
        <circle cx="5" cy="5" r="3.4" fill="none" stroke={c} strokeWidth="1.4" />
      ) : (
        <circle cx="5" cy="5" r="4.2" fill={c} />
      )}
    </svg>
  );
}

export function SolventList({
  rows,
  groups,
  hoveredId,
  selectedId,
  onHover,
  onSelect,
  details,
  className,
}: Props) {
  const [query, setQuery] = useState('');
  const [byName, setByName] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows.slice();
    return out.sort((a, b) =>
      byName ? a.name.localeCompare(b.name) : (a.red ?? a.ra) - (b.red ?? b.ra),
    );
  }, [rows, query, byName]);
  // index of the first solvent outside the sphere, for the boundary rule
  const boundary = byName ? -1 : visible.findIndex((r) => (r.red ?? 0) >= 1);
  const inside = rows.filter((r) => (r.red ?? Infinity) < 1).length;

  // keep a solvent picked in a chart in view
  useEffect(() => {
    if (!selectedId) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-id]') ?? []),
    ];
    const i = all.indexOf(e.currentTarget);
    const next = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      next.focus();
      onHover(next.dataset.id ?? null);
    }
  };

  return (
    <section
      aria-label="Solvents by RED"
      className={cn('panel flex min-h-0 flex-col overflow-hidden', className)}
    >
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="text-[13px] font-semibold tracking-tight">Solvents</h2>
          <p className="text-[11.5px] text-muted-foreground">
            <span className="readout text-foreground">{inside}</span> inside ·{' '}
            <span className="readout">{rows.length}</span> total
          </p>
        </div>
        <button
          type="button"
          onClick={() => setByName((v) => !v)}
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          title={byName ? 'Sort by RED' : 'Sort by name'}
        >
          {byName ? (
            <ArrowDownAZ className="size-3.5" aria-hidden />
          ) : (
            <ArrowDownWideNarrow className="size-3.5" aria-hidden />
          )}
          {byName ? 'Name' : 'RED'}
        </button>
      </header>
      <div className="relative border-b px-2 py-1.5">
        <Search
          className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a solvent"
          aria-label="Find a solvent"
          className="h-7 w-full rounded-md bg-muted/70 pr-2 pl-7 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div
        aria-hidden
        className="grid grid-cols-[minmax(0,1fr)_repeat(3,1.9rem)_2.2rem] gap-x-1 border-b bg-muted/40 px-3 py-1 font-mono text-[10px] tracking-wide text-muted-foreground uppercase"
      >
        <span>Solvent</span>
        <span className="text-right font-sans text-[11px] normal-case">δD</span>
        <span className="text-right font-sans text-[11px] normal-case">δP</span>
        <span className="text-right font-sans text-[11px] normal-case">δH</span>
        <span className="text-right">RED</span>
      </div>
      <ul
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto py-0.5"
        onPointerLeave={() => onHover(null)}
      >
        {visible.length === 0 ? (
          <li className="px-3 py-6 text-center text-xs text-muted-foreground">
            No solvent matches “{query}”.
          </li>
        ) : null}
        {visible.map((r, i) => {
          const sel = r.id === selectedId;
          const hov = r.id === hoveredId;
          const color = groups?.find((g) => g.key === r.group)?.color;
          return (
            <li key={r.id}>
              {i === boundary && i > 0 ? (
                <div
                  className="flex items-center gap-2 px-3 py-1 font-mono text-[10px] tracking-wide text-primary"
                  aria-hidden
                >
                  <span className="h-px flex-1 bg-primary/40" />
                  sphere boundary · RED 1
                  <span className="h-px flex-1 bg-primary/40" />
                </div>
              ) : null}
              <button
                type="button"
                data-id={r.id}
                aria-pressed={sel}
                aria-label={`${r.name}, RED ${r.red?.toFixed(2) ?? '–'}`}
                onPointerEnter={() => onHover(r.id)}
                onFocus={() => onHover(r.id)}
                onClick={() => onSelect(r.id)}
                onKeyDown={onKey}
                className={cn(
                  'relative grid w-full grid-cols-[minmax(0,1fr)_repeat(3,1.9rem)_2.2rem] items-center gap-x-1 px-3 py-[3px] text-left text-[12.5px] outline-none',
                  'focus-visible:bg-accent',
                  hov && 'bg-muted',
                  sel && 'bg-accent text-accent-foreground',
                )}
              >
                {sel ? (
                  <span
                    aria-hidden
                    className="absolute inset-y-0.5 left-0 w-0.5 rounded-r bg-primary"
                  />
                ) : null}
                <span className="flex min-w-0 items-center gap-2" title={r.name}>
                  <Mark cls={color ? 'good' : (r.cls ?? 'poor')} {...(color ? { color } : {})} />
                  <span className={cn('truncate', r.cls === 'good' && 'font-medium')}>
                    {r.name}
                  </span>
                  {r.favorite ? (
                    <Star className="size-3 shrink-0 fill-current text-amber-500" aria-hidden />
                  ) : null}
                </span>
                {r.hsp.map((v, k) => (
                  <span key={k} className="readout text-right text-[11.5px] text-muted-foreground">
                    {v.toFixed(1)}
                  </span>
                ))}
                <span
                  className={cn(
                    'readout text-right text-[11.5px]',
                    (r.red ?? 2) < 1 ? 'font-semibold' : 'text-muted-foreground',
                  )}
                >
                  {r.red?.toFixed(2) ?? '–'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {details ? (
        <aside
          aria-label="Solvent details"
          className="max-h-[55%] shrink-0 overflow-y-auto border-t bg-card px-3 py-3"
        >
          {details}
        </aside>
      ) : null}
    </section>
  );
}
