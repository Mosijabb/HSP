/**
 * Default solvent database (src/data/solvents.json) mapped to app records.
 * ⚠ Values must be verified by the user against the primary source before publication use.
 */
import raw from '@/data/solvents.json';
import type { SolventRecord } from './types';

interface RawSolvent {
  id: string;
  name: string;
  cas: string;
  dD: number;
  dP: number;
  dH: number;
  molarVolume?: number;
  boilingPoint?: number;
  class?: string;
  flags: string[];
  source: string;
  crossChecked: boolean;
  crossCheck: string[];
  notes?: string;
}

/** Full data notice from solvents.json. */
export const DEFAULT_DB_NOTICE: string = raw._NOTICE;
export const DEFAULT_DB_VERSION: string = raw.version;
export const FLAG_DEFINITIONS: Record<string, string> = raw.flagDefinitions;
export const DATA_REFERENCES: Record<string, string> = raw.references;

/** Prefix that marks default-database ids. */
export const DEFAULT_ID_PREFIX = 'd:';

export function defaultSolvents(now = 0): SolventRecord[] {
  return (raw.solvents as RawSolvent[]).map((s) => {
    const notes = [
      s.crossCheck.length
        ? `Cross-checked: ${s.crossCheck.join(', ')}.`
        : 'Not independently cross-checked.',
      s.notes,
    ]
      .filter(Boolean)
      .join(' ');
    const rec: SolventRecord = {
      id: DEFAULT_ID_PREFIX + s.id,
      name: s.name,
      cas: s.cas,
      hsp: [s.dD, s.dP, s.dH],
      flags: [...s.flags],
      tags: [],
      favorite: false,
      source: s.source,
      notes,
      isDefault: true,
      crossChecked: s.crossChecked,
      updatedAt: now,
    };
    if (s.class) rec.class = s.class;
    if (s.molarVolume !== undefined) rec.molarVolume = s.molarVolume;
    if (s.boilingPoint !== undefined) rec.boilingPoint = s.boilingPoint;
    return rec;
  });
}
