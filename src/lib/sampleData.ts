/**
 * Synthetic demonstration data for the Fit page and the smoke test.
 *
 * ⚠ NOT EXPERIMENTAL DATA. The scores are generated from a fictional sphere
 * (centre 18.0 / 9.0 / 7.0 MPa½, R0 7.5) applied to real solvent HSPs, so that a fit
 * can be demonstrated. Do not use it to draw conclusions about any material.
 */
import { raSquared, type HSP } from '@/core';
import { defaultSolvents } from './defaultData';
import type { TestRow } from './types';

export const SAMPLE_SPHERE = { center: [18.0, 9.0, 7.0] as HSP, r0: 7.5 };
export const SAMPLE_LABEL = 'Synthetic demo set (not experimental)';

const IDS = [
  'acetone',
  'methyl-ethyl-ketone',
  'cyclohexanone',
  'ethyl-acetate',
  'n-butyl-acetate',
  'tetrahydrofuran',
  'dichloromethane',
  'chloroform',
  'toluene',
  'n-hexane',
  'cyclohexane',
  'methanol',
  'ethanol',
  '2-propanol',
  'water',
  'dimethyl-sulfoxide',
  'n-n-dimethylformamide',
  'acetonitrile',
  'diethyl-ether',
  '1-4-dioxane',
  'benzyl-alcohol',
  'n-methyl-2-pyrrolidone',
  'ethylene-glycol',
  'propylene-carbonate',
  'nitromethane',
  'acetophenone',
  'chlorobenzene',
  'pyridine',
  'isophorone',
  'n-heptane',
];

/** Scores: 1 inside the fictional sphere, 0 outside; 0.5 within ±3 % of its surface. */
export function sampleTestRows(): TestRow[] {
  const byId = new Map(defaultSolvents().map((s) => [s.id.replace(/^d:/, ''), s]));
  return IDS.flatMap((id) => {
    const s = byId.get(id);
    if (!s) return [];
    const red = Math.sqrt(raSquared(s.hsp, SAMPLE_SPHERE.center)) / SAMPLE_SPHERE.r0;
    const score = Math.abs(red - 1) <= 0.03 ? 0.5 : red < 1 ? 1 : 0;
    return [{ solventId: s.id, name: s.name, hsp: s.hsp, score }];
  });
}
