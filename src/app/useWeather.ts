/** Weather state: download, uploads, TMY building, API key. */
import { useState } from 'react';
import type { Project, SourceHour } from '../types';
import { buildTmy, hoursToTmyDirect } from '../weather/tmy';
import type { IndexWeights, TmyMethod } from '../weather/tmy';
import { decompose } from '../physics/decomposition';
import { parseTmyFile, serializeTmyCsv } from '../weather/tmyFile';
import { tmyQuality } from '../weather/quality';
import { fetchOpenMeteoYears, geocodeSearch, testOpenMeteoKey } from '../weather/openMeteo';
import { parsePvgisCsv, classifyPvgisHours } from '../weather/pvgis';
import { generateDemoSource } from '../weather/demo';
import { lastCompleteYears } from '../weather/timeconv';
import { clearPartialYears, loadPartialYear, loadWeatherCache, savePartialYear, saveWeatherCache, sourceToTuples, tuplesToSource, weatherCacheKey } from '../storage/weatherCache';
import type { StoredWeather } from '../storage/projects';
import { clearApiKey, getApiKey, isRemembered, setApiKey } from '../storage/apiKey';
import { downloadText } from '../ui/download';
import { paint } from './paint';

export interface WeatherData extends StoredWeather {
  /** Multi-year source, needed to rebuild the TMY with another method. */
  source: SourceHour[] | null;
}

/** Restores a stored TMY, with its multi-year source when still cached. */
async function restoreWeather(w: StoredWeather): Promise<WeatherData> {
  const cached = w.sourceKey ? await loadWeatherCache(w.sourceKey) : null;
  return { ...w, source: cached ? tuplesToSource(cached.sourceTuples) : null };
}

export function withoutSource(weather: WeatherData): StoredWeather {
  const { source: _source, ...rest } = weather;
  return rest;
}

