/** Simulation client: Web Worker when available, synchronous fallback otherwise. */
import { runSimulation } from './run';
import type { SimulationInput, SimulationResult } from './run';

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<number, { resolve: (r: SimulationResult) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker) return worker;
  if (workerFailed || typeof Worker === 'undefined') return null;
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: SimulationResult; error?: string }>) => {
      const { id, ok, result, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok && result) p.resolve(result);
      else p.reject(new Error(error ?? 'Simulation worker failed.'));
    };
    worker.onerror = () => {
      workerFailed = true;
      worker = null;
      for (const [id, p] of pending) {
        pending.delete(id);
        p.reject(new Error('Simulation worker crashed; falling back is handled by the caller.'));
      }
    };
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export async function runSimulationAsync(input: SimulationInput): Promise<SimulationResult> {
  const w = getWorker();
  if (!w) return runSimulation(input);
  const id = nextId++;
  return new Promise<SimulationResult>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, payload: input });
  }).catch((e) => {
    // A crashed worker should not lose the user's run: retry synchronously once.
    workerFailed = true;
    worker = null;
    void e;
    return runSimulation(input);
  });
}
