/** Simulation of the manual and compared layouts, then of every weather year (P50/P90). */
import { useRef, useState } from 'react';
import type { Layout, Project } from '../types';
import { runSimulationAsync } from '../simulate/client';
import { yearlySeries } from '../simulate/variability';
import type { YearlyYields } from '../ui/Results/VariabilityPanel';
import type { RunDisplay } from '../ui/Results/ResultsScreen';
import { paint } from './paint';
import type { DesignHook } from './useDesign';
import type { SizingHook } from './useSizing';
import type { WeatherHook } from './useWeather';

export function useSimulation(
  project: Project,
  { weather, siteMismatch }: WeatherHook,
  { fit, simKey, makeInput }: DesignHook,
  { comparedLayouts }: SizingHook,
) {
  const [runs, setRuns] = useState<RunDisplay[]>([]);
  const [running, setRunning] = useState(false);
  const [runKey, setRunKey] = useState<string | null>(null);
  const [yearly, setYearly] = useState<YearlyYields | null>(null);
  const runToken = useRef(0);

  const [resultsError, setResultsError] = useState<string | null>(null);

  const handleRunResults = async () => {
    setResultsError(null);
    if (!fit.fit) {
      setResultsError(fit.error ?? 'Module fit unavailable.');
      return;
    }
    if (!weather) {
      setResultsError('No TMY loaded. Build weather on the Site screen first.');
      return;
    }
    if (siteMismatch) {
      setResultsError(siteMismatch);
      return;
    }
    setRunning(true);
    try {
      const layouts: { label: string; layout: Layout }[] = [{ label: 'Manual layout', layout: project.layout }];
      for (const layout of comparedLayouts())
        layouts.push({ label: `Compared: ${layout.modulesPerString}/string, ${layout.totalStrings} strings, ${layout.inverterCount} inv.`, layout });
      const out: RunDisplay[] = [];
      for (const { label, layout } of layouts) {
        const input = makeInput(layout);
        if (!input) throw new Error('Simulation inputs incomplete (weather or module fit missing).');
        const result = await runSimulationAsync(input);
        out.push({ label, layout, result });
      }
      setRuns(out);
      setRunKey(simKey);
      const token = ++runToken.current;
      const input = makeInput(project.layout);
      if (!weather.source || weather.yearsUsed.length < 2 || !input) {
        setYearly({ status: 'unavailable', progress: 0, yields: [] });
      } else {
        setYearly({ status: 'running', progress: 0, yields: [] });
        setRunning(false);
        void (async () => {
          try {
            await paint();
            const yields: YearlyYields['yields'] = [];
            for (const { year, hours } of yearlySeries(weather.source!, project.site.lonDeg, weather.yearsUsed)) {
              const res = await runSimulationAsync({ ...input, tmy: hours });
              if (token !== runToken.current) return; // superseded by a newer run
              yields.push({ year, kwh: res.annualGridKwh });
              setYearly({ status: 'running', progress: yields.length, yields: [] });
            }
            setYearly({ status: 'done', progress: yields.length, yields });
          } catch (e) {
            if (token !== runToken.current) return;
            setYearly(null);
            setResultsError(`P50/P90 could not be computed: ${e instanceof Error ? e.message : String(e)}`);
          }
        })();
      }
    } catch (e) {
      setResultsError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const reset = () => {
    runToken.current++;
    setRuns([]);
    setYearly(null);
  };

  return { runs, running, yearly, resultsError, stale: runs.length > 0 && runKey !== simKey, handleRunResults, reset };
}

export type SimulationHook = ReturnType<typeof useSimulation>;
