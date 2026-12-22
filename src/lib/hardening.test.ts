/**
 * Audit 2026-12-07: robustness of untrusted input (CSV files, project files, persisted UI
 * state). Each test pins a bug that was found and fixed.
 */
import { describe, expect, it } from 'vitest';
import {
  importMaterialsCSV,
  importSolventsCSV,
  importTestsCSV,
  MAX_WARNINGS,
  mergeImportedSolvents,
} from './csv';
import { defaultSolvents } from './defaultData';
import { parseProject } from './project';
import type { SolventRecord } from './types';
import { DESCRIPTOR_RANGES } from './validate';
import { DEFAULT_OPTIMIZE, DEFAULT_MANUAL, mergePersistedUi, useApp } from '@/store/app';
import { sanitizeOptimize, sanitizeUiState } from '@/store/sanitize';

let n = 0;
const makeId = () => `h:${++n}`;
const lib = defaultSolvents();

describe('CSV import: prototype keys are not table entries', () => {
  it('rejects scores such as "constructor" or "__proto__" instead of storing a function', () => {
    for (const bad of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const res = importTestsCSV(`solvent,score\nAcetone,${bad}\n`, lib);
      expect(res.rows).toEqual([]);
      expect(res.errors.join()).toMatch(/must be 0–1 or good\/bad/);
    }
    const ok = importTestsCSV('solvent,score\nAcetone,good\n', lib);
    expect(ok.rows[0]!.score).toBe(1);
    expect(typeof ok.rows[0]!.score).toBe('number');
  });

  it('does not map a "constructor" header to a function-valued column name', () => {
    const res = importSolventsCSV('name,dD,dP,dH,constructor\nX,15,5,5,1\n', makeId);
    expect(res.errors).toEqual([]);
    expect(res.columns).toContain('constructor');
    expect(res.columns!.every((c) => typeof c === 'string')).toBe(true);
  });
});

describe('CSV import: descriptor ranges match the solvent form', () => {
  it('rejects impossible densities, molar volumes and negative viscosities', () => {
    for (const [col, v] of [
      ['density', '-1'],
      ['density', '0'],
      ['molarVolume', '0'],
      ['viscosity', '-3'],
      ['boilingPoint', '9999'],
    ] as const) {
      const res = importSolventsCSV(`name,dD,dP,dH,${col}\nX,15,5,5,${v}\n`, makeId);
      expect(res.rows, `${col}=${v}`).toEqual([]);
      expect(res.errors.join()).toMatch(new RegExp(`Row 2: ${col}`));
    }
    const ok = importSolventsCSV('name,dD,dP,dH,density,bp\nX,15,5,5,0.79,-10\n', makeId);
    expect(ok.errors).toEqual([]);
    expect(ok.rows[0]).toMatchObject({ density: 0.79, boilingPoint: -10 });
  });

  it('every default solvent satisfies the shared ranges', () => {
    for (const s of lib) {
      for (const [k, r] of Object.entries(DESCRIPTOR_RANGES)) {
        const v = (s as unknown as Record<string, number | undefined>)[k];
        if (v === undefined) continue;
        expect(v, `${s.name}.${k}`).toBeGreaterThanOrEqual(r.min);
        expect(v, `${s.name}.${k}`).toBeLessThanOrEqual(r.max);
      }
    }
  });
});

