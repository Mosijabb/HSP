/**
 * UI state (Zustand). Preferences persist in localStorage. Scientific data lives in
 * IndexedDB (src/lib/db.ts).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  BlendResult,
  BlendSearchSummary,
  BlendSort,
  FitObjective,
  FitResult,
  HSP,
  SelectiveSummary,
} from '@/core';
import type { TestRow } from '@/lib/types';
import { sanitizeUiState } from './sanitize';

export type ThemePref = 'light' | 'dark' | 'system';
export type ColorBy = 'red' | 'class';

export interface ManualTarget {
  name: string;
  hsp: HSP;
  r0: number;
}

/** What the Explore/Optimize pages analyse: a stored material or a manually entered sphere. */
export type TargetRef = { kind: 'material'; id: string } | { kind: 'manual' };

export interface OptimizeSettings {
  mode: 'single' | 'set';
  poolIds: string[];
  counts: number[];
  maxBp: number | null;
  minBp: number | null;
  excludeFlags: string[];
  minFraction: number;
  maxFraction: number;
  maxDeltaP: number | null;
  maxRED: number | null;
  useImmiscible: boolean;
  costWeight: number;
  sort: BlendSort;
  topN: number;
  showHealth: boolean;
  /** Experimental temperature correction of candidate HSPs (°C); 25 = off. */
  temperature: number;
  dissolveIds: string[];
  avoidIds: string[];
  selectiveOnly: boolean;
}

export const DEFAULT_OPTIMIZE: OptimizeSettings = {
  mode: 'single',
  poolIds: [],
  counts: [1, 2, 3],
  maxBp: null,
  minBp: null,
  excludeFlags: ['cmr-1a-1b', 'reach-svhc'],
  minFraction: 0,
  maxFraction: 1,
  maxDeltaP: null,
  maxRED: null,
  useImmiscible: false,
  costWeight: 0,
  sort: 'ra',
  topN: 50,
  showHealth: false,
  temperature: 25,
  dissolveIds: [],
  avoidIds: [],
  selectiveOnly: false,
};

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
  /** The getting-started strip on Explore was dismissed. */
  introSeen: boolean;
  /** Fit page draft. */
  fitRows: TestRow[];
  fitName: string;
  fitObjective: FitObjective;
  fitSeed: number;
  fitResult: FitResult | null;
  /** Optimize page. */
  opt: OptimizeSettings;
  optResults:
    | (BlendSearchSummary & { temperature: number; targetName: string; target: HSP; r0: number })
    | null;
  selResults: SelectiveSummary | null;
  selectedBlendKey: string | null;

  set: (patch: Partial<AppState>) => void;
  setHovered: (id: string | null) => void;
  select: (id: string | null) => void;
}

export const DEFAULT_MANUAL: ManualTarget = {
  name: 'Manual sphere',
  hsp: [18.0, 9.0, 7.0],
  r0: 7.5,
};

/** Applies the type-checked subset of the persisted state over the current state. */
export function mergePersistedUi<S extends object>(persisted: unknown, current: S): S {
  const { patch } = sanitizeUiState(persisted, DEFAULT_OPTIMIZE);
  return { ...current, ...patch };
}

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
      introSeen: false,
      fitRows: [],
      fitName: 'Untitled test set',
      fitObjective: 'desirability',
      fitSeed: 42,
      fitResult: null,
      opt: DEFAULT_OPTIMIZE,
      optResults: null,
      selResults: null,
      selectedBlendKey: null,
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
        introSeen: s.introSeen,
        fitRows: s.fitRows,
        fitName: s.fitName,
        fitObjective: s.fitObjective,
        fitSeed: s.fitSeed,
        opt: s.opt,
      }),
      // localStorage is outside our control (older versions, manual edits, a project file
      // applied earlier), so every persisted field is type-checked before use.
      merge: mergePersistedUi,
    },
  ),
);
