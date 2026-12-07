/**
 * Workspace save/load as a single JSON project file (spec §6.5, §7).
 */
import { HSP_MAX } from '@/core';
import { db, type HspDatabase } from './db';
import type { WorkspaceSnapshot } from './types';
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

function isHSP(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= HSP_MAX)
  );
}

/** Parses and validates a project file. Throws an Error with a readable message. */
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
  const o = p as Partial<WorkspaceSnapshot>;
  if (!o || o.format !== PROJECT_FORMAT)
    throw new Error('Not an HSP Solvent Optimizer project file.');
  if (o.schemaVersion !== 1)
    throw new Error(`Unsupported project schema version ${String(o.schemaVersion)}.`);
  for (const k of ['solvents', 'materials', 'testSets', 'immisciblePairs'] as const) {
    if (!Array.isArray(o[k])) throw new Error(`Project is missing the "${k}" list.`);
  }
  o.solvents!.forEach((s, i) => {
    if (typeof s?.id !== 'string' || typeof s.name !== 'string' || !isHSP(s.hsp)) {
      throw new Error(`Solvent #${i + 1} is invalid (needs id, name and a valid HSP).`);
    }
    s.flags ??= [];
    s.tags ??= [];
    s.favorite ??= false;
    s.isDefault ??= false;
  });
  o.materials!.forEach((m, i) => {
    if (typeof m?.id !== 'string' || typeof m.name !== 'string' || !isHSP(m.hsp) || !(m.r0 > 0)) {
      throw new Error(`Material #${i + 1} is invalid (needs id, name, HSP and R0 > 0).`);
    }
    m.tags ??= [];
  });
  o.testSets!.forEach((t, i) => {
    if (typeof t?.id !== 'string' || !Array.isArray(t.rows))
      throw new Error(`Test set #${i + 1} is invalid.`);
    t.rows.forEach((r, j) => {
      if (!isHSP(r.hsp) || !(r.score >= 0 && r.score <= 1)) {
        throw new Error(
          `Test set "${t.name}", row ${j + 1} is invalid (HSP and score 0–1 required).`,
        );
      }
    });
  });
  if (o.settings !== undefined && (typeof o.settings !== 'object' || o.settings === null)) {
    throw new Error('Project settings must be an object.');
  }
  o.settings ??= {};
  return o as WorkspaceSnapshot;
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
