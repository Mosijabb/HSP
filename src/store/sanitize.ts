/**
 * Validation of UI state that comes from outside the running app: the `hsp-ui` entry in
 * localStorage and the `settings.ui` block of a project file. Both end up in the
 * persisted Zustand store, so a value of the wrong shape (for example a manual target
 * without an HSP vector) would crash a page on every reload. Invalid values are dropped
 * and the store keeps its current/default value for that key.
 *
 * Only types are imported from ./app, so there is no runtime import cycle.
 */
import { isFiniteNumber, isHSP, isPlainObject, isStringArray, isTestRow } from '@/lib/validate';
import type { TestRow } from '@/lib/types';
import type { ManualTarget, OptimizeSettings, TargetRef } from './app';

type Check = (v: unknown) => boolean;

const oneOf =
  (...values: readonly unknown[]): Check =>
  (v) =>
    values.includes(v);
const isBool: Check = (v) => typeof v === 'boolean';
const inRange =
  (lo: number, hi: number, integer = false): Check =>
  (v) =>
    isFiniteNumber(v) && v >= lo && v <= hi && (!integer || Number.isInteger(v));
const nullOr =
  (c: Check): Check =>
  (v) =>
    v === null || c(v);

const isTarget = (v: unknown): v is TargetRef =>
  isPlainObject(v) && (v.kind === 'manual' || (v.kind === 'material' && typeof v.id === 'string'));

const isManual = (v: unknown): v is ManualTarget =>
  isPlainObject(v) &&
  typeof v.name === 'string' &&
  isHSP(v.hsp) &&
  isFiniteNumber(v.r0) &&
  v.r0 > 0 &&
  v.r0 <= 1000;

/** Per-field checks for the optimizer settings. */
const OPT_CHECKS: Record<keyof OptimizeSettings, Check> = {
  mode: oneOf('single', 'set'),
  poolIds: isStringArray,
  counts: (v) =>
    Array.isArray(v) && v.length > 0 && v.every((k) => Number.isInteger(k) && k >= 1 && k <= 4),
  maxBp: nullOr(inRange(-1000, 10000)),
  minBp: nullOr(inRange(-1000, 10000)),
  excludeFlags: isStringArray,
  minFraction: inRange(0, 1),
  maxFraction: inRange(0, 1),
  maxDeltaP: nullOr(inRange(0, 1000)),
  maxRED: nullOr(inRange(0, 1000)),
  useImmiscible: isBool,
  costWeight: inRange(0, 1e12),
  sort: oneOf('ra', 'objective', 'legacy'),
  topN: inRange(1, 100000, true),
  showHealth: isBool,
  temperature: inRange(-100, 500),
  dissolveIds: isStringArray,
  avoidIds: isStringArray,
  selectiveOnly: isBool,
};

/** Merges untrusted optimizer settings over `base`, keeping only valid fields. */
export function sanitizeOptimize(raw: unknown, base: OptimizeSettings): OptimizeSettings {
  const out: OptimizeSettings = { ...base };
  if (!isPlainObject(raw)) return out;
  const target = out as unknown as Record<string, unknown>;
  for (const k of Object.keys(OPT_CHECKS) as (keyof OptimizeSettings)[]) {
    if (Object.hasOwn(raw, k) && OPT_CHECKS[k](raw[k])) target[k] = raw[k];
  }
  if (out.minFraction > out.maxFraction) {
    out.minFraction = base.minFraction;
    out.maxFraction = base.maxFraction;
  }
  return out;
}

/** Checks for every UI key that may be persisted or carried in a project file. */
const UI_CHECKS: Record<string, Check> = {
  theme: oneOf('light', 'dark', 'system'),
  publication: isBool,
  scaledView: isBool,
  colorBy: oneOf('red', 'class'),
  sphereOpacity: inRange(0, 1),
  borderlineBand: inRange(0, 1),
  showLabels: isBool,
  target: isTarget,
  manual: isManual,
  compareIds: isStringArray,
  compareMode: isBool,
  showBlends: isBool,
  topN: inRange(1, 100000, true),
  inspectorOpen: isBool,
  introSeen: isBool,
  fitName: (v) => typeof v === 'string',
  fitObjective: oneOf('desirability', 'legacy'),
  fitSeed: (v) => isFiniteNumber(v) && Number.isInteger(v),
};

export interface SanitizedUi {
  patch: Record<string, unknown>;
  /** Keys that were present but invalid (or rows that were dropped). */
  dropped: string[];
}

/**
 * Returns the valid subset of an untrusted UI-state object. `opt` is merged over
 * `optBase` field by field; `fitRows` keeps only well-formed rows. Unknown keys are
 * ignored. If `allowed` is given, only those keys are considered.
 */
export function sanitizeUiState(
  raw: unknown,
  optBase: OptimizeSettings,
  allowed?: readonly string[],
): SanitizedUi {
  const patch: Record<string, unknown> = {};
  const dropped: string[] = [];
  if (!isPlainObject(raw)) return { patch, dropped };
  const want = (k: string) => Object.hasOwn(raw, k) && (!allowed || allowed.includes(k));
  for (const [k, check] of Object.entries(UI_CHECKS)) {
    if (!want(k)) continue;
    if (check(raw[k])) patch[k] = raw[k];
    else dropped.push(k);
  }
  if (want('opt')) {
    if (isPlainObject(raw.opt)) patch.opt = sanitizeOptimize(raw.opt, optBase);
    else dropped.push('opt');
  }
  if (want('fitRows')) {
    if (Array.isArray(raw.fitRows)) {
      const rows = raw.fitRows.filter(isTestRow) as TestRow[];
      if (rows.length !== raw.fitRows.length) dropped.push('fitRows');
      patch.fitRows = rows;
    } else dropped.push('fitRows');
  }
  return { patch, dropped };
}
