/**
 * CSV import/export for solvents, materials and solvent test results (spec §4).
 * Parsing uses Papa Parse (RFC 4180 quoting). Every row is validated, and errors name the
 * row and column so they can be fixed in a spreadsheet.
 */
import Papa from 'papaparse';
import { HSP_MAX, type HSP } from '@/core';
import { carryCrossCheck } from './provenance';
import type { MaterialRecord, SolventRecord, TestRow } from './types';
import { descriptorError, lookup } from './validate';

export const MAX_CSV_BYTES = 5_000_000;

export interface ImportResult<T> {
  rows: T[];
  errors: string[];
  warnings: string[];
  /** Canonical column names found in the file's header. */
  columns?: string[];
}

/** At most this many warnings are listed; the rest are summarised in one line. */
export const MAX_WARNINGS = 20;

function capWarnings(warnings: string[]): string[] {
  if (warnings.length <= MAX_WARNINGS) return warnings;
  return [
    ...warnings.slice(0, MAX_WARNINGS),
    `…and ${warnings.length - MAX_WARNINGS} more warnings.`,
  ];
}

export const SOLVENT_COLUMNS = [
  'name',
  'cas',
  'dD',
  'dP',
  'dH',
  'molarVolume',
  'boilingPoint',
  'vaporPressure',
  'density',
  'viscosity',
  'surfaceTension',
  'flags',
  'tags',
  'source',
  'notes',
] as const;
export const MATERIAL_COLUMNS = ['name', 'dD', 'dP', 'dH', 'R0', 'source', 'notes'] as const;
export const TEST_COLUMNS = ['solvent', 'score', 'dD', 'dP', 'dH'] as const;

/** Header aliases accepted on import (case- and punctuation-insensitive). */
const ALIASES: Record<string, string> = {
  deltad: 'dD',
  dd: 'dD',
  δd: 'dD',
  deltap: 'dP',
  dp: 'dP',
  δp: 'dP',
  deltah: 'dH',
  dh: 'dH',
  δh: 'dH',
  r0: 'R0',
  ro: 'R0',
  radius: 'R0',
  molarvolume: 'molarVolume',
  mv: 'molarVolume',
  boilingpoint: 'boilingPoint',
  bp: 'boilingPoint',
  vaporpressure: 'vaporPressure',
  vapourpressure: 'vaporPressure',
  density: 'density',
  viscosity: 'viscosity',
  surfacetension: 'surfaceTension',
  name: 'name',
  solvent: 'solvent',
  cas: 'cas',
  score: 'score',
  result: 'score',
  flags: 'flags',
  tags: 'tags',
  source: 'source',
  notes: 'notes',
};

function canon(h: string): string {
  const k = h
    .trim()
    .toLowerCase()
    .replace(/[\s_\-.()/]|mpa|½|\^0\.5|°c|°/g, '');
  return lookup(ALIASES, k) ?? h.trim();
}

