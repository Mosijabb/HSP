import { useState } from 'react';
import { HSP_MAX } from '@/core';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FLAG_DEFINITIONS } from '@/lib/defaultData';
import { flagLabel } from '@/lib/flags';
import type { SolventRecord } from '@/lib/types';
import { DESCRIPTOR_RANGES } from '@/lib/validate';

type NumKey =
  | 'molarVolume'
  | 'boilingPoint'
  | 'vaporPressure'
  | 'density'
  | 'viscosity'
  | 'surfaceTension'
  | 'evaporationRate'
  | 'thermalExpansion'
  | 'nfpaHealth'
  | 'cost';

const OPTIONAL_FIELDS: { key: NumKey; label: string; unit: string }[] = [
  { key: 'molarVolume', label: 'Molar volume', unit: 'cm³/mol' },
  { key: 'boilingPoint', label: 'Boiling point', unit: '°C' },
  { key: 'vaporPressure', label: 'Vapour pressure', unit: 'kPa' },
  { key: 'density', label: 'Density', unit: 'g/cm³' },
  { key: 'viscosity', label: 'Viscosity', unit: 'mPa·s' },
  { key: 'surfaceTension', label: 'Surface tension', unit: 'mN/m' },
  { key: 'evaporationRate', label: 'Evap. rate (n-BuAc = 1)', unit: '–' },
  { key: 'thermalExpansion', label: 'Expansion coeff. α', unit: '1/K' },
  { key: 'nfpaHealth', label: 'NFPA health', unit: '0–4' },
  { key: 'cost', label: 'Relative cost', unit: 'per volume' },
];
/** Ranges are shared with CSV and project-file validation (src/lib/validate.ts). */
const OPTIONAL = OPTIONAL_FIELDS.map((o) => ({ ...o, ...DESCRIPTOR_RANGES[o.key] }));

interface Props {
  initial: SolventRecord;
  existingNames: string[];
  onSave: (s: SolventRecord) => void;
  onCancel: () => void;
}

