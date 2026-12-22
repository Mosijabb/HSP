/**
 * IndexedDB persistence (Dexie). Data stays in the browser; nothing is sent anywhere.
 */
import Dexie, { type EntityTable } from 'dexie';
import { defaultSolvents, DEFAULT_ID_PREFIX } from './defaultData';
import { carryCrossCheck } from './provenance';
import type {
  ImmisciblePair,
  MaterialRecord,
  ProjectRecord,
  SolventRecord,
  TestSet,
} from './types';

export interface SettingRow {
  key: string;
  value: unknown;
}

export class HspDatabase extends Dexie {
  solvents!: EntityTable<SolventRecord, 'id'>;
  materials!: EntityTable<MaterialRecord, 'id'>;
  testSets!: EntityTable<TestSet, 'id'>;
  immisciblePairs!: EntityTable<ImmisciblePair, 'id'>;
  projects!: EntityTable<ProjectRecord, 'id'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name = 'hsp-solvent-optimizer') {
    super(name);
    this.version(1).stores({
      solvents: 'id, name, cas, favorite, isDefault, *tags, *flags',
      materials: 'id, name, *tags',
      testSets: 'id, name',
      immisciblePairs: 'id, a, b',
      projects: 'id, name, savedAt',
      settings: 'key',
    });
  }
}

export const db = new HspDatabase();

export function newId(prefix = 'u'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}:${rnd}`;
}

/** v2.1's 24 immiscible pairs, mapped to default-database ids where both exist. */
const LEGACY_IMMISCIBLE: [string, string][] = [
  ['glycerol', 'toluene'],
  ['glycerol', 'xylene-mixed-isomers'],
  ['glycerol', 'n-hexane'],
  ['glycerol', 'cyclohexane'],
  ['propylene-glycol', 'biphenyl'],
  ['propylene-glycol', 'naphthalene'],
  ['ethylene-glycol', 'toluene'],
  ['ethylene-glycol', 'xylene-mixed-isomers'],
  ['ethylene-glycol', 'n-hexane'],
  ['water', 'toluene'],
  ['water', 'xylene-mixed-isomers'],
  ['water', 'n-hexane'],
  ['water', 'cyclohexane'],
  ['water', 'diethyl-ether'],
  ['water', 'bromoform'],
  ['water', '1-bromonaphthalene'],
  ['water', 'chloroform'],
  ['water', 'dichloromethane'],
  ['water', 'carbon-tetrachloride'],
  ['methanol', 'n-hexane'],
  ['methanol', 'cyclohexane'],
  ['n-hexane', 'n-n-dimethylformamide'],
  ['n-hexane', 'dimethyl-sulfoxide'],
  ['n-hexane', 'acetonitrile'],
];

export function defaultImmisciblePairs(): ImmisciblePair[] {
  const ids = new Set(defaultSolvents().map((s) => s.id));
  return LEGACY_IMMISCIBLE.map(([a, b]) => [DEFAULT_ID_PREFIX + a, DEFAULT_ID_PREFIX + b] as const)
    .filter(([a, b]) => ids.has(a) && ids.has(b))
    .map(([a, b]) => ({ id: `imm:${a}|${b}`, a, b, note: 'Legacy v2.1 immiscible-pair list' }));
}

/** Seeds the default solvents and immiscible pairs on first run (idempotent). */
export async function ensureSeeded(database: HspDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    database.solvents,
    database.immisciblePairs,
    database.settings,
    async () => {
      const seeded = await database.settings.get('seeded');
      if (seeded) return;
      await database.solvents.bulkPut(defaultSolvents(Date.now()));
      await database.immisciblePairs.bulkPut(defaultImmisciblePairs());
      await database.settings.put({ key: 'seeded', value: true });
    },
  );
}

/**
 * "Reset to defaults": restores every default solvent to its shipped values (removing
 * edits, tags and favourites on default rows). If `keepCustom` is false, user-added
 * solvents are deleted too.
 */
export async function resetSolventsToDefaults(
  keepCustom: boolean,
  database: HspDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.solvents, async () => {
    if (keepCustom) {
      const defaults = await database.solvents.filter((s) => s.isDefault).primaryKeys();
      await database.solvents.bulkDelete(defaults);
    } else {
      await database.solvents.clear();
    }
    await database.solvents.bulkPut(defaultSolvents(Date.now()));
  });
}

export async function saveSolvent(s: SolventRecord, database: HspDatabase = db): Promise<void> {
  const prev = await database.solvents.get(s.id);
  await database.solvents.put({
    ...carryCrossCheck(prev, s),
    modified: s.isDefault ? true : s.modified,
    updatedAt: Date.now(),
  });
}

/** Favourites are a user mark, not an edit of the data, so `modified` is left alone. */
export async function setFavorite(
  id: string,
  favorite: boolean,
  database: HspDatabase = db,
): Promise<void> {
  await database.solvents.update(id, { favorite });
}

export interface DeletedSolvents {
  solvents: SolventRecord[];
  pairs: ImmisciblePair[];
}

/** Deletes solvents and the immiscible pairs that use them; returns both for undo. */
export async function deleteSolvents(
  ids: string[],
  database: HspDatabase = db,
): Promise<DeletedSolvents> {
  return database.transaction('rw', database.solvents, database.immisciblePairs, async () => {
    const set = new Set(ids);
    const solvents = (await database.solvents.bulkGet(ids)).filter((s) => s !== undefined);
    const pairs = await database.immisciblePairs
      .filter((p) => set.has(p.a) || set.has(p.b))
      .toArray();
    await database.solvents.bulkDelete(ids);
    await database.immisciblePairs.bulkDelete(pairs.map((p) => p.id));
    return { solvents, pairs };
  });
}

/** Undo of {@link deleteSolvents}. */
export async function restoreSolvents(
  deleted: DeletedSolvents,
  database: HspDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.solvents, database.immisciblePairs, async () => {
    await database.solvents.bulkPut(deleted.solvents);
    await database.immisciblePairs.bulkPut(deleted.pairs);
  });
}

export async function getSetting<T>(
  key: string,
  fallback: T,
  database: HspDatabase = db,
): Promise<T> {
  const row = await database.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(
  key: string,
  value: unknown,
  database: HspDatabase = db,
): Promise<void> {
  await database.settings.put({ key, value });
}
