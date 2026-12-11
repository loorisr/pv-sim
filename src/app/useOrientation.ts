/** Search of the best tilt and azimuth by simulating the whole system. */
import { useRef, useState } from 'react';
import type { ArrayConfig, Project } from '../types';
import { runSimulationAsync } from '../simulate/client';
import { steadyYear } from '../energy/dispatch';
import { firstYearGain } from '../energy/economics';
import { optimiseOrientation } from '../optimise/orientation';
import type { Freedom, OrientationResult } from '../optimise/orientation';
import type { DesignHook } from './useDesign';
import type { SelfUseHook } from './useSelfUse';

export type Objective = 'energy' | 'saving';

/** The array with another orientation for plane `k` (0 = the main one). */
export function withOrientation(array: ArrayConfig, k: number, tiltDeg: number, azimuthDeg: number): ArrayConfig {
  if (k === 0) return { ...array, tiltDeg, azimuthDeg };
  return { ...array, extraPlanes: (array.extraPlanes ?? []).map((p, i) => (i === k - 1 ? { ...p, tiltDeg, azimuthDeg } : p)) };
}

export function planeAngles(array: ArrayConfig, k: number): { tiltDeg: number; azimuthDeg: number } {
  return k === 0 ? array : (array.extraPlanes?.[k - 1] ?? array);
}

export interface OrientationSearch {
  plane: number;
  free: Freedom;
  objective: Objective;
}

export function useOrientation(
  project: Project,
  patchProject: (patch: Partial<Project>) => void,
  { makeInput, simKey }: DesignHook,
  { load, price }: SelfUseHook,
) {
  const [search, setSearch] = useState<OrientationSearch>({ plane: 0, free: 'both', objective: 'energy' });
  const [found, setFound] = useState<{ result: OrientationResult; search: OrientationSearch; key: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const planes = 1 + (project.array.extraPlanes?.length ?? 0);
  const plane = Math.min(search.plane, planes - 1);

  /** Everything the result depends on, except the angles being searched. */
  const keyFor = (s: OrientationSearch) => {
    const [lat, lon, , ...rest] = JSON.parse(simKey) as unknown[];
    const { tiltDeg, azimuthDeg } = planeAngles(project.array, s.plane);
    const neutral = withOrientation(project.array, s.plane, s.free === 'azimuth' ? tiltDeg : 0, s.free === 'tilt' ? azimuthDeg : 0);
    return JSON.stringify([lat, lon, neutral, rest, s.objective === 'saving' ? project.selfUse : null]);
  };

  const run = async () => {
    const s = { ...search, plane };
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      let billWithout = 0;
      if (load) for (let i = 0; i < 8760; i++) billWithout += load[i]! * price[i]!;
      const result = await optimiseOrientation({
        latDeg: project.site.latDeg,
        start: planeAngles(project.array, s.plane),
        free: s.free,
        signal: controller.signal,
        onProgress: (done, total) => setProgress(done / total),
        evaluate: async (tilt, azimuth) => {
          const input = makeInput(project.layout, withOrientation(project.array, s.plane, tilt, azimuth));
          if (!input) throw new Error('Build a TMY for this site first (Site screen).');
          const sim = await runSimulationAsync(input);
          if (s.objective === 'energy') return sim.annualGridKwh;
          const pv = Float64Array.from(sim.hourly, (h) => Math.max(0, h.pacGridW) / 1000);
          return firstYearGain({ flows: steadyYear(pv, load!, price, project.selfUse.battery), billWithout }, project.selfUse.economics);
        },
      });
      setFound({ result, search: s, key: keyFor(s) });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  const apply = () => {
    if (!found) return;
    const { tiltDeg, azimuthDeg } = found.result.best;
    patchProject({ array: withOrientation(project.array, found.search.plane, tiltDeg, azimuthDeg) });
  };

  const valid = found !== null && found.search.plane < planes && found.key === keyFor(found.search);
  return {
    search: { ...search, plane }, setSearch, planes, progress, error, run, apply,
    cancel: () => abort.current?.abort(),
    found: valid ? found : null,
    outdated: found !== null && !valid,
    currentAngles: found && valid ? planeAngles(project.array, found.search.plane) : null,
    reset: () => {
      abort.current?.abort();
      setFound(null);
    },
  };
}

export type OrientationHook = ReturnType<typeof useOrientation>;
