/**
 * UI state (Zustand). Preferences persist in localStorage. Scientific data lives in
 * IndexedDB (src/lib/db.ts).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { BlendResult, FitObjective, FitResult, HSP } from '@/core';
import type { TestRow } from '@/lib/types';

export type ThemePref = 'light' | 'dark' | 'system';
export type ColorBy = 'red' | 'class';

export interface ManualTarget {
  name: string;
  hsp: HSP;
  r0: number;
}

/** What the Explore/Optimize pages analyse: a stored material or a manually entered sphere. */
export type TargetRef = { kind: 'material'; id: string } | { kind: 'manual' };

export interface BlendOverlay {
  /** Label shown in the legend, e.g. "Top 10 blends (Optimize)". */
  label: string;
  results: BlendResult[];
}

interface AppState {
  theme: ThemePref;
  publication: boolean;
  scaledView: boolean;
  colorBy: ColorBy;
  sphereOpacity: number;
  borderlineBand: number;
  showLabels: boolean;
  target: TargetRef;
  manual: ManualTarget;
  compareIds: string[];
  compareMode: boolean;
  showBlends: boolean;
  topN: number;
  /** Transient (not persisted). */
  hoveredId: string | null;
  selectedId: string | null;
  blendOverlay: BlendOverlay | null;
  inspectorOpen: boolean;
  /** Fit page draft. */
  fitRows: TestRow[];
  fitName: string;
  fitObjective: FitObjective;
  fitSeed: number;
  fitResult: FitResult | null;

  set: (patch: Partial<AppState>) => void;
  setHovered: (id: string | null) => void;
  select: (id: string | null) => void;
}

export const DEFAULT_MANUAL: ManualTarget = {
  name: 'Manual sphere',
  hsp: [18.0, 9.0, 7.0],
  r0: 7.5,
};

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      theme: 'system',
      publication: false,
      scaledView: true,
      colorBy: 'class',
      sphereOpacity: 0.15,
      borderlineBand: 1e-9,
      showLabels: true,
      target: { kind: 'manual' },
      manual: DEFAULT_MANUAL,
      compareIds: [],
      compareMode: false,
      showBlends: true,
      topN: 20,
      hoveredId: null,
      selectedId: null,
      blendOverlay: null,
      inspectorOpen: true,
      fitRows: [],
      fitName: 'Untitled test set',
      fitObjective: 'desirability',
      fitSeed: 42,
      fitResult: null,
      set: (patch) => set(patch),
      setHovered: (id) => set((s) => (s.hoveredId === id ? s : { hoveredId: id })),
      select: (id) => set((s) => ({ selectedId: id, inspectorOpen: id ? true : s.inspectorOpen })),
    }),
    {
      name: 'hsp-ui',
      version: 1,
      partialize: (s) => ({
        theme: s.theme,
        publication: s.publication,
        scaledView: s.scaledView,
        colorBy: s.colorBy,
        sphereOpacity: s.sphereOpacity,
        borderlineBand: s.borderlineBand,
        showLabels: s.showLabels,
        target: s.target,
        manual: s.manual,
        compareIds: s.compareIds,
        compareMode: s.compareMode,
        showBlends: s.showBlends,
        topN: s.topN,
        inspectorOpen: s.inspectorOpen,
        fitRows: s.fitRows,
        fitName: s.fitName,
        fitObjective: s.fitObjective,
        fitSeed: s.fitSeed,
      }),
    },
  ),
);
