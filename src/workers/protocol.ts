/** Message protocol between the UI and the compute worker. */
import type {
  BlendSearchConfig,
  BlendSearchSummary,
  FitOptions,
  FitPoint,
  FitResult,
  SelectiveConfig,
  SelectiveSummary,
} from '@/core';

export type Job =
  | { kind: 'fit'; points: FitPoint[]; options: Omit<FitOptions, 'onProgress'> }
  | { kind: 'blend'; config: BlendSearchConfig }
  | { kind: 'selective'; config: SelectiveConfig };

export type JobResult =
  | { kind: 'fit'; result: FitResult }
  | { kind: 'blend'; result: BlendSearchSummary }
  | { kind: 'selective'; result: SelectiveSummary };

export type WorkerMessage =
  | { type: 'progress'; done: number; total: number; best?: number }
  | { type: 'done'; result: JobResult; ms: number }
  | { type: 'error'; message: string };
