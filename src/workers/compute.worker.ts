/**
 * Compute worker: sphere fitting, blend search and target-set search run here so that
 * the UI stays responsive. A job is cancelled by terminating the worker (see useJob).
 */
import { blendSearchSteps, fitSphere, selectiveSearchSteps } from '@/core';
import type { Job, WorkerMessage } from './protocol';

const post = (m: WorkerMessage) =>
  (self as unknown as { postMessage: (msg: WorkerMessage) => void }).postMessage(m);

self.onmessage = (ev: MessageEvent<Job>) => {
  const job = ev.data;
  const t0 = performance.now();
  try {
    if (job.kind === 'fit') {
      const maxGen = job.options.maxGenerations ?? 200;
      const result = fitSphere(job.points, {
        ...job.options,
        onProgress: (gen, best) => {
          if (gen % 5 === 0 || gen === 1)
            post({ type: 'progress', done: gen, total: maxGen, best });
        },
      });
      post({ type: 'done', result: { kind: 'fit', result }, ms: performance.now() - t0 });
    } else if (job.kind === 'blend') {
      const it = blendSearchSteps(job.config, 4000);
      let step = it.next();
      while (!step.done) {
        post({ type: 'progress', done: step.value.done, total: step.value.total });
        step = it.next();
      }
      post({
        type: 'done',
        result: { kind: 'blend', result: step.value },
        ms: performance.now() - t0,
      });
    } else {
      const it = selectiveSearchSteps(job.config, 200);
      let step = it.next();
      while (!step.done) {
        post({ type: 'progress', done: step.value.done, total: step.value.total });
        step = it.next();
      }
      post({
        type: 'done',
        result: { kind: 'selective', result: step.value },
        ms: performance.now() - t0,
      });
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
