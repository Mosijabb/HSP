import { useCallback, useEffect, useRef, useState } from 'react';
import type { Job, JobResult, WorkerMessage } from '@/workers/protocol';

export interface JobState {
  running: boolean;
  progress: { done: number; total: number; best?: number } | null;
  error: string | null;
  ms: number | null;
}

/**
 * Runs a compute job in a fresh Web Worker. `cancel()` terminates the worker immediately.
 * Results from a stale worker are never delivered.
 */
export function useJob(onDone: (r: JobResult) => void) {
  const worker = useRef<Worker | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const [state, setState] = useState<JobState>({
    running: false,
    progress: null,
    error: null,
    ms: null,
  });

  const cancel = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    setState((s) => ({ ...s, running: false, progress: null }));
  }, []);

  const run = useCallback((job: Job) => {
    worker.current?.terminate();
    const w = new Worker(new URL('../workers/compute.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.current = w;
    setState({ running: true, progress: null, error: null, ms: null });
    w.onmessage = (e: MessageEvent<WorkerMessage>) => {
      if (worker.current !== w) return;
      const m = e.data;
      if (m.type === 'progress')
        setState((s) => ({
          ...s,
          progress: {
            done: m.done,
            total: m.total,
            ...(m.best !== undefined ? { best: m.best } : {}),
          },
        }));
      else {
        w.terminate();
        worker.current = null;
        if (m.type === 'done') {
          setState({ running: false, progress: null, error: null, ms: m.ms });
          done.current(m.result);
        } else setState({ running: false, progress: null, error: m.message, ms: null });
      }
    };
    w.onerror = (e) => {
      if (worker.current !== w) return;
      w.terminate();
      worker.current = null;
      setState({
        running: false,
        progress: null,
        error: e.message || 'The computation failed in the worker.',
        ms: null,
      });
    };
    w.postMessage(job);
  }, []);

  useEffect(() => () => worker.current?.terminate(), []);
  return { ...state, run, cancel };
}