describe('CSV import: merging into the library', () => {
  const flagged = lib.find((s) => s.flags.length > 0)!;

  it('keeps hazard flags and tags when the file has no flags/tags column', () => {
    const existing: SolventRecord[] = [{ ...flagged, tags: ['mine'], favorite: true }];
    const res = importSolventsCSV(`name,dD,dP,dH\n"${flagged.name}",15,5,5\n`, makeId);
    const { records, replaced } = mergeImportedSolvents(existing, res.rows, res.columns!);
    expect(replaced).toBe(1);
    expect(records[0]).toMatchObject({
      id: flagged.id,
      hsp: [15, 5, 5],
      flags: flagged.flags,
      tags: ['mine'],
      favorite: true,
      isDefault: true,
      modified: true,
    });
  });

  it('replaces flags and tags when the file has those columns', () => {
    const existing: SolventRecord[] = [{ ...flagged, tags: ['mine'] }];
    const res = importSolventsCSV(
      `name,dD,dP,dH,flags,tags\n"${flagged.name}",15,5,5,flammable,new\n`,
      makeId,
    );
    const { records } = mergeImportedSolvents(existing, res.rows, res.columns!);
    expect(records[0]!.flags).toEqual(['flammable']);
    expect(records[0]!.tags).toEqual(['new']);
  });

  it('clears the cross-checked mark only when the HSP values change', () => {
    const checked = lib.find((s) => s.crossChecked)!;
    const merged = (hsp: readonly number[]) => {
      const res = importSolventsCSV(`name,dD,dP,dH\n"${checked.name}",${hsp.join(',')}\n`, makeId);
      return mergeImportedSolvents([checked], res.rows, res.columns!).records[0]!;
    };
    expect(merged(checked.hsp).crossChecked).toBe(true);
    expect(merged([1, 2, 3]).crossChecked).toBe(false);
  });

  it('adds unmatched rows unchanged', () => {
    const res = importSolventsCSV('name,dD,dP,dH\nBrand new,15,5,5\n', makeId);
    const { records, replaced } = mergeImportedSolvents(lib, res.rows, res.columns!);
    expect(replaced).toBe(0);
    expect(records[0]).toEqual(res.rows[0]);
  });
});

describe('CSV import: warnings are capped', () => {
  it('summarises long warning lists in one line', () => {
    const body = Array.from({ length: 50 }, () => 'Dup,15,5,5').join('\n');
    const res = importSolventsCSV(`name,dD,dP,dH\n${body}\n`, makeId);
    expect(res.warnings).toHaveLength(MAX_WARNINGS + 1);
    expect(res.warnings.at(-1)).toMatch(/and 29 more warnings/);
    expect(importMaterialsCSV('name,dD,dP,dH,R0\nA,15,5,5,4\n', makeId).warnings).toEqual([]);
  });
});

