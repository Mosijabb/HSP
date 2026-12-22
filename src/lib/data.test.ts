import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import raw from '@/data/solvents.json';
import { defaultSolvents, DEFAULT_DB_NOTICE, FLAG_DEFINITIONS } from './defaultData';
import {
  csvCell,
  exportMaterialsCSV,
  exportSolventsCSV,
  exportTestsCSV,
  importMaterialsCSV,
  importSolventsCSV,
  importTestsCSV,
  TEMPLATES,
} from './csv';
import {
  defaultImmisciblePairs,
  deleteSolvents,
  ensureSeeded,
  HspDatabase,
  resetSolventsToDefaults,
  restoreSolvents,
  saveSolvent,
  setFavorite,
} from './db';
import {
  parseProject,
  projectFileName,
  restoreWorkspace,
  saveProjectInBrowser,
  snapshotWorkspace,
} from './project';
import { sampleTestRows } from './sampleData';

let n = 0;
const makeId = () => `t:${++n}`;

describe('default solvent database (src/data/solvents.json)', () => {
  const sol = defaultSolvents();

  it('has ≥150 solvents and the verification notice', () => {
    expect(sol.length).toBeGreaterThanOrEqual(150);
    expect(DEFAULT_DB_NOTICE).toMatch(/MUST BE VERIFIED/);
  });

  it('has unique ids, names and CAS numbers; valid HSP; known flags; provenance', () => {
    const ids = new Set(sol.map((s) => s.id));
    const cas = new Set(sol.map((s) => s.cas));
    const names = new Set(sol.map((s) => s.name.toLowerCase()));
    expect(ids.size).toBe(sol.length);
    expect(cas.size).toBe(sol.length);
    expect(names.size).toBe(sol.length);
    for (const s of sol) {
      expect(s.cas).toMatch(/^\d{2,7}-\d{2}-\d$/);
      s.hsp.forEach((v) => {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(50);
      });
      for (const f of s.flags) expect(Object.keys(FLAG_DEFINITIONS)).toContain(f);
      expect(s.source).toBeTruthy();
      expect(typeof s.crossChecked).toBe('boolean');
      if (s.molarVolume !== undefined) expect(s.molarVolume).toBeGreaterThan(10);
    }
  });

  it('CAS check digits are valid', () => {
    for (const s of sol) {
      const digits = s.cas!.replaceAll('-', '');
      const check = Number(digits.at(-1));
      const body = digits.slice(0, -1).split('').reverse();
      const sum = body.reduce((a, d, i) => a + Number(d) * (i + 1), 0);
      expect(sum % 10, `${s.name} ${s.cas}`).toBe(check);
    }
  });

  it('agrees with the PA11 paper Table 1 for shared solvents (by CAS)', async () => {
    const pa11 = (await import('@/core/__fixtures__/pa11-jabbari-2019.json')).default
      .table1 as Record<string, { cas: string; hsp: number[] }>;
    const byCas = new Map(sol.map((s) => [s.cas, s]));
    let shared = 0;
    for (const v of Object.values(pa11)) {
      const s = byCas.get(v.cas.replace(',', ''));
      if (!s) continue;
      shared++;
      s.hsp.forEach((x, k) => expect(Math.abs(x - v.hsp[k]!)).toBeLessThanOrEqual(0.1));
    }
    expect(shared).toBeGreaterThan(15);
  });

  it('build statistics are recorded', () => {
    expect(raw.stats.A + raw.stats.B).toBe(sol.length);
    expect(sol.filter((s) => s.crossChecked).length).toBe(raw.stats.A);
  });
});

