/** Layout search and the candidates ticked for comparison. */
import { useMemo, useState } from 'react';
import type { Layout, Project } from '../types';
import { checkLayout } from '../sizing/limits';
import { searchLayouts } from '../sizing/search';
import type { SizingTargetKind } from '../sizing/search';
import { runSimulationAsync } from '../simulate/client';
import { candidateKey } from '../ui/Sizing/SizingScreen';
import type { CandidateSort, SimulatedCandidate } from '../ui/Sizing/SizingScreen';
import type { DesignHook } from './useDesign';
import type { WeatherHook } from './useWeather';

export function useSizing(project: Project, { weather, siteMismatch }: WeatherHook, { fit, design, makeInput }: DesignHook) {
  const [targetKind, setTargetKind] = useState<SizingTargetKind>('kwp');
  const [targetValue, setTargetValue] = useState<number>(10);
  const [candidates, setCandidates] = useState<SimulatedCandidate[]>([]);
  const [sortBy, setSortBy] = useState<CandidateSort>('target');
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [sizingError, setSizingError] = useState<string | null>(null);

  const sortedCandidates = useMemo(() => {
    const arr = [...candidates];
    if (sortBy === 'yield') arr.sort((a, b) => (b.result?.specificYieldKwhPerKwp ?? -1) - (a.result?.specificYieldKwhPerKwp ?? -1));
    else if (sortBy === 'clipping') arr.sort((a, b) => (a.result?.overloadPctOfGrid ?? Infinity) - (b.result?.overloadPctOfGrid ?? Infinity));
    else arr.sort((a, b) => a.targetDistance - b.targetDistance);
    return arr;
  }, [candidates, sortBy]);

  const toggleCompare = (key: string) => {
    setCompareKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 3) return prev;
      return [...prev, key];
    });
  };

  const inputlessNote = (n: number) => `Found ${n} candidate layouts (closest to target, blocking checks passed)${weather ? ' and simulated each' : ''}.`;

  const handleSearch = async () => {
    setSizingError(null);
    if (!fit.fit) {
      setSizingError(fit.error ?? 'Module fit unavailable.');
      return;
    }
    setSearching(true);
    setSearchMessage('Enumerating layouts that pass the blocking checks…');
    try {
      let estimatedSpecificYield: number | undefined;
      if (targetKind === 'kwhPerYear') {
        const input = makeInput(project.layout);
        if (!input) throw new Error('kWh/year search needs a TMY: run a reference simulation first (build weather on the Site screen).');
        setSearchMessage('Running a reference simulation of the current layout to estimate specific yield…');
        const ref = await runSimulationAsync(input);
        estimatedSpecificYield = ref.specificYieldKwhPerKwp;
        if (!(estimatedSpecificYield > 0)) throw new Error('Reference simulation produced no energy; check the layout/weather.');
      }
      const pre = searchLayouts(project.module, project.inverter, design.perModule, { kind: targetKind, value: targetValue }, {
        availableAreaM2: project.array.availableAreaM2,
        extraPlanes: project.array.extraPlanes ?? [],
        iscSafetyFactor: project.iscSafetyFactor,
        ...(estimatedSpecificYield !== undefined ? { estimatedSpecificYieldKwhPerKwp: estimatedSpecificYield } : {}),
      });
      if (pre.length === 0) {
        setCandidates([]);
        setSearchMessage('No layout passes all blocking checks for this target/area. Widen the area, choose a different inverter, or check the design temperatures.');
        return;
      }
      const sims: SimulatedCandidate[] = [];
      for (let i = 0; i < pre.length; i++) {
        const c = pre[i]!;
        setSearchMessage(`Simulating candidate ${i + 1}/${pre.length}: ${c.layout.modulesPerString}×${c.layout.totalStrings}×${c.layout.inverterCount}…`);
        const input = makeInput(c.layout);
        let result = null as SimulatedCandidate['result'];
        if (input) result = await runSimulationAsync(input);
        const checks = checkLayout(project.module, project.inverter, c.layout, design.perModule, {
          availableAreaM2: project.array.availableAreaM2,
          extraPlanes: project.array.extraPlanes ?? [],
          iscSafetyFactor: project.iscSafetyFactor,
          overloadLossPct: result ? result.overloadPctOfGrid : null,
          overloadThresholdPct: project.overloadLossThresholdPct,
        });
        sims.push({ key: candidateKey(c.layout), layout: c.layout, kwp: c.kwp, areaM2: c.areaM2, targetDistance: c.targetDistance, checks, result });
      }
      setCandidates(sims);
      setCompareKeys([]);
      setSearchMessage(
        inputlessNote(pre.length) +
          (weather && !siteMismatch ? ' Tick up to 3 layouts to compare them in Results.' : ' No TMY loaded: candidates are pre-ranked by target only, without simulation.'),
      );
    } catch (e) {
      setSizingError(e instanceof Error ? e.message : String(e));
    } finally {
      setSearching(false);
    }
  };
  const comparedLayouts = (): Layout[] => compareKeys.flatMap((key) => candidates.find((x) => x.key === key)?.layout ?? []);

  const reset = () => {
    setCandidates([]);
    setCompareKeys([]);
  };

  return {
    targetKind, setTargetKind, targetValue, setTargetValue, sortBy, setSortBy, sortedCandidates, compareKeys, toggleCompare,
    searching, searchMessage, sizingError, handleSearch, comparedLayouts, reset,
  };
}

export type SizingHook = ReturnType<typeof useSizing>;
