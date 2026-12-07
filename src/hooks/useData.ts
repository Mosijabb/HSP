import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Sphere } from '@/core';
import { db, ensureSeeded } from '@/lib/db';
import type { MaterialRecord, SolventRecord, TestSet } from '@/lib/types';
import { useApp } from '@/store/app';

/** Seeds IndexedDB on first run; returns readiness and any error message. */
export function useDatabaseReady(): { ready: boolean; error: string | null } {
  const [state, setState] = useState<{ ready: boolean; error: string | null }>({
    ready: false,
    error: null,
  });
  useEffect(() => {
    ensureSeeded()
      .then(() => setState({ ready: true, error: null }))
      .catch((e: unknown) =>
        setState({
          ready: false,
          error: `Browser storage is unavailable (${e instanceof Error ? e.message : String(e)}). Private mode or disabled storage can cause this.`,
        }),
      );
  }, []);
  return state;
}

export function useSolvents(): SolventRecord[] | undefined {
  return useLiveQuery(() => db.solvents.orderBy('name').toArray(), []);
}

export function useMaterials(): MaterialRecord[] | undefined {
  return useLiveQuery(() => db.materials.orderBy('name').toArray(), []);
}

export function useTestSets(): TestSet[] | undefined {
  return useLiveQuery(() => db.testSets.orderBy('name').toArray(), []);
}

export interface ResolvedTarget extends Sphere {
  name: string;
  kind: 'material' | 'manual';
  materialId?: string;
}

/** The sphere currently analysed (a stored material or the manual sphere). */
export function useTarget(materials: MaterialRecord[] | undefined): ResolvedTarget {
  const target = useApp((s) => s.target);
  const manual = useApp((s) => s.manual);
  if (target.kind === 'material' && materials) {
    const m = materials.find((x) => x.id === target.id);
    if (m) return { name: m.name, center: m.hsp, r0: m.r0, kind: 'material', materialId: m.id };
  }
  return { name: manual.name, center: manual.hsp, r0: manual.r0, kind: 'manual' };
}
