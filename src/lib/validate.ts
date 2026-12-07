/**
 * Shared validation for data that comes from outside the app: CSV files, project JSON
 * files and the persisted UI state in localStorage. Untrusted input must never reach the
 * stores in a shape the UI cannot render, because a bad value would persist and break
 * the app on every reload.
 */
import { HSP_MAX, type HSP } from '@/core';
import type { SolventProperties } from './types';

/** Plausible ranges for optional solvent descriptors (also used by the solvent form). */
export const DESCRIPTOR_RANGES: Record<keyof SolventProperties, { min: number; max: number }> = {
  molarVolume: { min: 1, max: 5000 },
  boilingPoint: { min: -200, max: 600 },
  vaporPressure: { min: 0, max: 1e4 },
  density: { min: 0.1, max: 25 },
  viscosity: { min: 0, max: 1e6 },
  surfaceTension: { min: 0, max: 1000 },
  evaporationRate: { min: 0, max: 100 },
  thermalExpansion: { min: 0, max: 0.1 },
  nfpaHealth: { min: 0, max: 4 },
  cost: { min: 0, max: 1e9 },
};

export const DESCRIPTOR_KEYS = Object.keys(DESCRIPTOR_RANGES) as (keyof SolventProperties)[];

/** Returns an error message if `v` is outside the descriptor's range, else null. */
export function descriptorError(key: keyof SolventProperties, v: number): string | null {
  const r = DESCRIPTOR_RANGES[key];
  if (!Number.isFinite(v)) return `${key} must be a finite number.`;
  if (v < r.min || v > r.max) return `${key} = ${v} is outside ${r.min}–${r.max}.`;
  return null;
}

export const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Three finite numbers in [0, HSP_MAX]. */
export function isHSP(v: unknown): v is HSP {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((x) => isFiniteNumber(x) && x >= 0 && x <= HSP_MAX)
  );
}

/** A solvent test row: name, valid HSP, numeric score in [0, 1], optional solventId. */
export function isTestRow(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    typeof v.name === 'string' &&
    isHSP(v.hsp) &&
    isFiniteNumber(v.score) &&
    v.score >= 0 &&
    v.score <= 1 &&
    (v.solventId === undefined || typeof v.solventId === 'string')
  );
}

/** Own-property lookup, so that keys such as "constructor" or "__proto__" never match. */
export function lookup<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
