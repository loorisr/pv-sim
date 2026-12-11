/** Self-consumption and profitability of the manual layout, once simulated. */
import { useMemo } from 'react';
import type { Project } from '../types';
import { clockHours, hourlyLoad } from '../energy/load';
import { compareBatteries, hourlyPrice, profitability } from '../energy/economics';
import type { SimulationHook } from './useSimulation';
import type { WeatherHook } from './useWeather';

export function useSelfUse(project: Project, { weather, siteMismatch }: WeatherHook, { runs }: SimulationHook) {
  const { selfUse, inverter } = project;
  const { latDeg, lonDeg } = project.site;
  const run = runs[0];

  const pv = useMemo(() => (run ? Float64Array.from(run.result.hourly, (h) => Math.max(0, h.pacGridW) / 1000) : null), [run]);
  const load = useMemo(
    () => (weather && !siteMismatch ? hourlyLoad(selfUse, weather.tmy, latDeg, lonDeg) : null),
    [weather, siteMismatch, selfUse, latDeg, lonDeg],
  );
  const price = useMemo(() => hourlyPrice(selfUse.economics, clockHours(selfUse.timeZone, lonDeg)), [selfUse.economics, selfUse.timeZone, lonDeg]);

  const result = useMemo(() => {
    if (!run || !pv || !load) return null;
    const size = { kwp: run.result.kwp, inverterKw: (inverter.pacNomW * run.layout.inverterCount) / 1000 };
    return {
      project: profitability(selfUse, size, pv, load, price),
      batteries: compareBatteries(selfUse, size, pv, load, price),
    };
  }, [run, pv, load, price, selfUse, inverter.pacNomW]);

  return { load, price, result };
}

export type SelfUseHook = ReturnType<typeof useSelfUse>;