describe('CSV', () => {
  it('round-trips solvents including quotes, commas, newlines and flags', () => {
    const src = defaultSolvents().slice(0, 5);
    src[0]!.notes = 'A "quoted", multi\nline note';
    const back = importSolventsCSV(exportSolventsCSV(src), makeId);
    expect(back.errors).toEqual([]);
    expect(back.rows.map((r) => [r.name, r.cas, r.hsp, r.flags, r.notes])).toEqual(
      src.map((r) => [r.name, r.cas, r.hsp, r.flags, r.notes]),
    );
    expect(back.rows.every((r) => !r.isDefault)).toBe(true);
  });

  it('accepts header aliases and decimal commas; warns on odd CAS / duplicates', () => {
    const r = importSolventsCSV('name,x\nfoo,bar', makeId);
    expect(r.errors.join()).toMatch(/Missing required/);
    const ok = importSolventsCSV(
      'name,delta_D,δP,dH (MPa½),bp (°C),cas\nX,"17,5",8,9,100,12-34\nX,1,2,3,,',
      makeId,
    );
    expect(ok.errors).toEqual([]);
    expect(ok.rows[0]!.hsp).toEqual([17.5, 8, 9]);
    expect(ok.rows[0]!.boilingPoint).toBe(100);
    expect(ok.warnings.join(' ')).toMatch(/CAS/);
    expect(ok.warnings.join(' ')).toMatch(/duplicate/);
  });

  it('reports row-level errors and imports nothing on error', () => {
    const r = importSolventsCSV('name,dD,dP,dH\nA,1,2,abc\n,1,2,3\nB,1,2,200\nC,1,,3', makeId);
    expect(r.rows).toEqual([]);
    expect(r.errors.join('|')).toMatch(/Row 2: δH "abc" is not a number/);
    expect(r.errors.join('|')).toMatch(/Row 3: name is required/);
    expect(r.errors.join('|')).toMatch(/Row 4: δH = 200 is outside/);
    expect(r.errors.join('|')).toMatch(/Row 5: δP is required/);
    expect(importSolventsCSV('', makeId).errors.join()).toMatch(/no data/);
  });

  it('imports and exports materials', () => {
    const r = importMaterialsCSV(
      'name,dD,dP,dH,R0,source\nPMMA,18.6,10.5,7.5,8.6,Hansen 2007',
      makeId,
    );
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({
      name: 'PMMA',
      hsp: [18.6, 10.5, 7.5],
      r0: 8.6,
      source: 'Hansen 2007',
    });
    expect(importMaterialsCSV(exportMaterialsCSV(r.rows), makeId).rows[0]!.r0).toBe(8.6);
    expect(importMaterialsCSV('name,dD,dP,dH,R0\nX,1,2,3,0', makeId).errors.join()).toMatch(
      /R0 must be > 0/,
    );
    expect(importMaterialsCSV('name,dD,dP,dH\nX,1,2,3', makeId).errors.join()).toMatch(/R0/);
    expect(importMaterialsCSV('name,dD,dP,dH,R0\n,1,2,3,4', makeId).errors.join()).toMatch(
      /name is required/,
    );
  });

  it('imports test results matched to the library, with word scores and explicit HSP', () => {
    const lib = defaultSolvents();
    const r = importTestsCSV(
      'solvent,score,dD,dP,dH\nAcetone,good,,,\n67-64-1,0.5,,,\nn-hexane,no,,,\nMy solvent,1,17,6,8',
      lib,
    );
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.score)).toEqual([1, 0.5, 0, 1]);
    expect(r.rows[0]!.solventId).toBe('d:acetone');
    expect(r.rows[3]!.hsp).toEqual([17, 6, 8]);
    expect(r.rows[3]!.solventId).toBeUndefined();
    const bad = importTestsCSV('solvent,score\nUnknown,1\nAcetone,maybe\n,1', lib);
    expect(bad.errors.join('|')).toMatch(/not in the solvent library/);
    expect(bad.errors.join('|')).toMatch(/score "maybe"/);
    expect(bad.errors.join('|')).toMatch(/solvent is required/);
    expect(importTestsCSV(exportTestsCSV(r.rows), lib).rows).toHaveLength(4);
  });

  it('guards against spreadsheet formula injection and writes full precision', () => {
    for (const s of ['=1+1', '+cmd', '-x', '@SUM(A1)']) expect(csvCell(s)).toMatch(/^"'/);
    expect(csvCell(0.1 + 0.2)).toBe(String(0.1 + 0.2));
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
  });

  it('templates parse cleanly', () => {
    expect(importSolventsCSV(TEMPLATES['solvents_template.csv'], makeId).errors).toEqual([]);
    expect(importMaterialsCSV(TEMPLATES['materials_template.csv'], makeId).errors).toEqual([]);
    expect(importTestsCSV(TEMPLATES['tests_template.csv'], defaultSolvents()).errors).toEqual([]);
  });

  it('rejects oversize files', () => {
    expect(importSolventsCSV('x'.repeat(5_000_001), makeId).errors.join()).toMatch(/larger/);
  });
});

