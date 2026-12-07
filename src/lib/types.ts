/**
 * Application data model (persisted in IndexedDB, exported as CSV / project JSON).
 * Scientific types live in src/core; these types add identity and bookkeeping.
 */
import type { HSP } from '@/core';

/** Optional descriptors shown only when present (spec §3.6). */
export interface SolventProperties {
  molarVolume?: number; // cm³/mol
  boilingPoint?: number; // °C
  vaporPressure?: number; // kPa at 20–25 °C
  density?: number; // g/cm³
  viscosity?: number; // mPa·s
  surfaceTension?: number; // mN/m
  evaporationRate?: number; // n-BuAc = 1 (legacy evaporation model)
  thermalExpansion?: number; // 1/K (temperature correction)
  nfpaHealth?: number; // 0–4 (legacy health index only)
  cost?: number; // relative cost per volume
}

export interface SolventRecord extends SolventProperties {
  id: string;
  name: string;
  cas?: string;
  hsp: HSP;
  /** Chemical class, e.g. "alcohol", "ketone". */
  class?: string;
  /** Hazard / compliance flags (see solvents.json flagDefinitions). */
  flags: string[];
  /** Free user tags. */
  tags: string[];
  favorite: boolean;
  source?: string;
  notes?: string;
  /** True for rows that came from the default database. */
  isDefault: boolean;
  /** Default rows only: confirmed by an independent source at build time. */
  crossChecked?: boolean;
  /** Default rows only: the user changed a value. */
  modified?: boolean;
  updatedAt: number;
}

export interface MaterialRecord {
  id: string;
  name: string;
  hsp: HSP;
  r0: number;
  source?: string;
  notes?: string;
  tags: string[];
  /** Present when the sphere was fitted in the app. */
  fit?: {
    dataFit: number;
    nWrong: number;
    n: number;
    objective: string;
    testSetId?: string;
    date: number;
  };
  updatedAt: number;
}

export interface TestRow {
  /** Library solvent id if the row was matched; otherwise undefined. */
  solventId?: string;
  name: string;
  hsp: HSP;
  /** 1 = dissolves, 0 = does not, 0 < s < 1 partial. */
  score: number;
}

export interface TestSet {
  id: string;
  name: string;
  rows: TestRow[];
  notes?: string;
  updatedAt: number;
}

export interface ImmisciblePair {
  id: string;
  a: string; // solvent id
  b: string; // solvent id
  note?: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  savedAt: number;
  data: WorkspaceSnapshot;
}

/** Everything needed to restore a workspace (project JSON, spec §6.5). */
export interface WorkspaceSnapshot {
  format: 'hsp-solvent-optimizer-project';
  schemaVersion: 1;
  appVersion: string;
  savedAt: string;
  solvents: SolventRecord[];
  materials: MaterialRecord[];
  testSets: TestSet[];
  immisciblePairs: ImmisciblePair[];
  settings: Record<string, unknown>;
}
