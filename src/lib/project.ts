/**
 * Workspace save/load as a single JSON project file (spec §6.5, §7).
 */
import { db, type HspDatabase } from './db';
import type { WorkspaceSnapshot } from './types';
import {
  descriptorError,
  DESCRIPTOR_KEYS,
  isFiniteNumber,
  isHSP,
  isPlainObject,
  isStringArray,
  isTestRow,
} from './validate';
import { APP_VERSION } from './version';

export const PROJECT_FORMAT = 'hsp-solvent-optimizer-project';
export const MAX_PROJECT_BYTES = 20_000_000;

/** Collects the whole workspace from IndexedDB. Settings for internal flags are skipped. */
export async function snapshotWorkspace(database: HspDatabase = db): Promise<WorkspaceSnapshot> {
  const [solvents, materials, testSets, immisciblePairs, settingRows] = await Promise.all([
    database.solvents.toArray(),
    database.materials.toArray(),
    database.testSets.toArray(),
    database.immisciblePairs.toArray(),
    database.settings.toArray(),
  ]);
  const settings: Record<string, unknown> = {};
  for (const r of settingRows) if (r.key !== 'seeded') settings[r.key] = r.value;
  return {
    format: PROJECT_FORMAT,
    schemaVersion: 1,
    appVersion: APP_VERSION,
    savedAt: new Date().toISOString(),
    solvents,
    materials,
    testSets,
    immisciblePairs,
    settings,
  };
}

const OPTIONAL_STRINGS = ['cas', 'class', 'source', 'notes'] as const;

function checkSolvent(s: unknown, i: number): void {
  const bad = (why: string) => new Error(`Solvent #${i + 1} is invalid (${why}).`);
  if (!isPlainObject(s) || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string') {
    throw bad('needs id and name');
  }
  if (!isHSP(s.hsp)) throw bad('needs a valid HSP');
  for (const k of ['flags', 'tags'] as const) {
    if (s[k] !== undefined && !isStringArray(s[k])) throw bad(`${k} must be a list of text`);
  }
  for (const k of ['favorite', 'isDefault', 'crossChecked', 'modified'] as const) {
    if (s[k] !== undefined && typeof s[k] !== 'boolean') throw bad(`${k} must be true/false`);
  }
  for (const k of OPTIONAL_STRINGS) {
    if (s[k] !== undefined && typeof s[k] !== 'string') throw bad(`${k} must be text`);
  }
  for (const k of DESCRIPTOR_KEYS) {
    const v = s[k];
    if (v === undefined) continue;
    const err = typeof v === 'number' ? descriptorError(k, v) : `${k} must be a number`;
    if (err) throw bad(err);
  }
  s.flags ??= [];
  s.tags ??= [];
  s.favorite ??= false;
  s.isDefault ??= false;
  if (!isFiniteNumber(s.updatedAt)) s.updatedAt = Date.now();
}

function checkMaterial(m: unknown, i: number): void {
  const bad = (why: string) => new Error(`Material #${i + 1} is invalid (${why}).`);
  if (!isPlainObject(m) || typeof m.id !== 'string' || !m.id || typeof m.name !== 'string') {
    throw bad('needs id and name');
  }
  if (!isHSP(m.hsp)) throw bad('needs a valid HSP');
  if (!isFiniteNumber(m.r0) || !(m.r0 > 0)) throw bad('needs R0 > 0');
  if (m.tags !== undefined && !isStringArray(m.tags)) throw bad('tags must be a list of text');
  for (const k of ['source', 'notes'] as const) {
    if (m[k] !== undefined && typeof m[k] !== 'string') throw bad(`${k} must be text`);
  }
  if (m.fit !== undefined && !isPlainObject(m.fit)) throw bad('fit must be an object');
  m.tags ??= [];
  if (!isFiniteNumber(m.updatedAt)) m.updatedAt = Date.now();
}