function parse(text: string): {
  data: Record<string, string>[];
  errors: string[];
  columns: string[];
} {
  if (new TextEncoder().encode(text).length > MAX_CSV_BYTES) {
    return { data: [], errors: [`File is larger than ${MAX_CSV_BYTES / 1e6} MB.`], columns: [] };
  }
  const body = text.replace(/^\uFEFF/, '');
  if (body.trim() === '') return { data: [], errors: [], columns: [] };
  const res = Papa.parse<Record<string, string>>(body, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: canon,
  });
  // A single-column file legitimately has no delimiter; Papa reports that as an error.
  const errors = res.errors
    .filter((e) => e.code !== 'UndetectableDelimiter')
    .map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`);
  return { data: res.data, errors, columns: res.meta.fields ?? [] };
}

function num(
  v: string | undefined,
  label: string,
  row: number,
  errors: string[],
  required: boolean,
): number | undefined {
  const s = (v ?? '').trim();
  if (s === '') {
    if (required) errors.push(`Row ${row}: ${label} is required.`);
    return undefined;
  }
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n)) {
    errors.push(`Row ${row}: ${label} "${s}" is not a number.`);
    return undefined;
  }
  return n;
}

function hspFrom(
  r: Record<string, string>,
  row: number,
  errors: string[],
  required = true,
): HSP | undefined {
  const d = num(r.dD, 'δD', row, errors, required);
  const p = num(r.dP, 'δP', row, errors, required);
  const h = num(r.dH, 'δH', row, errors, required);
  if (d === undefined || p === undefined || h === undefined) return undefined;
  for (const [v, l] of [
    [d, 'δD'],
    [p, 'δP'],
    [h, 'δH'],
  ] as const) {
    if (v < 0 || v > HSP_MAX) {
      errors.push(`Row ${row}: ${l} = ${v} is outside 0–${HSP_MAX} MPa½.`);
      return undefined;
    }
  }
  return [d, p, h];
}

const list = (v: string | undefined) =>
  (v ?? '')
    .split(/[;|]/)
    .map((x) => x.trim())
    .filter(Boolean);

function requireColumns(data: Record<string, string>[], cols: string[], errors: string[]): boolean {
  const have = new Set(Object.keys(data[0] ?? {}));
  const missing = cols.filter((c) => !have.has(c));
  if (missing.length) errors.push(`Missing required column(s): ${missing.join(', ')}.`);
  return missing.length === 0;
}

/** Parses a solvent CSV. Returned records have new ids and isDefault = false. */
export function importSolventsCSV(
  text: string,
  makeId: () => string,
  now = Date.now(),
): ImportResult<SolventRecord> {
  const { data, errors, columns } = parse(text);
  const warnings: string[] = [];
  if (errors.length || data.length === 0) {
    if (data.length === 0 && !errors.length) errors.push('The file has no data rows.');
    return { rows: [], errors, warnings, columns };
  }
  if (!requireColumns(data, ['name', 'dD', 'dP', 'dH'], errors))
    return { rows: [], errors, warnings, columns };
  const rows: SolventRecord[] = [];
  const seen = new Set<string>();
  data.forEach((r, i) => {
    const row = i + 2;
    const name = (r.name ?? '').trim();
    if (!name) {
      errors.push(`Row ${row}: name is required.`);
      return;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) warnings.push(`Row ${row}: duplicate name "${name}" in the file.`);
    seen.add(key);
    const hsp = hspFrom(r, row, errors);
    if (!hsp) return;
    const rec: SolventRecord = {
      id: makeId(),
      name,
      hsp,
      flags: list(r.flags),
      tags: list(r.tags),
      favorite: false,
      isDefault: false,
      updatedAt: now,
    };
    const cas = (r.cas ?? '').trim();
    if (cas) {
      if (!/^\d{2,7}-\d{2}-\d$/.test(cas))
        warnings.push(`Row ${row}: CAS "${cas}" does not look like a CAS number.`);
      rec.cas = cas;
    }
    for (const k of [
      'molarVolume',
      'boilingPoint',
      'vaporPressure',
      'density',
      'viscosity',
      'surfaceTension',
    ] as const) {
      const v = num(r[k], k, row, errors, false);
      if (v === undefined) continue;
      const bad = descriptorError(k, v);
      if (bad) errors.push(`Row ${row}: ${bad}`);
      else rec[k] = v;
    }
    if (r.source?.trim()) rec.source = r.source.trim();
    if (r.notes?.trim()) rec.notes = r.notes.trim();
    rows.push(rec);
  });
  return { rows: errors.length ? [] : rows, errors, warnings: capWarnings(warnings), columns };
}

/**
 * Merges imported solvents into the library. A row whose name matches an existing
 * solvent (case-insensitive) updates it in place: id, default status and favourite are
 * kept, and a default row is marked modified. Flags and tags are replaced only when the
 * file has that column, so re-importing a minimal `name,dD,dP,dH` file never strips hazard
 * flags (which the optimizer uses to exclude solvents).
 */
export function mergeImportedSolvents(
  existing: readonly SolventRecord[],
  imported: readonly SolventRecord[],
  columns: readonly string[],
): { records: SolventRecord[]; replaced: number } {
  const byName = new Map(existing.map((s) => [s.name.toLowerCase(), s]));
  const hasFlags = columns.includes('flags');
  const hasTags = columns.includes('tags');
  let replaced = 0;
  const records = imported.map((r) => {
    const ex = byName.get(r.name.toLowerCase());
    if (!ex) return r;
    replaced++;
    return carryCrossCheck(ex, {
      ...ex,
      ...r,
      id: ex.id,
      isDefault: ex.isDefault,
      modified: ex.isDefault ? true : ex.modified,
      favorite: ex.favorite,
      flags: hasFlags ? r.flags : ex.flags,
      tags: hasTags ? r.tags : ex.tags,
    });
  });
  return { records, replaced };
}

/** Parses a materials CSV (name, dD, dP, dH, R0[, source, notes]). */
export function importMaterialsCSV(
  text: string,
  makeId: () => string,
  now = Date.now(),
): ImportResult<MaterialRecord> {
  const { data, errors } = parse(text);
  const warnings: string[] = [];
  if (errors.length || data.length === 0) {
    if (data.length === 0 && !errors.length) errors.push('The file has no data rows.');
    return { rows: [], errors, warnings };
  }
  if (!requireColumns(data, ['name', 'dD', 'dP', 'dH', 'R0'], errors))
    return { rows: [], errors, warnings };
  const rows: MaterialRecord[] = [];
  data.forEach((r, i) => {
    const row = i + 2;
    const name = (r.name ?? '').trim();
    if (!name) {
      errors.push(`Row ${row}: name is required.`);
      return;
    }
    const hsp = hspFrom(r, row, errors);
    const r0 = num(r.R0, 'R0', row, errors, true);
    if (r0 !== undefined && !(r0 > 0)) errors.push(`Row ${row}: R0 must be > 0.`);
    if (!hsp || r0 === undefined || !(r0 > 0)) return;
    const rec: MaterialRecord = { id: makeId(), name, hsp, r0, tags: [], updatedAt: now };
    if (r.source?.trim()) rec.source = r.source.trim();
    if (r.notes?.trim()) rec.notes = r.notes.trim();
    rows.push(rec);
  });
  return { rows: errors.length ? [] : rows, errors, warnings: capWarnings(warnings) };
}

const SCORE_WORDS: Record<string, number> = {
  good: 1,
  yes: 1,
  y: 1,
  soluble: 1,
  dissolves: 1,
  '+': 1,
  true: 1,
  bad: 0,
  no: 0,
  n: 0,
  insoluble: 0,
  '-': 0,
  false: 0,
  partial: 0.5,
  swell: 0.5,
  swells: 0.5,
};

/**
 * Parses solvent test results: `solvent, score[, dD, dP, dH]`. The solvent is matched to
 * the library by name or CAS; explicit dD/dP/dH columns override the library values.
 * Scores: 0–1, or good/bad, yes/no, +/−, partial.
 */
export function importTestsCSV(
  text: string,
  library: readonly SolventRecord[],
): ImportResult<TestRow> {
  const { data, errors } = parse(text);
  const warnings: string[] = [];
  if (errors.length || data.length === 0) {
    if (data.length === 0 && !errors.length) errors.push('The file has no data rows.');
    return { rows: [], errors, warnings };
  }
  if (!requireColumns(data, ['solvent', 'score'], errors)) return { rows: [], errors, warnings };
  const byName = new Map(library.map((s) => [s.name.toLowerCase(), s]));
  const byCas = new Map(library.filter((s) => s.cas).map((s) => [s.cas!, s]));
  const rows: TestRow[] = [];
  data.forEach((r, i) => {
    const row = i + 2;
    const name = (r.solvent ?? '').trim();
    if (!name) {
      errors.push(`Row ${row}: solvent is required.`);
      return;
    }
    const sRaw = (r.score ?? '').trim().toLowerCase();
    let score: number | undefined = lookup(SCORE_WORDS, sRaw);
    if (score === undefined) {
      const n = Number(sRaw.replace(',', '.'));
      if (sRaw !== '' && Number.isFinite(n) && n >= 0 && n <= 1) score = n;
    }
    if (score === undefined) {
      errors.push(`Row ${row}: score "${r.score ?? ''}" must be 0–1 or good/bad.`);
      return;
    }
    const explicit = [r.dD, r.dP, r.dH].some((v) => (v ?? '').trim() !== '');
    const lib = byName.get(name.toLowerCase()) ?? byCas.get(name);
    let hsp: HSP | undefined;
    if (explicit) hsp = hspFrom(r, row, errors);
    else if (lib) hsp = lib.hsp;
    else {
      errors.push(`Row ${row}: "${name}" is not in the solvent library; add dD, dP, dH columns.`);
      return;
    }
    if (!hsp) return;
    const t: TestRow = { name: lib?.name ?? name, hsp, score };
    if (lib) t.solventId = lib.id;
    rows.push(t);
  });
  return { rows: errors.length ? [] : rows, errors, warnings: capWarnings(warnings) };
}

/**
 * Quotes a cell. Text that a spreadsheet would execute as a formula (leading = + - @ or a
 * control character) gets a leading apostrophe (OWASP CSV-injection guidance). Numbers are
 * written in full precision.
 */
export function csvCell(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) || s.startsWith("'") ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCSV(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [header.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}

export function exportSolventsCSV(solvents: readonly SolventRecord[]): string {
  return toCSV(
    SOLVENT_COLUMNS,
    solvents.map((s) => [
      s.name,
      s.cas,
      s.hsp[0],
      s.hsp[1],
      s.hsp[2],
      s.molarVolume,
      s.boilingPoint,
      s.vaporPressure,
      s.density,
      s.viscosity,
      s.surfaceTension,
      s.flags.join(';'),
      s.tags.join(';'),
      s.source,
      s.notes,
    ]),
  );
}

export function exportMaterialsCSV(materials: readonly MaterialRecord[]): string {
  return toCSV(
    MATERIAL_COLUMNS,
    materials.map((m) => [m.name, m.hsp[0], m.hsp[1], m.hsp[2], m.r0, m.source, m.notes]),
  );
}

export function exportTestsCSV(rows: readonly TestRow[]): string {
  return toCSV(
    TEST_COLUMNS,
    rows.map((r) => [r.name, r.score, r.hsp[0], r.hsp[1], r.hsp[2]]),
  );
}

/** Downloadable templates (spec §4). */
export const TEMPLATES = {
  'solvents_template.csv': toCSV(SOLVENT_COLUMNS, [
    [
      'Example solvent',
      '000-00-0',
      17.0,
      8.0,
      9.0,
      100,
      120,
      '',
      '',
      '',
      '',
      'flammable',
      'my-tag',
      'Your source',
      'Replace this row',
    ],
  ]),
  'materials_template.csv': toCSV(MATERIAL_COLUMNS, [
    ['Example polymer', 18.0, 9.0, 7.0, 7.5, 'Your source', ''],
  ]),
  'tests_template.csv': toCSV(TEST_COLUMNS, [
    ['Acetone', 1, '', '', ''],
    ['n-Hexane', 0, '', '', ''],
    ['My own solvent', 0.5, 17.2, 6.1, 8.0],
  ]),
} as const;