export function useWeather({ project, patchProject, setProjectMessage }: {
  project: Project;
  patchProject: (patch: Partial<Project>) => void;
  setProjectMessage: (m: string | null) => void;
}) {
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => getApiKey() ?? '');
  const [rememberKey, setRememberKey] = useState<boolean>(() => isRemembered());
  const [keyTestMessage, setKeyTestMessage] = useState<string | null>(null);

  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [weatherProgress, setWeatherProgress] = useState<string | null>(null);
  const [downloadFraction, setDownloadFraction] = useState<number | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [geoResults, setGeoResults] = useState<{ name: string; label: string; latDeg: number; lonDeg: number }[]>([]);

  const [downloadAbort, setDownloadAbort] = useState<AbortController | null>(null);

  const tmyMethod: TmyMethod = project.tmyMethod ?? 'nsrdb';

  const siteMismatch =
    weather && (Math.abs(weather.latDeg - project.site.latDeg) > 0.05 || Math.abs(weather.lonDeg - project.site.lonDeg) > 0.05)
      ? `The loaded weather is for ${weather.latDeg.toFixed(2)}°, ${weather.lonDeg.toFixed(2)}°, not for this site. Fetch or load weather for ${project.site.name}.`
      : null;

  const handleTmyMethod = async (method: TmyMethod, weights?: IndexWeights) => {
    patchProject({ tmyMethod: method, ...(weights ? { tmyWeights: weights } : {}) });
    if (!weather?.source || weather.yearsUsed.length === 0) {
      if (weather) setProjectMessage('The loaded typical year is unchanged: its multi-year data is not available to rebuild it.');
      return;
    }
    setWeatherError(null);
    try {
      await paint();
      const { source, latDeg, lonDeg, timeShiftH } = weather;
      const built = buildTmy(source, lonDeg, { method, ...(weights ? { weights } : {}) });
      const quality = tmyQuality(built.hours, built.months, source, latDeg, lonDeg, timeShiftH);
      setWeather({ ...weather, tmy: built.hours, quality, yearsUsed: built.yearsUsed, builtAtIso: new Date().toISOString() });
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleFetchWeather = async (force: boolean) => {
    setWeatherError(null);
    setWeatherBusy(true);
    setWeatherProgress('Preparing…');
    const place = { latDeg: project.site.latDeg, lonDeg: project.site.lonDeg };
    try {
      const years = lastCompleteYears();
      const apiKey = apiKeyInput.trim() ? apiKeyInput.trim() : null;
      const key = weatherCacheKey(project.site.latDeg, project.site.lonDeg, 'era5_seamless', years[0]!, years[years.length - 1]!);
      if (!force) {
        const cached = await loadWeatherCache(key);
        if (cached) {
          const source = tuplesToSource(cached.sourceTuples);
          // Rebuilt from the cached source: the method may have changed since it was stored.
          setWeatherProgress('Building TMY from cached data…');
          await paint();
          const built = buildTmy(source, project.site.lonDeg, { method: tmyMethod, weights: project.tmyWeights });
          const quality = tmyQuality(built.hours, built.months, source, project.site.latDeg, project.site.lonDeg);
          setWeather({ tmy: built.hours, source, ...place, yearsUsed: built.yearsUsed, timeShiftH: 0, sourceKey: key, origin: `Open-Meteo ERA5 cache (${years[0]}–${years[years.length - 1]})`, warnings: [], builtAtIso: new Date().toISOString(), quality });
          setWeatherProgress(`Loaded cached weather for ${project.site.name} (downloaded ${cached.storedAtIso.slice(0, 10)}). Use “Re-download” to refresh.`);
          setWeatherBusy(false);
          return;
        }
      }
      const abort = new AbortController();
      setDownloadAbort(abort);
      const source = await fetchOpenMeteoYears(project.site.latDeg, project.site.lonDeg, {
        apiKey,
        years,
        signal: abort.signal,
        loadYear: (year) => loadPartialYear(key, year),
        // Only a convenience for resuming: a full disk must not stop the download.
        saveYear: (year, hours) => savePartialYear(key, year, hours).catch(() => undefined),
        onProgress: (p) => {
          setDownloadFraction(p.doneYears / p.totalYears);
          const wait = p.waitSeconds ? ` Request limit or network problem, retrying in ${p.waitSeconds} s.` : '';
          setWeatherProgress(`Downloading ${p.year} (${Math.min(p.doneYears + 1, p.totalYears)}/${p.totalYears}) from Open-Meteo…${wait}`);
        },
      });
      setDownloadAbort(null);
      setWeatherProgress('Building TMY (Finkelstein–Schafer selection)…');
      await paint();
      const built = buildTmy(source, project.site.lonDeg, { method: tmyMethod, weights: project.tmyWeights });
      const quality = tmyQuality(built.hours, built.months, source, project.site.latDeg, project.site.lonDeg);
      const origin = `Open-Meteo ERA5 ${years[0]}–${years[years.length - 1]} (TMY built in browser)`;
      setWeather({ tmy: built.hours, source, ...place, yearsUsed: built.yearsUsed, timeShiftH: 0, sourceKey: key, origin, warnings: [], builtAtIso: new Date().toISOString(), quality });
      setWeatherProgress('Saving to the browser cache…');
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
      })
        .then(() => clearPartialYears(key, years))
        .catch((e) => setProjectMessage(`Weather loaded, but not cached: ${e instanceof Error ? e.message : String(e)}`));
      setWeatherProgress(null);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setWeatherProgress('Download cancelled. The years already received are kept: fetch again to resume.');
      } else {
        setWeatherError(e instanceof Error ? e.message : String(e));
        setWeatherProgress(null);
      }
    } finally {
      setDownloadFraction(null);
      setDownloadAbort(null);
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
      const hours = decompose(parsed.hours, { dni: parsed.hasDni, dhi: parsed.hasDhi }, project.site.latDeg, project.site.lonDeg, parsed.timeShiftH);
      await paint();
      const built = kind === 'series' ? buildTmy(hours, project.site.lonDeg, { method: tmyMethod, weights: project.tmyWeights }) : hoursToTmyDirect(hours, project.site.lonDeg);
      const quality = tmyQuality(built.hours, built.months, kind === 'series' ? hours : null, project.site.latDeg, project.site.lonDeg, parsed.timeShiftH);
      setWeather({
        tmy: built.hours,
        source: kind === 'series' ? hours : null,
        latDeg: project.site.latDeg,
        lonDeg: project.site.lonDeg,
        yearsUsed: built.yearsUsed,
        timeShiftH: parsed.timeShiftH,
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
      timeShiftH: weather.timeShiftH,
    });
    const stamp = weather.builtAtIso.slice(0, 10);
    downloadText(`pv-sim-tmy_${project.site.latDeg.toFixed(2)}_${project.site.lonDeg.toFixed(2)}_${stamp}.csv`, text);
  };

  const handleLoadTmyFile = async (file: File) => {
    setWeatherError(null);
    setWeatherBusy(true);
    setWeatherProgress(`Reading ${file.name}…`);
    try {
      const parsed = parseTmyFile(await file.text());
      const quality = tmyQuality(parsed.hours, parsed.months, null, parsed.site.latDeg, parsed.site.lonDeg, parsed.timeShiftH);
      setWeather({
        tmy: parsed.hours,
        source: null,
        latDeg: parsed.site.latDeg,
        lonDeg: parsed.site.lonDeg,
        yearsUsed: [],
        timeShiftH: parsed.timeShiftH ?? 0,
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
        source: null,
        latDeg: project.site.latDeg,
        lonDeg: project.site.lonDeg,
        yearsUsed: [],
        timeShiftH: 0,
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

  const handleApiKey = (k: string) => {
    setApiKeyInput(k);
    setApiKey(k || null, rememberKey);
  };

  const handleRememberKey = (r: boolean) => {
    setRememberKey(r);
    if (r) setApiKey(apiKeyInput || null, true);
    else clearApiKey();
    if (apiKeyInput) setApiKey(apiKeyInput, r);
  };

  const clearMessages = () => {
    setWeatherError(null);
    setWeatherProgress(null);
  };

  /** Show a stored TMY; the caller decides what to do without one. */
  const restore = async (w: StoredWeather) => {
    const data = await restoreWeather(w);
    clearMessages();
    setWeather(data);
  };

  const clear = () => {
    clearMessages();
    setWeather(null);
  };

  /** The TMY to keep with the project; weather for another place must not be attached to it. */
  const storableWeather = (): StoredWeather | null => (weather && !siteMismatch ? withoutSource(weather) : null);

  return {
    weather, weatherBusy, weatherProgress, weatherError, downloadFraction, geoResults, siteMismatch, tmyMethod,
    apiKeyInput, rememberKey, keyTestMessage,
    cancelDownload: downloadAbort ? () => downloadAbort.abort() : null,
    handleTmyMethod, handleFetchWeather, handlePvgisFile, handleSaveTmyFile, handleLoadTmyFile, handleDemo, handleGeocode,
    handleTestKey, handleApiKey, handleRememberKey, restore, clear, storableWeather,
  };
}

export type WeatherHook = ReturnType<typeof useWeather>;