/** Add/edit form for a solvent, with inline validation (no modal). */
export function SolventForm({ initial, existingNames, onSave, onCancel }: Props) {
  const [name, setName] = useState(initial.name);
  const [cas, setCas] = useState(initial.cas ?? '');
  const [hsp, setHsp] = useState(initial.hsp.map(String));
  const [opt, setOpt] = useState<Record<NumKey, string>>(
    () =>
      Object.fromEntries(
        OPTIONAL.map((o) => [o.key, initial[o.key] === undefined ? '' : String(initial[o.key])]),
      ) as Record<NumKey, string>,
  );
  const [flags, setFlags] = useState<string[]>(initial.flags);
  const [customFlag, setCustomFlag] = useState('');
  const [tags, setTags] = useState(initial.tags.join(', '));
  const [source, setSource] = useState(initial.source ?? '');
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Name is required.';
    else if (existingNames.some((n) => n.toLowerCase() === name.trim().toLowerCase()))
      e.name = 'Another solvent already has this name.';
    if (cas.trim() && !/^\d{2,7}-\d{2}-\d$/.test(cas.trim()))
      e.cas = 'Use the CAS format 1234-56-7.';
    const h = hsp.map((v) => Number(v.replace(',', '.')));
    h.forEach((v, k) => {
      if (!Number.isFinite(v) || v < 0 || v > HSP_MAX) e[`hsp${k}`] = `0–${HSP_MAX} MPa½`;
    });
    const parsed: Partial<Record<NumKey, number>> = {};
    for (const o of OPTIONAL) {
      const raw = opt[o.key].trim();
      if (!raw) continue;
      const v = Number(raw.replace(',', '.'));
      if (
        !Number.isFinite(v) ||
        (o.min !== undefined && v < o.min) ||
        (o.max !== undefined && v > o.max)
      )
        e[o.key] = `${o.min}–${o.max}`;
      else parsed[o.key] = v;
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    const rec: SolventRecord = {
      id: initial.id,
      name: name.trim(),
      hsp: [h[0]!, h[1]!, h[2]!],
      flags,
      tags: tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      favorite: initial.favorite,
      isDefault: initial.isDefault,
      updatedAt: Date.now(),
      ...(initial.crossChecked !== undefined ? { crossChecked: initial.crossChecked } : {}),
      ...(initial.class ? { class: initial.class } : {}),
      ...(cas.trim() ? { cas: cas.trim() } : {}),
      ...(source.trim() ? { source: source.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...parsed,
    };
    onSave(rec);
  };

  const err = (k: string) =>
    errors[k] ? (
      <span role="alert" className="text-xs text-destructive">
        {errors[k]}
      </span>
    ) : null;
  const field = (id: string, label: string, el: React.ReactNode, k = id) => (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {el}
      {err(k)}
    </div>
  );

  return (
    <form
      className="flex flex-col gap-3 panel p-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
      aria-label={initial.name ? `Edit ${initial.name}` : 'New solvent'}
    >
      <h3 className="text-sm font-semibold">
        {initial.name ? `Edit ${initial.name}` : 'New solvent'}
      </h3>
      {initial.isDefault ? (
        <p className="text-xs text-muted-foreground">
          This is a default-database row. Your edits are kept until you reset the library to
          defaults. Changing δD, δP or δH clears its cross-checked mark.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        {field(
          'sf-name',
          'Name *',
          <Input
            id="sf-name"
            className="h-8"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />,
          'name',
        )}
        {field(
          'sf-cas',
          'CAS',
          <Input
            id="sf-cas"
            className="h-8 font-mono"
            value={cas}
            onChange={(e) => setCas(e.target.value)}
          />,
          'cas',
        )}
        {(['δD', 'δP', 'δH'] as const).map((l, k) =>
          field(
            `sf-h${k}`,
            `${l} (MPa½) *`,
            <Input
              id={`sf-h${k}`}
              className="h-8 font-mono"
              inputMode="decimal"
              value={hsp[k]}
              onChange={(e) => setHsp(hsp.map((v, j) => (j === k ? e.target.value : v)))}
            />,
            `hsp${k}`,
          ),
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">
          Optional properties (shown only when filled in)
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-5">
          {OPTIONAL.map((o) =>
            field(
              `sf-${o.key}`,
              `${o.label} (${o.unit})`,
              <Input
                id={`sf-${o.key}`}
                className="h-8 font-mono"
                inputMode="decimal"
                value={opt[o.key]}
                onChange={(e) => setOpt({ ...opt, [o.key]: e.target.value })}
              />,
              o.key,
            ),
          )}
        </div>
      </details>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-xs text-muted-foreground">Hazard / compliance flags</legend>
        {[...new Set([...Object.keys(FLAG_DEFINITIONS), ...flags])].map((f) => (
          <label
            key={f}
            className="flex h-8 items-center gap-1.5 text-sm"
            title={FLAG_DEFINITIONS[f] ?? 'Custom flag'}
          >
            <Checkbox
              checked={flags.includes(f)}
              onCheckedChange={(v) =>
                setFlags(v === true ? [...flags, f] : flags.filter((x) => x !== f))
              }
            />
            {flagLabel(f)}
          </label>
        ))}
        <span className="flex items-center gap-1">
          <Input
            aria-label="Custom flag"
            placeholder="custom flag"
            className="h-8 w-32 text-sm"
            value={customFlag}
            onChange={(e) => setCustomFlag(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!customFlag.trim()}
            onClick={() => {
              const f = customFlag.trim().toLowerCase().replace(/\s+/g, '-');
              if (!flags.includes(f)) setFlags([...flags, f]);
              setCustomFlag('');
            }}
          >
            Add
          </Button>
        </span>
      </fieldset>
      <div className="grid gap-3 md:grid-cols-2">
        {field(
          'sf-tags',
          'Tags (comma-separated)',
          <Input
            id="sf-tags"
            className="h-8"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />,
        )}
        {field(
          'sf-source',
          'Source',
          <Input
            id="sf-source"
            className="h-8"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />,
        )}
      </div>
      {field(
        'sf-notes',
        'Notes',
        <Textarea
          id="sf-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />,
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm">
          Save
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
