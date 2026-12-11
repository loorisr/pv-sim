import { useEffect, useMemo, useRef, useState } from 'react';
import type { Layout, Project, SourceHour, TmyHour } from './types';
import { moduleAreaM2, modulePnomWp, MOUNTING_UC } from './types';
import { defaultProject } from './defaults';
import { fitModule, modelVmpAt } from './physics/module';
import type { FitResult } from './physics/module';
import { buildTmy, hoursToTmyDirect } from './weather/tmy';
import { parseTmyFile, serializeTmyCsv } from './weather/tmyFile';
import { tmyQuality } from './weather/quality';
import type { TmyQuality } from './weather/quality';
import { fetchOpenMeteoYears, geocodeSearch, testOpenMeteoKey } from './weather/openMeteo';
import { parsePvgisCsv, classifyPvgisHours } from './weather/pvgis';
import { generateDemoSource } from './weather/demo';
import { lastCompleteYears, standardOffsetHours } from './weather/timeconv';
import { loadWeatherCache, saveWeatherCache, sourceToTuples, tuplesToSource, weatherCacheKey } from './storage/weatherCache';
import { deleteProject, exportProjectJson, importProjectJson, listProjects, loadProject, saveProject } from './storage/projects';
import type { StoredProject } from './storage/projects';
import { clearApiKey, getApiKey, isRemembered, setApiKey } from './storage/apiKey';
import { checkLayout, designTempsFromTmy, vocAtTemp } from './sizing/limits';
import type { DesignTemps, PerModuleAtDesign } from './sizing/limits';
import { searchLayouts } from './sizing/search';
import type { SizingTargetKind } from './sizing/search';
import { runSimulationAsync } from './simulate/client';
import type { SimulationInput } from './simulate/run';
import { SiteScreen } from './ui/Site/SiteScreen';
import type { WeatherState } from './ui/Site/SiteScreen';
import { ArrayScreen } from './ui/Array/ArrayScreen';
import { EquipmentScreen } from './ui/Equipment/EquipmentScreen';
import { SizingScreen, candidateKey } from './ui/Sizing/SizingScreen';
import type { CandidateSort, SimulatedCandidate } from './ui/Sizing/SizingScreen';
import { ResultsScreen } from './ui/Results/ResultsScreen';
import type { RunDisplay } from './ui/Results/ResultsScreen';
import { fmt } from './ui/fields';

type Screen = 'site' | 'array' | 'equipment' | 'sizing' | 'results';

interface WeatherData {
  tmy: TmyHour[];
  source: SourceHour[] | null;
  origin: string;
  warnings: string[];
  builtAtIso: string;
  quality: TmyQuality | null;
}

const SCREENS: { id: Screen; label: string }[] = [
  { id: 'site', label: '1 Site' },
  { id: 'array', label: '2 Array' },
  { id: 'equipment', label: '3 Equipment' },
  { id: 'sizing', label: '4 Sizing' },
  { id: 'results', label: '5 Results' },
];