describe('project files: every record is type-checked', () => {
  const base = {
    format: 'hsp-solvent-optimizer-project',
    schemaVersion: 1,
    solvents: [],
    materials: [],
    testSets: [],
    immisciblePairs: [],
  };
  const sol = { id: 's', name: 'S', hsp: [15, 5, 5], flags: [], tags: [] };
  const parse = (o: object) => () => parseProject(JSON.stringify({ ...base, ...o }));

  it('rejects wrongly typed solvent fields', () => {
    expect(parse({ solvents: [{ ...sol, flags: 'cmr' }] })).toThrow(/Solvent #1.*flags/);
    expect(parse({ solvents: [{ ...sol, tags: [1] }] })).toThrow(/tags/);
    expect(parse({ solvents: [{ ...sol, density: -1 }] })).toThrow(/density/);
    expect(parse({ solvents: [{ ...sol, density: '0.8' }] })).toThrow(/density must be a number/);
    expect(parse({ solvents: [{ ...sol, favorite: 'yes' }] })).toThrow(/favorite/);
    expect(parse({ solvents: [{ ...sol, notes: 5 }] })).toThrow(/notes/);
    expect(parse({ solvents: [null] })).toThrow(/Solvent #1/);
  });

  it('rejects a non-numeric or infinite R0', () => {
    const m = { id: 'm', name: 'M', hsp: [15, 5, 5] };
    expect(parse({ materials: [{ ...m, r0: '5' }] })).toThrow(/Material #1.*R0/);
    // 1e999 parses to Infinity in JSON.
    expect(() =>
      parseProject(
        JSON.stringify({ ...base, materials: [{ ...m, r0: 5 }] }).replace('"r0":5', '"r0":1e999'),
      ),
    ).toThrow(/R0/);
  });

  it('rejects test rows with string scores, null rows and missing names', () => {
    const t = (rows: unknown[]) => ({ testSets: [{ id: 't', name: 'T', rows }] });
    expect(parse(t([{ name: 'a', hsp: [1, 2, 3], score: '0.5' }]))).toThrow(/row 1/);
    expect(parse(t([null]))).toThrow(/row 1/);
    expect(parse(t([{ hsp: [1, 2, 3], score: 1 }]))).toThrow(/row 1/);
    expect(parse(t([{ name: 'a', hsp: [1, 2, 3], score: 1 }]))).not.toThrow();
  });

  it('rejects malformed immiscible pairs', () => {
    expect(parse({ immisciblePairs: [{ a: 'x', b: 'y' }] })).toThrow(/Immiscible pair #1/);
    expect(parse({ immisciblePairs: [{ id: 'p', a: 'x', b: 'y' }] })).not.toThrow();
  });

  it('fills defaults for optional bookkeeping fields', () => {
    const p = parseProject(
      JSON.stringify({ ...base, solvents: [{ id: 's', name: 'S', hsp: [1, 2, 3] }] }),
    );
    expect(p.solvents[0]).toMatchObject({ flags: [], tags: [], favorite: false, isDefault: false });
    expect(typeof p.solvents[0]!.updatedAt).toBe('number');
  });
});

describe('UI state from project files and localStorage', () => {
  it('drops a manual target without a valid HSP (it used to crash Explore on every load)', () => {
    const { patch, dropped } = sanitizeUiState(
      { manual: { name: 'x', hsp: 'oops', r0: 5 }, target: { kind: 'material' } },
      DEFAULT_OPTIMIZE,
    );
    expect(patch).toEqual({});
    expect(dropped.sort()).toEqual(['manual', 'target']);
  });

  it('keeps valid fields and ignores unknown or disallowed keys', () => {
    const manual = { name: 'PMMA', hsp: [18.6, 10.5, 7.5], r0: 8.6 };
    const { patch, dropped } = sanitizeUiState(
      { manual, colorBy: 'red', theme: 'dark', evil: 1, ['__proto__']: { polluted: true } },
      DEFAULT_OPTIMIZE,
      ['manual', 'colorBy'],
    );
    expect(patch).toEqual({ manual, colorBy: 'red' });
    expect(dropped).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('merges optimizer settings field by field', () => {
    const opt = sanitizeOptimize(
      { counts: 'all', topN: 10, minFraction: 0.9, maxFraction: 0.1, sort: 'evil', maxBp: null },
      DEFAULT_OPTIMIZE,
    );
    expect(opt.counts).toEqual(DEFAULT_OPTIMIZE.counts);
    expect(opt.topN).toBe(10);
    expect(opt.sort).toBe(DEFAULT_OPTIMIZE.sort);
    expect(opt.maxBp).toBeNull();
    expect([opt.minFraction, opt.maxFraction]).toEqual([0, 1]);
  });

  it('keeps only well-formed fit rows', () => {
    const good = { name: 'a', hsp: [1, 2, 3], score: 1 };
    const { patch, dropped } = sanitizeUiState(
      { fitRows: [good, { name: 'b', hsp: [1, 2], score: 1 }, { name: 'c', hsp: [1, 2, 3] }] },
      DEFAULT_OPTIMIZE,
    );
    expect(patch.fitRows).toEqual([good]);
    expect(dropped).toEqual(['fitRows']);
  });

  it('the persisted-store merge ignores corrupt localStorage values', () => {
    const merge = mergePersistedUi;
    const current = useApp.getState();
    const merged = merge(
      { manual: null, opt: { counts: [9] }, theme: 'dark', borderlineBand: -1 },
      current,
    );
    expect(merged.manual).toEqual(DEFAULT_MANUAL);
    expect(merged.opt.counts).toEqual(DEFAULT_OPTIMIZE.counts);
    expect(merged.theme).toBe('dark');
    expect(merged.borderlineBand).toBe(current.borderlineBand);
    expect(merge(undefined, current)).toEqual(current);
  });
});
