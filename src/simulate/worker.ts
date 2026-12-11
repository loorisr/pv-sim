/// <reference lib="webworker" />
import { runSimulation } from './run';
import type { SimulationInput, SimulationResult } from './run';

export interface WorkerRequest {
  id: number;
  payload: SimulationInput;
}

export interface WorkerResponseOk {
  id: number;
  ok: true;
  result: SimulationResult;
}

export interface WorkerResponseErr {
  id: number;
  ok: false;
  error: string;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (msg: WorkerResponseOk | WorkerResponseErr) => void;
};

ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, payload } = e.data;
  try {
    const result = runSimulation(payload);
    ctx.postMessage({ id, ok: true, result });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