describe('IndexedDB persistence and projects', () => {
  let database: HspDatabase;
  beforeEach(async () => {
    database = new HspDatabase(`test-${Math.random()}`);
    await ensureSeeded(database);
  });

  it('seeds once with defaults and the 24 legacy immiscible pairs', async () => {
    const count = await database.solvents.count();
    expect(count).toBe(defaultSolvents().length);
    expect(defaultImmisciblePairs()).toHaveLength(24);
    await ensureSeeded(database);
    expect(await database.solvents.count()).toBe(count);
  });

  it('edits, deletes (cascading pairs) and resets to defaults', async () => {
    const acetone = (await database.solvents.get('d:acetone'))!;
    await saveSolvent({ ...acetone, hsp: [1, 1, 1], favorite: true, tags: ['x'] }, database);
    const edited = (await database.solvents.get('d:acetone'))!;
    expect(edited.modified).toBe(true);
    expect(edited.hsp).toEqual([1, 1, 1]);
    await saveSolvent({ ...acetone, id: 'u:mine', name: 'Mine', isDefault: false }, database);
    await deleteSolvents(['d:water'], database);
    expect(
      await database.immisciblePairs.filter((p) => p.a === 'd:water' || p.b === 'd:water').count(),
    ).toBe(0);
    await resetSolventsToDefaults(true, database);
    expect((await database.solvents.get('d:acetone'))!.hsp).toEqual([15.5, 10.4, 7.0]);
    expect(await database.solvents.get('d:water')).toBeDefined();
    expect(await database.solvents.get('u:mine')).toBeDefined();
    await resetSolventsToDefaults(false, database);
    expect(await database.solvents.get('u:mine')).toBeUndefined();
  });

  it('undoing a delete restores the solvent and its immiscible pairs', async () => {
    const pairsOfWater = () =>
      database.immisciblePairs.filter((p) => p.a === 'd:water' || p.b === 'd:water').count();
    const before = await pairsOfWater();
    expect(before).toBeGreaterThan(0);
    const deleted = await deleteSolvents(['d:water'], database);
    expect(await database.solvents.get('d:water')).toBeUndefined();
    await restoreSolvents(deleted, database);
    expect(await database.solvents.get('d:water')).toEqual(deleted.solvents[0]);
    expect(await pairsOfWater()).toBe(before);
  });

  it('a favourite is not an edit, and only new HSP values clear the cross-check', async () => {
    await setFavorite('d:acetone', true, database);
    const starred = (await database.solvents.get('d:acetone'))!;
    expect(starred).toMatchObject({ favorite: true, crossChecked: true });
    expect(starred.modified).toBeFalsy();
    await saveSolvent({ ...starred, tags: ['x'] }, database);
    expect((await database.solvents.get('d:acetone'))!.crossChecked).toBe(true);
    await saveSolvent({ ...starred, hsp: [15, 10, 7] }, database);
    expect(await database.solvents.get('d:acetone')).toMatchObject({
      crossChecked: false,
      modified: true,
    });
  });

  it('snapshots, validates and restores a workspace', async () => {
    await database.materials.put({
      id: 'm:1',
      name: 'PMMA',
      hsp: [18.6, 10.5, 7.5],
      r0: 8.6,
      tags: [],
      updatedAt: 0,
    });
    await database.testSets.put({ id: 't:1', name: 'demo', rows: sampleTestRows(), updatedAt: 0 });
    await database.settings.put({ key: 'theme', value: 'dark' });
    const snap = await snapshotWorkspace(database);
    expect(snap.settings).toEqual({ theme: 'dark' });
    const text = JSON.stringify(snap);
    const parsed = parseProject(text);
    const other = new HspDatabase(`test-${Math.random()}`);
    await restoreWorkspace(parsed, other);
    expect(await other.materials.count()).toBe(1);
    expect(await other.solvents.count()).toBe(snap.solvents.length);
    expect((await other.settings.get('theme'))!.value).toBe('dark');
    const id = await saveProjectInBrowser('My project', database);
    expect((await database.projects.get(id))!.data.materials).toHaveLength(1);
  });

  it('rejects malformed project files with readable errors', () => {
    expect(() => parseProject('{')).toThrow(/not valid JSON/);
    expect(() => parseProject('{}')).toThrow(/Not an HSP/);
    const base = {
      format: 'hsp-solvent-optimizer-project',
      schemaVersion: 1,
      solvents: [],
      materials: [],
      testSets: [],
      immisciblePairs: [],
    };
    expect(() => parseProject(JSON.stringify({ ...base, schemaVersion: 2 }))).toThrow(
      /schema version/,
    );
    expect(() => parseProject(JSON.stringify({ ...base, materials: undefined }))).toThrow(
      /materials/,
    );
    expect(() =>
      parseProject(JSON.stringify({ ...base, solvents: [{ id: 'a', name: 'a', hsp: [1, 2] }] })),
    ).toThrow(/Solvent #1/);
    expect(() =>
      parseProject(
        JSON.stringify({ ...base, materials: [{ id: 'a', name: 'a', hsp: [1, 2, 3], r0: 0 }] }),
      ),
    ).toThrow(/Material #1/);
    expect(() =>
      parseProject(
        JSON.stringify({
          ...base,
          testSets: [{ id: 't', name: 'x', rows: [{ hsp: [1, 2, 3], score: 2 }] }],
        }),
      ),
    ).toThrow(/row 1/);
    expect(() => parseProject(JSON.stringify({ ...base, settings: 5 }))).toThrow(/settings/);
    expect(parseProject(JSON.stringify(base)).settings).toEqual({});
    expect(projectFileName('My: project/1')).toBe('My_project_1.hsp.json');
  });
});

describe('sample data', () => {
  it('is a labelled synthetic set with good, bad and partial scores', () => {
    const rows = sampleTestRows();
    expect(rows.length).toBeGreaterThanOrEqual(25);
    expect(rows.some((r) => r.score === 1)).toBe(true);
    expect(rows.some((r) => r.score === 0)).toBe(true);
  });
});
