import { useRef, useState } from 'react';
import type { HorizonPoint, SiteConfig } from '../../types';
import { TEST_SITES } from '../../defaults';
import { ERA5_RESOLUTION_NOTE } from '../../weather/quality';
import type { TmyQuality } from '../../weather/quality';
import { ErrorBox, Notice, NumField, Section, TextField, fmt } from '../fields';

export interface WeatherState {
  tmyHoursCount: number;
  origin: string;
  quality: TmyQuality | null;
  warnings: string[];
  builtAtIso: string;
}

export function SiteScreen(props: {
  site: SiteConfig;
  onSite: (s: SiteConfig) => void;
  apiKey: string;
  onApiKey: (k: string) => void;
  rememberKey: boolean;
  onRememberKey: (r: boolean) => void;
  onTestKey: () => void;
  keyTestMessage: string | null;
  onFetchWeather: (force: boolean) => void;
  onPvgisFile: (file: File) => void;
  onSaveTmy: () => void;
  onLoadTmyFile: (file: File) => void;
  onUseDemo: () => void;
  weatherBusy: boolean;
  weatherProgress: string | null;
  weatherError: string | null;
  weather: WeatherState | null;
  horizon: HorizonPoint[];
  onHorizon: (h: HorizonPoint[]) => void;
  onGeocode: (query: string) => void;
  geoResults: { name: string; label: string; latDeg: number; lonDeg: number }[];
}) {
  const [placeQuery, setPlaceQuery] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const tmyFileRef = useRef<HTMLInputElement>(null);
  const { site, onSite } = props;
  const q = props.weather?.quality;

  const setHorizonPoint = (i: number, patch: Partial<HorizonPoint>) => {
    const next = props.horizon.map((p, j) => (j === i ? { ...p, ...patch } : p));
    props.onHorizon(next);
  };

  return (
    <div className="screen">
      <Section title="1 · Site and weather">
        <div className="grid2">
          <TextField label="Place name (for the report)" value={site.name} onChange={(v) => onSite({ ...site, name: v })} />
          <div className="field">
            <span>Test sites</span>
            <div className="row wrap">
              {TEST_SITES.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  className="chip"
                  onClick={() => onSite({ name: s.name, latDeg: s.latDeg, lonDeg: s.lonDeg })}
                >
                  {s.name.split(',')[0]}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="grid2">
          <NumField label="Latitude" suffix="° (negative = south)" value={site.latDeg} onChange={(v) => onSite({ ...site, latDeg: v })} step={0.0001} />
          <NumField label="Longitude" suffix="° (negative = west)" value={site.lonDeg} onChange={(v) => onSite({ ...site, lonDeg: v })} step={0.0001} />
        </div>
        <div className="field">
          <span>Search place (Open-Meteo geocoding)</span>
          <div className="row">
            <input
              type="text"
              value={placeQuery}
              placeholder="e.g. Lyon"
              onChange={(e) => setPlaceQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && props.onGeocode(placeQuery)}
            />
            <button type="button" onClick={() => props.onGeocode(placeQuery)}>Search</button>
          </div>
          {props.geoResults.length > 0 ? (
            <div className="row wrap">
              {props.geoResults.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  className="chip"
                  onClick={() => onSite({ name: r.name, latDeg: r.latDeg, lonDeg: r.lonDeg })}
                >
                  {r.label} ({r.latDeg.toFixed(2)}, {r.lonDeg.toFixed(2)})
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </Section>

      <Section title="Weather source">
        <p className="hint">
          Downloads the last 20 complete years of ERA5 (single dataset for all years, UTC) from Open-Meteo and builds a
          Typical Meteorological Year in your browser. Results are cached in IndexedDB, so a site is downloaded once.
          “Save TMY as CSV” archives the generated TMY as a CSV file (for another browser, backup, or a spreadsheet);
          “Load TMY file” restores such a file. Loading a file sets the site coordinates stored in it, so sun position
          and TMY stay consistent.
        </p>
        <ErrorBox message={props.weatherError} />
        {props.weatherProgress ? <Notice>{props.weatherProgress}</Notice> : null}
        <div className="row wrap">
          <button type="button" className="primary" disabled={props.weatherBusy} onClick={() => props.onFetchWeather(false)}>
            Fetch weather &amp; build TMY
          </button>
          <button type="button" disabled={props.weatherBusy} onClick={() => props.onFetchWeather(true)} title="Ignore the cache and download again">
            Re-download
          </button>
          <button type="button" disabled={props.weatherBusy} onClick={() => fileRef.current?.click()}>
            Upload PVGIS TMY/series CSV…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) props.onPvgisFile(f);
              e.target.value = '';
            }}
          />
          <button type="button" disabled={!props.weather || props.weatherBusy} onClick={props.onSaveTmy} title="Download the current TMY (8760 h + month selection) as a CSV file">
            Save TMY as CSV…
          </button>
          <button type="button" disabled={props.weatherBusy} onClick={() => tmyFileRef.current?.click()} title="Load a TMY CSV file previously saved from pv-sim">
            Load TMY file…
          </button>
          <input
            ref={tmyFileRef}
            type="file"
            accept=".csv,.txt,text/csv,application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) props.onLoadTmyFile(f);
              e.target.value = '';
            }}
          />
          <button type="button" disabled={props.weatherBusy} onClick={props.onUseDemo} title="Synthetic data shaped like weather — for trying the interface only">
            Use synthetic demo weather
          </button>
        </div>
        <div className="field">
          <span>Open-Meteo API key (optional)</span>
          <div className="row">
            <input type="password" value={props.apiKey} placeholder="Leave empty for the free service" onChange={(e) => props.onApiKey(e.target.value)} autoComplete="off" />
            <button type="button" onClick={props.onTestKey}>Test key</button>
          </div>
          <small>
            With a key, requests go to Open-Meteo's customer archive service. Note Open-Meteo's FAQ: historical archive data
            generally needs the Professional plan. The key is never stored in project exports or error messages.
          </small>
          <label className="check">
            <input type="checkbox" checked={props.rememberKey} onChange={(e) => props.onRememberKey(e.target.checked)} />
            Remember on this browser <span className="hint">(stored in localStorage — shared by every site served from the same username.github.io origin)</span>
          </label>
          {props.keyTestMessage ? <Notice>{props.keyTestMessage}</Notice> : null}
        </div>
        <p className="hint">{ERA5_RESOLUTION_NOTE}</p>
      </Section>

      {props.weather ? (
        <Section title="TMY quality">
          <p>
            <strong>{props.weather.origin}</strong> · built {new Date(props.weather.builtAtIso).toLocaleString()} ·{' '}
            {props.weather.tmyHoursCount} hours
          </p>
          {q ? (
            <>
              <table className="table">
                <thead>
                  <tr><th>Month</th><th>Year</th><th>FS weighted score</th></tr>
                </thead>
                <tbody>
                  {q.months.map((m) => (
                    <tr key={m.month}>
                      <td>{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m.month - 1]}</td>
                      <td>{m.year}</td>
                      <td>{m.weightedScore ? m.weightedScore.toFixed(4) : '— (taken as-is)'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <dl className="kv">
                <dt>TMY annual GHI</dt>
                <dd>{fmt(q.tmyAnnualGhiKwhM2, 0)} kWh/m²</dd>
                {q.longTermAnnualGhiKwhM2 ? (
                  <>
                    <dt>Long-term mean GHI</dt>
                    <dd>{fmt(q.longTermAnnualGhiKwhM2, 0)} kWh/m²</dd>
                  </>
                ) : null}
                {q.closureGap !== null ? (
                  <>
                    <dt>Closure gap</dt>
                    <dd>{fmt(q.closureGap * 100, 2)}%</dd>
                  </>
                ) : null}
                {q.lowestTempWithLightC !== null ? (
                  <>
                    <dt>Lowest temp with light (GHI &gt; 10)</dt>
                    <dd>{fmt(q.lowestTempWithLightC, 1)} °C — used for the Voc check</dd>
                  </>
                ) : null}
              </dl>
            </>
          ) : null}
          {[...(q?.warnings ?? []), ...props.weather.warnings].map((w, i) => (
            <div className="warn" key={i}>{w}</div>
          ))}
        </Section>
      ) : (
        <Notice>No TMY yet. Fetch weather, upload a PVGIS file, or use the synthetic demo. The Array, Equipment and Sizing screens work without weather; simulation needs a TMY.</Notice>
      )}

      <Section title="Horizon profile (optional)">
        <p className="hint">
          Azimuth/elevation points of distant obstacles. The beam component is removed when the sun is below the profile at
          its azimuth. Leave empty for a flat horizon. Diffuse radiation is not reduced (simplification).
        </p>
        {props.horizon.map((p, i) => (
          <div className="row horizon-row" key={i}>
            <label className="field inline">
              <span>Azimuth °</span>
              <input type="number" step="any" value={p.azimuthDeg} onChange={(e) => setHorizonPoint(i, { azimuthDeg: e.target.valueAsNumber || 0 })} />
            </label>
            <label className="field inline">
              <span>Elevation °</span>
              <input type="number" step="any" value={p.elevationDeg} onChange={(e) => setHorizonPoint(i, { elevationDeg: e.target.valueAsNumber || 0 })} />
            </label>
            <button type="button" onClick={() => props.onHorizon(props.horizon.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <div className="row wrap">
          <button type="button" onClick={() => props.onHorizon([...props.horizon, { azimuthDeg: 180, elevationDeg: 5 }])}>Add point</button>
          {props.horizon.length > 0 ? (
            <button type="button" onClick={() => props.onHorizon([])}>Flat horizon</button>
          ) : null}
        </div>
      </Section>
    </div>
  );
}
