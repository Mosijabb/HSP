/**
 * Test helpers that load the *legacy* implementations straight from /legacy, so the
 * regression tests compare against the original code rather than a copy.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

type Vec = [number, number, number];
export interface LegacyWebGeometry {
  closestSegment(t: Vec, a: Vec, b: Vec): number[];
  closestTriangle(p: Vec, a: Vec, b: Vec, c: Vec): number[];
  closestTetra(p: Vec, a: Vec, b: Vec, c: Vec, d: Vec): number[];
}

/**
 * Extracts the GEOMETRY section (sub, dot, closestSegment, closestTriangle, baryTetra,
 * closestTetra) from legacy/web-hansen-solvent-finder/index.html and evaluates it.
 */
export function loadLegacyWebGeometry(): LegacyWebGeometry {
  const html = readFileSync(`${root}legacy/web-hansen-solvent-finder/index.html`, 'utf8');
  const start = html.indexOf('const sub=(a,b)=>');
  const end = html.indexOf('/* ============================================================\n   SEARCH');
  if (start < 0 || end < 0) throw new Error('Legacy geometry block not found');
  const code = html.slice(start, end);
  return new Function(`${code}; return { closestSegment, closestTriangle, closestTetra };`)() as LegacyWebGeometry;
}

/** The legacy web finder's built-in solvent table [name, CAS, dD, dP, dH, MV, NFPA, green]. */
export function loadLegacyWebDatabase(): [string, string, number, number, number, number, number, number][] {
  const html = readFileSync(`${root}legacy/web-hansen-solvent-finder/index.html`, 'utf8');
  const m = html.match(/const DEFAULT_DB = (\[[\s\S]*?\n\]);/);
  if (!m) throw new Error('Legacy DEFAULT_DB not found');
  return new Function(`return ${m[1]};`)() as ReturnType<typeof loadLegacyWebDatabase>;
}

export interface LegacyOpenHspSolvent {
  id: string;
  name: string;
  hsp: Vec;
  enabled: boolean;
  lower: number;
  upper: number;
}
export interface LegacyOpenHspCore {
  optimize(
    set: LegacyOpenHspSolvent[],
    target: { hsp: Vec; r0?: number },
  ): { fractions: number[]; ra: number; hsp: Vec } | null;
}

/** Dynamically imports OpenHSP Lab's core (legacy/web-openhsp-lab/src/core.ts). */
export async function loadOpenHspCore(): Promise<LegacyOpenHspCore> {
  const path = `${root}legacy/web-openhsp-lab/src/core.ts`;
  return (await import(/* @vite-ignore */ path)) as LegacyOpenHspCore;
}