function checkTestSet(t: unknown, i: number): void {
  if (!isPlainObject(t) || typeof t.id !== 'string' || !t.id || !Array.isArray(t.rows)) {
    throw new Error(`Test set #${i + 1} is invalid.`);
  }
  if (typeof t.name !== 'string') t.name = `Test set ${i + 1}`;
  t.rows.forEach((r, j) => {
    if (!isTestRow(r)) {
      throw new Error(
        `Test set "${String(t.name)}", row ${j + 1} is invalid (name, HSP and score 0–1 required).`,
      );
    }
  });
  if (!isFiniteNumber(t.updatedAt)) t.updatedAt = Date.now();
}

function checkPair(p: unknown, i: number): void {
  if (
    !isPlainObject(p) ||
    typeof p.id !== 'string' ||
    !p.id ||
    typeof p.a !== 'string' ||
    typeof p.b !== 'string'
  ) {
    throw new Error(`Immiscible pair #${i + 1} is invalid (needs id, a and b).`);
  }
}

/**
 * Parses and validates a project file. Throws an Error with a readable message.
 * Every record is checked for the types the UI relies on, because a restored workspace
 * persists in IndexedDB: a malformed record would otherwise break the app on every load.
 * The `settings.ui` block is not checked here; it is sanitised when applied
 * (see sanitizeUiState).
 */
export function parseProject(text: string): WorkspaceSnapshot {
  if (new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) {
    throw new Error(`Project file is larger than ${MAX_PROJECT_BYTES / 1e6} MB.`);
  }
  let p: unknown;
  try {
    p = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  if (!isPlainObject(p) || p.format !== PROJECT_FORMAT)
    throw new Error('Not an HSP Solvent Optimizer project file.');
  if (p.schemaVersion !== 1)
    throw new Error(`Unsupported project schema version ${String(p.schemaVersion)}.`);
  for (const k of ['solvents', 'materials', 'testSets', 'immisciblePairs'] as const) {
    if (!Array.isArray(p[k])) throw new Error(`Project is missing the "${k}" list.`);
  }
  (p.solvents as unknown[]).forEach(checkSolvent);
  (p.materials as unknown[]).forEach(checkMaterial);
  (p.testSets as unknown[]).forEach(checkTestSet);
  (p.immisciblePairs as unknown[]).forEach(checkPair);
  if (p.settings !== undefined && !isPlainObject(p.settings)) {
    throw new Error('Project settings must be an object.');
  }
  p.settings ??= {};
  if (typeof p.savedAt !== 'string') p.savedAt = '';
  if (typeof p.appVersion !== 'string') p.appVersion = '?';
  return p as unknown as WorkspaceSnapshot;
}

/** Replaces the current workspace with a project (one transaction). */
export async function restoreWorkspace(
  snapshot: WorkspaceSnapshot,
  database: HspDatabase = db,
): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.solvents,
      database.materials,
      database.testSets,
      database.immisciblePairs,
      database.settings,
    ],
    async () => {
      await Promise.all([
        database.solvents.clear(),
        database.materials.clear(),
        database.testSets.clear(),
        database.immisciblePairs.clear(),
      ]);
      await database.solvents.bulkPut(snapshot.solvents);
      await database.materials.bulkPut(snapshot.materials);
      await database.testSets.bulkPut(snapshot.testSets);
      await database.immisciblePairs.bulkPut(snapshot.immisciblePairs);
      for (const [key, value] of Object.entries(snapshot.settings))
        await database.settings.put({ key, value });
      await database.settings.put({ key: 'seeded', value: true });
    },
  );
}

/** Saves a named snapshot inside IndexedDB (Projects page). */
export async function saveProjectInBrowser(
  name: string,
  database: HspDatabase = db,
): Promise<string> {
  const data = await snapshotWorkspace(database);
  const id = `p:${Date.now().toString(36)}`;
  await database.projects.put({
    id,
    name: name.trim() || 'Untitled project',
    savedAt: Date.now(),
    data,
  });
  return id;
}

export function projectFileName(name: string): string {
  const safe = name.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'project';
  return `${safe}.hsp.json`;
}