export default function App() {
  const [project, setProject] = useState<Project>(() => defaultProject());
  const [screen, setScreen] = useState<Screen>('site');
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => getApiKey() ?? '');
  const [rememberKey, setRememberKey] = useState<boolean>(() => isRemembered());
  const [keyTestMessage, setKeyTestMessage] = useState<string | null>(null);

  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [weatherProgress, setWeatherProgress] = useState<string | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [geoResults, setGeoResults] = useState<{ name: string; label: string; latDeg: number; lonDeg: number }[]>([]);

  const [targetKind, setTargetKind] = useState<SizingTargetKind>('kwp');
  const [targetValue, setTargetValue] = useState<number>(10);
  const [candidates, setCandidates] = useState<SimulatedCandidate[]>([]);
  const [sortBy, setSortBy] = useState<CandidateSort>('target');
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [sizingError, setSizingError] = useState<string | null>(null);

  const [runs, setRuns] = useState<RunDisplay[]>([]);
  const [running, setRunning] = useState(false);
  const [resultsError, setResultsError] = useState<string | null>(null);

  const [savedProjects, setSavedProjects] = useState<StoredProject[]>([]);
  const [selectedSavedId, setSelectedSavedId] = useState<string>('');
  const [projectMessage, setProjectMessage] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const currentSavedId = useRef<string | undefined>(undefined);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('pv-sim-theme', theme);
    } catch {
      /* private mode: theme just won't persist */
    }
  }, [theme]);

  useEffect(() => {
    void listProjects().then(setSavedProjects).catch(() => undefined);
  }, []);

  const fit: { fit: FitResult | null; error: string | null } = useMemo(() => {
    try {
      return { fit: fitModule(project.module), error: null };
    } catch (e) {
      return { fit: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [project.module]);

  const design: { temps: DesignTemps; perModule: PerModuleAtDesign; info: string } = useMemo(() => {
    const moduleEffStc = modulePnomWp(project.module) / (1000 * moduleAreaM2(project.module));
    let temps: DesignTemps;
    let info: string;
    if (weather) {
      temps = designTempsFromTmy(weather.tmy, {
        uc: project.array.uc,
        uv: project.array.uv,
        moduleEffStc,
        tMinVocC: weather.quality?.lowestTempWithLightC ?? null,
      });
      info = `Design temperatures from TMY: Voc check at ${fmt(temps.tMinVocC, 1)} °C (coldest hour with light), hot cell ${fmt(temps.tCellHotC, 1)} °C, cold cell ${fmt(temps.tCellColdC, 1)} °C (cell at 1000 W/m², 1 m/s wind).`;
    } else {
      temps = { tMinVocC: -10, tCellHotC: 70, tCellColdC: -10 };
      info = 'No TMY loaded — voltage checks use assumed design temperatures (Voc at −10 °C, hot cell 70 °C, cold cell −10 °C). Build a TMY on the Site screen for site-specific values.';
    }
    const perModule: PerModuleAtDesign = {
      vocAtTminV: vocAtTemp(project.module, temps.tMinVocC),
      vmpAtHotV: fit.fit ? modelVmpAt(fit.fit.model, temps.tCellHotC) : project.module.vmpV * (1 + (project.module.muPmppPctPerK / 100) * (temps.tCellHotC - 25)),
      vmpAtColdV: fit.fit ? modelVmpAt(fit.fit.model, temps.tCellColdC) : project.module.vmpV * (1 + (project.module.muPmppPctPerK / 100) * (temps.tCellColdC - 25)),
    };
    return { temps, perModule, info };
  }, [weather, project.array.uc, project.array.uv, project.module, fit.fit]);

  const manualChecks = useMemo(
    () =>
      checkLayout(project.module, project.inverter, project.layout, design.perModule, {
        availableAreaM2: project.array.availableAreaM2,
        iscSafetyFactor: project.iscSafetyFactor,
        overloadLossPct: null,
      }),
    [project.module, project.inverter, project.layout, project.array.availableAreaM2, project.iscSafetyFactor, design.perModule],
  );

  const sortedCandidates = useMemo(() => {
    const arr = [...candidates];
    if (sortBy === 'yield') arr.sort((a, b) => (b.result?.specificYieldKwhPerKwp ?? -1) - (a.result?.specificYieldKwhPerKwp ?? -1));
    else if (sortBy === 'clipping') arr.sort((a, b) => (a.result?.overloadPctOfGrid ?? Infinity) - (b.result?.overloadPctOfGrid ?? Infinity));
    else arr.sort((a, b) => a.targetDistance - b.targetDistance);
    return arr;
  }, [candidates, sortBy]);

  const patchProject = (patch: Partial<Project>) => setProject((p) => ({ ...p, ...patch }));

  const makeInput = (layout: Layout): SimulationInput | null => {
    if (!weather || !fit.fit) return null;
    return {
      latDeg: project.site.latDeg,
      lonDeg: project.site.lonDeg,
      tmy: weather.tmy,
      array: project.array,
      moduleModel: fit.fit.model,
      module: project.module,
      inverter: project.inverter,
      layout,
    };
  };

  const handleFetchWeather = async (force: boolean) => {
    setWeatherError(null);
    setWeatherBusy(true);
    setWeatherProgress('Preparing…');
    try {
      const years = lastCompleteYears();
      const apiKey = apiKeyInput.trim() ? apiKeyInput.trim() : null;
      const key = weatherCacheKey(project.site.latDeg, project.site.lonDeg, 'era5_seamless', years[0]!, years[years.length - 1]!);
      if (!force) {
        const cached = await loadWeatherCache(key);
        if (cached) {
          const source = tuplesToSource(cached.sourceTuples);
          const tmy = cached.tmyHours;
          const quality = tmyQuality(tmy, cached.months, source, project.site.latDeg, project.site.lonDeg);
          setWeather({ tmy, source, origin: `Open-Meteo ERA5 cache (${years[0]}–${years[years.length - 1]})`, warnings: [], builtAtIso: cached.storedAtIso, quality });
          setWeatherProgress(`Loaded cached weather for ${project.site.name} (stored ${cached.storedAtIso}). Use “Re-download” to refresh.`);
          setWeatherBusy(false);
          return;
        }
      }
      const source = await fetchOpenMeteoYears(project.site.latDeg, project.site.lonDeg, {
        apiKey,
        years,
        onProgress: (p) => setWeatherProgress(`Downloading ${p.year} (${p.doneYears + 1}/${p.totalYears}) from Open-Meteo…`),
      });
      setWeatherProgress('Building TMY (Finkelstein–Schafer selection)…');
      const built = buildTmy(source, project.site.lonDeg);
      const quality = tmyQuality(built.hours, built.months, source, project.site.latDeg, project.site.lonDeg);
      const origin = `Open-Meteo ERA5 ${years[0]}–${years[years.length - 1]} (TMY built in browser)`;
      setWeather({ tmy: built.hours, source, origin, warnings: [], builtAtIso: new Date().toISOString(), quality });
      setWeatherProgress('Saving to IndexedDB cache…');
      await saveWeatherCache({
        key,
        latDeg: project.site.latDeg,
        lonDeg: project.site.lonDeg,
        dataset: 'era5_seamless',
        periodStartYear: years[0]!,
        periodEndYear: years[years.length - 1]!,
        sourceTuples: sourceToTuples(source),
        tmyHours: built.hours,
        months: built.months,
      });
      setWeatherProgress(null);
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e));
      setWeatherProgress(null);
    } finally {
      setWeatherBusy(false);
    }
  };

  const handlePvgisFile = async (file: File) => {
    setWeatherError(null);
    setWeatherBusy(true);
    setWeatherProgress(`Reading ${file.name}…`);
    try {
      const text = await file.text();
      const parsed = parsePvgisCsv(text);
      const kind = classifyPvgisHours(parsed);
      const built = kind === 'series' ? buildTmy(parsed.hours, project.site.lonDeg) : hoursToTmyDirect(parsed.hours, project.site.lonDeg);
      const quality = tmyQuality(built.hours, built.months, kind === 'series' ? parsed.hours : null, project.site.latDeg, project.site.lonDeg);
      setWeather({
        tmy: built.hours,
        source: parsed.hours,
        origin: `PVGIS upload (${file.name}, ${kind === 'series' ? 'multi-year series → TMY built in browser' : 'TMY used as-is'})`,
        warnings: parsed.warnings,
        builtAtIso: new Date().toISOString(),
        quality,
      });
      setWeatherProgress(null);
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e));
      setWeatherProgress(null);
    } finally {
      setWeatherBusy(false);
    }
  };

  const handleSaveTmyFile = () => {
    if (!weather) return;
    const text = serializeTmyCsv({
      site: project.site,
      origin: weather.origin,
      builtAtIso: weather.builtAtIso,
      warnings: weather.warnings,
      months: weather.quality?.months ?? [],
      hours: weather.tmy,
    });
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = weather.builtAtIso.slice(0, 10);
    a.download = `pv-sim-tmy_${project.site.latDeg.toFixed(2)}_${project.site.lonDeg.toFixed(2)}_${stamp}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadTmyFile = async (file: File) => {
    setWeatherError(null);
    setWeatherBusy(true);
    setWeatherProgress(`Reading ${file.name}…`);
    try {
      const parsed = parseTmyFile(await file.text());
      const quality = tmyQuality(parsed.hours, parsed.months, null, parsed.site.latDeg, parsed.site.lonDeg);
      setWeather({
        tmy: parsed.hours,
        source: null,
        origin: `${parsed.origin} (loaded from file ${file.name})`,
        warnings: [
          ...parsed.warnings,
          'Loaded from a TMY file: the multi-year source series is not stored in the file, so no long-term-mean comparison is shown.',
        ],
        builtAtIso: parsed.builtAtIso,
        quality,
      });
      const dLat = Math.abs(parsed.site.latDeg - project.site.latDeg);
      const dLon = Math.abs(parsed.site.lonDeg - project.site.lonDeg);
      if (dLat > 0.05 || dLon > 0.05) {
        patchProject({ site: parsed.site });
        setProjectMessage(
          `Site coordinates set from the TMY file (${parsed.site.name}, ${parsed.site.latDeg.toFixed(3)}°, ${parsed.site.lonDeg.toFixed(3)}°) — sun position and TMY must refer to the same place.`,
        );
      }
      setWeatherProgress(null);
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e));
      setWeatherProgress(null);
    } finally {
      setWeatherBusy(false);
    }
  };

  const handleDemo = () => {
    setWeatherError(null);
    try {
      const source = generateDemoSource(project.site.latDeg, project.site.lonDeg);
      const built = hoursToTmyDirect(source, project.site.lonDeg);
      const quality = tmyQuality(built.hours, built.months, null, project.site.latDeg, project.site.lonDeg);
      setWeather({
        tmy: built.hours,
        source,
        origin: 'Synthetic demo weather (shaped like weather — not real data, do not size a real installation from it)',
        warnings: ['Synthetic demo data: plausible shape only.'],
        builtAtIso: new Date().toISOString(),
        quality,
      });
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleGeocode = async (query: string) => {
    if (!query.trim()) return;
    setWeatherError(null);
    try {
      const results = await geocodeSearch(query.trim());
      setGeoResults(
        results.map((r) => ({
          name: r.name,
          label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
          latDeg: r.latDeg,
          lonDeg: r.lonDeg,
        })),
      );
      if (results.length === 0) setWeatherError('No places matched that name. Enter coordinates manually.');
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleTestKey = async () => {
    const key = apiKeyInput.trim();
    if (!key) {
      setKeyTestMessage('No key entered. Without a key the free Open-Meteo service is used.');
      return;
    }
    setKeyTestMessage('Testing key against the Open-Meteo customer archive API…');
    const res = await testOpenMeteoKey(key);
    setKeyTestMessage(res.message);
  };

  const toggleCompare = (key: string) => {
    setCompareKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 3) return prev;
      return [...prev, key];
    });
  };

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
        let checks: SimulatedCandidate['checks'];
        if (input) {
          result = await runSimulationAsync(input);
          checks = checkLayout(project.module, project.inverter, c.layout, design.perModule, {
            availableAreaM2: project.array.availableAreaM2,
            iscSafetyFactor: project.iscSafetyFactor,
            overloadLossPct: result.overloadPctOfGrid,
            overloadThresholdPct: project.overloadLossThresholdPct,
          });
        } else {
          checks = checkLayout(project.module, project.inverter, c.layout, design.perModule, {
            availableAreaM2: project.array.availableAreaM2,
            iscSafetyFactor: project.iscSafetyFactor,
            overloadLossPct: null,
          });
        }
        sims.push({ key: candidateKey(c.layout), layout: c.layout, kwp: c.kwp, areaM2: c.areaM2, targetDistance: c.targetDistance, checks, result });
      }
      setCandidates(sims);
      setCompareKeys([]);
      setSearchMessage(
        inputlessNote(pre.length) +
          (weather ? ' Tick up to 3 layouts to compare them in Results.' : ' No TMY loaded: candidates are pre-ranked by target only, without simulation.'),
      );
    } catch (e) {
      setSizingError(e instanceof Error ? e.message : String(e));
    } finally {
      setSearching(false);
    }
  };
  const inputlessNote = (n: number) => `Found ${n} candidate layouts (closest to target, blocking checks passed)${weather ? ' and simulated each' : ''}.`;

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
    setRunning(true);
    try {
      const layouts: { label: string; layout: Layout }[] = [{ label: 'Manual layout', layout: project.layout }];
      for (const key of compareKeys) {
        const c = candidates.find((x) => x.key === key);
        if (c) layouts.push({ label: `Compared: ${c.layout.modulesPerString}/string, ${c.layout.totalStrings} strings, ${c.layout.inverterCount} inv.`, layout: c.layout });
      }
      const out: RunDisplay[] = [];
      for (const { label, layout } of layouts) {
        const input = makeInput(layout);
        if (!input) throw new Error('Simulation inputs incomplete (weather or module fit missing).');
        const result = await runSimulationAsync(input);
        out.push({ label, layout, result });
      }
      setRuns(out);
    } catch (e) {
      setResultsError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const refreshSaved = async () => setSavedProjects(await listProjects());

  const handleSaveProject = async () => {
    try {
      const id = await saveProject(project, currentSavedId.current);
      currentSavedId.current = id;
      setSelectedSavedId(id);
      await refreshSaved();
      setProjectMessage(`Saved “${project.name}”${rememberKey ? '' : ''} to IndexedDB on this browser.`);
    } catch (e) {
      setProjectMessage(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleLoadSaved = async (id: string) => {
    setSelectedSavedId(id);
    if (!id) return;
    const rec = await loadProject(id);
    if (rec) {
      setProject(rec.project);
      currentSavedId.current = id;
      setProjectMessage(`Loaded “${rec.project.name}”.`);
    }
  };

  const handleDeleteSaved = async () => {
    if (!selectedSavedId) return;
    await deleteProject(selectedSavedId);
    if (currentSavedId.current === selectedSavedId) currentSavedId.current = undefined;
    setSelectedSavedId('');
    await refreshSaved();
    setProjectMessage('Deleted saved project.');
  };

  const handleExportProject = () => {
    const blob = new Blob([exportProjectJson(project)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^\w-]+/g, '_') || 'pv-sim-project'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProject = async (file: File) => {
    try {
      const imported = importProjectJson(await file.text());
      setProject(imported);
      currentSavedId.current = undefined;
      setProjectMessage(`Imported “${imported.name}”.`);
    } catch (e) {
      setProjectMessage(`Import failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const weatherSummary: WeatherState | null = weather
    ? {
        tmyHoursCount: weather.tmy.length,
        origin: weather.origin,
        quality: weather.quality,
        warnings: weather.warnings,
        builtAtIso: weather.builtAtIso,
      }
    : null;

  const fitSummary = fit.fit
    ? `Fitted: Rs ${fmt(fit.fit.model.rsOhm, 3)} Ω, Rsh(STC) ${fmt(fit.fit.model.rShRefOhm, 0)} Ω, γ ${fmt(fit.fit.model.gammaRef, 3)}, relative efficiency at 200 W/m² ${fmt(fit.fit.relEffAt200 * 100, 2)}%.`
    : null;

  return (
    <div className="app">
      <header className="site-header no-print">
        <div className="brand-row">
          <div className="brand">
            <span className="logo" aria-hidden="true">
              <svg viewBox="0 0 32 32">
                <circle cx="16" cy="12" r="5" fill="white" />
                <g stroke="white" strokeWidth="2" strokeLinecap="round">
                  <line x1="16" y1="2.5" x2="16" y2="5" />
                  <line x1="7.5" y1="12" x2="10" y2="12" />
                  <line x1="24.5" y1="12" x2="22" y2="12" />
                  <line x1="10" y1="6" x2="11.8" y2="7.8" />
                  <line x1="22" y1="6" x2="20.2" y2="7.8" />
                </g>
                <rect x="7" y="21" width="18" height="3" rx="1.5" fill="white" opacity="0.95" />
                <rect x="9.5" y="25.5" width="13" height="2.4" rx="1.2" fill="white" opacity="0.6" />
              </svg>
            </span>
            <span>
              <h1>pv-sim</h1>
              <span className="tag">Grid-connected PV sizing · pre-design estimates · non-commercial</span>
            </span>
          </div>
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {theme === 'light' ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4.2" />
                <line x1="12" y1="2.5" x2="12" y2="5" />
                <line x1="12" y1="19" x2="12" y2="21.5" />
                <line x1="2.5" y1="12" x2="5" y2="12" />
                <line x1="19" y1="12" x2="21.5" y2="12" />
                <line x1="5" y1="5" x2="6.8" y2="6.8" />
                <line x1="17.2" y1="17.2" x2="19" y2="19" />
                <line x1="5" y1="19" x2="6.8" y2="17.2" />
                <line x1="17.2" y1="6.8" x2="19" y2="5" />
              </svg>
            )}
          </button>
        </div>
        <nav className="steps" aria-label="Screens">
          {SCREENS.map((s) => (
            <button key={s.id} type="button" className={screen === s.id ? 'step active' : 'step'} onClick={() => setScreen(s.id)}>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="projectbar">
          <label className="field inline">
            <span>Project</span>
            <input type="text" value={project.name} onChange={(e) => patchProject({ name: e.target.value })} />
          </label>
          <button type="button" onClick={() => void handleSaveProject()}>Save</button>
          <select value={selectedSavedId} onChange={(e) => void handleLoadSaved(e.target.value)} aria-label="Saved projects">
            <option value="">Saved projects…</option>
            {savedProjects.map((sp) => (
              <option key={sp.key} value={sp.key}>{sp.project.name}</option>
            ))}
          </select>
          <button type="button" disabled={!selectedSavedId} onClick={() => void handleDeleteSaved()}>Delete saved</button>
          <button type="button" onClick={handleExportProject}>Export JSON</button>
          <button type="button" onClick={() => importRef.current?.click()}>Import JSON</button>
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportProject(f);
              e.target.value = '';
            }}
          />
        </div>
        {projectMessage ? <div className="notice slim">{projectMessage}</div> : null}
      </header>

      <main>
        {screen === 'site' && (
          <SiteScreen
            site={project.site}
            onSite={(site) => patchProject({ site })}
            apiKey={apiKeyInput}
            onApiKey={(k) => {
              setApiKeyInput(k);
              setApiKey(k || null, rememberKey);
            }}
            rememberKey={rememberKey}
            onRememberKey={(r) => {
              setRememberKey(r);
              if (r) setApiKey(apiKeyInput || null, true);
              else clearApiKey();
              if (apiKeyInput) setApiKey(apiKeyInput, r);
            }}
            onTestKey={() => void handleTestKey()}
            keyTestMessage={keyTestMessage}
            onFetchWeather={(force) => void handleFetchWeather(force)}
            onPvgisFile={(f) => void handlePvgisFile(f)}
            onSaveTmy={handleSaveTmyFile}
            onLoadTmyFile={(f) => void handleLoadTmyFile(f)}
            onUseDemo={handleDemo}
            weatherBusy={weatherBusy}
            weatherProgress={weatherProgress}
            weatherError={weatherError}
            weather={weatherSummary}
            horizon={project.array.horizon}
            onHorizon={(horizon) => patchProject({ array: { ...project.array, horizon } })}
            onGeocode={(q) => void handleGeocode(q)}
            geoResults={geoResults}
          />
        )}
        {screen === 'array' && (
          <ArrayScreen
            array={project.array}
            onChange={(array) => patchProject({ array: { ...array, uc: array.uc } })}
            error={null}
          />
        )}
        {screen === 'equipment' && (
          <EquipmentScreen
            module={project.module}
            onModule={(module) => patchProject({ module })}
            inverter={project.inverter}
            onInverter={(inverter) => patchProject({ inverter })}
            fit={fit.fit}
            fitError={fit.error}
          />
        )}
        {screen === 'sizing' && (
          <SizingScreen
            layout={project.layout}
            onLayout={(layout) => patchProject({ layout })}
            manualChecks={manualChecks}
            designInfo={design.info}
            iscSafetyFactor={project.iscSafetyFactor}
            onIscSafetyFactor={(v) => patchProject({ iscSafetyFactor: v })}
            overloadThresholdPct={project.overloadLossThresholdPct}
            onOverloadThresholdPct={(v) => patchProject({ overloadLossThresholdPct: v })}
            targetKind={targetKind}
            onTargetKind={setTargetKind}
            targetValue={targetValue}
            onTargetValue={setTargetValue}
            onSearch={() => void handleSearch()}
            searching={searching}
            searchMessage={searchMessage}
            candidates={sortedCandidates}
            sortBy={sortBy}
            onSortBy={setSortBy}
            compareKeys={compareKeys}
            onToggleCompare={toggleCompare}
            error={sizingError}
            hasTmy={!!weather}
            hasFit={!!fit.fit}
          />
        )}
        {screen === 'results' && (
          <ResultsScreen
            project={project}
            runs={runs}
            onRun={() => void handleRunResults()}
            running={running}
            error={resultsError}
            weatherOrigin={weather?.origin ?? null}
            weatherWarnings={[...(weather?.warnings ?? []), ...(weather?.quality?.warnings ?? [])]}
            hasTmy={!!weather}
            hasFit={!!fit.fit}
            fitSummary={fitSummary}
          />
        )}
      </main>

      <footer className="no-print">
        <p>
          Pre-design estimates only — not bankable. Weather: Open-Meteo / ERA5 (Copernicus), CC BY 4.0, modified in your browser
          (TMY generation); PVGIS uploads remain under PVGIS terms. Code: PolyForm Noncommercial 1.0.0 — non-commercial use only;
          a paid weather key does not permit commercial use of this app. Everything runs locally; projects and weather cache stay
          in this browser's IndexedDB.
        </p>
        <p className="hint">Local standard time offset for {project.site.lonDeg.toFixed(1)}°E/W: {standardOffsetHours(project.site.lonDeg)} h from UTC. Mounting Uc defaults: free-standing {MOUNTING_UC.freestanding}, partly ventilated {MOUNTING_UC.partlyVentilated}, insulated back {MOUNTING_UC.insulatedBack} W/m²K.</p>
      </footer>
    </div>
  );
}
