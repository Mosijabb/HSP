import type { SolventRecord } from './types';

/**
 * A default row's `crossChecked` mark vouches for its shipped HSP values. Once those
 * values change (form edit or CSV import) the mark no longer applies and is cleared.
 */
export function carryCrossCheck(
  prev: SolventRecord | undefined,
  next: SolventRecord,
): SolventRecord {
  if (!prev || !next.isDefault || !next.crossChecked) return next;
  return prev.hsp.every((v, k) => v === next.hsp[k]) ? next : { ...next, crossChecked: false };
}
