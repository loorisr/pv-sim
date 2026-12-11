import { useRef, useState } from 'react';
import type { HorizonPoint, SiteConfig, SourceHour } from '../../types';
import { ERA5_RESOLUTION_NOTE } from '../../weather/quality';
import type { TmyQuality } from '../../weather/quality';
import { INDEX_KEYS, METHOD_WEIGHTS } from '../../weather/tmy';
import type { IndexWeights, TmyMethod } from '../../weather/tmy';
import { ErrorBox, Notice, NumField, Section, SelectField, TextField } from '../fields';
import { TmyPanel } from './TmyPanel';

export interface WeatherState {
  tmyHoursCount: number;
  origin: string;
  quality: TmyQuality | null;
  warnings: string[];
  builtAtIso: string;
  source: SourceHour[] | null;
  yearsUsed: number[];
}

const INDEX_LABELS: Record<keyof IndexWeights, string> = {
  tMax: 'Max temperature', tMin: 'Min temperature', tMean: 'Mean temperature', dewMax: 'Max dew point', dewMin: 'Min dew point', dewMean: 'Mean dew point',
  windMax: 'Max wind', windMean: 'Mean wind', ghiTotal: 'GHI', dniTotal: 'DNI', rhMean: 'Mean humidity',
};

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
  /** The loaded weather belongs to another place. */
  siteMismatch: string | null;
  tmyMethod: TmyMethod;
  tmyWeights: IndexWeights | undefined;
  onTmyMethod: (m: TmyMethod, w?: IndexWeights) => void;
  progress: number | null;
  /** Set while a download can be cancelled. */
  onCancelDownload: (() => void) | null;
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

  const setHorizonPoint = (i: number, patch: Partial<HorizonPoint>) => {
    const next = props.horizon.map((p, j) => (j === i ? { ...p, ...patch } : p));
    props.onHorizon(next);
  };

  return (
    <div className="screen">
      <Section title="Site">
        <TextField label="Place name (for the report)" value={site.name} onChange={(v) => onSite({ ...site, name: v })} />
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
          Typical Meteorological Year in your browser. Results are cached in IndexedDB, so a site is downloaded once; an interrupted download resumes where it stopped.
          “Save TMY as CSV” archives the generated TMY as a CSV file (for another browser, backup, or a spreadsheet);
          “Load TMY file” restores such a file. Loading a file sets the site coordinates stored in it, so sun position
          and TMY stay consistent.
        </p>
        <ErrorBox message={props.weatherError} />
        {props.siteMismatch ? <div className="warn">{props.siteMismatch}</div> : null}
        {props.weatherProgress ? (
          <Notice>
            {props.weatherProgress}
            {props.progress !== null ? <progress value={props.progress} max={1} /> : null}
            {props.onCancelDownload ? <button type="button" className="small" onClick={props.onCancelDownload}>Cancel</button> : null}
          </Notice>
        ) : null}
        <div className="grid2">
          <SelectField<TmyMethod>
            label="Typical-year method"
            value={props.tmyMethod}
            onChange={(m) => props.onTmyMethod(m, m === 'custom' ? props.tmyWeights ?? METHOD_WEIGHTS.nsrdb : undefined)}
            options={[
              { value: 'nsrdb', label: 'NREL NSRDB TMY (default)' },
              { value: 'sandia', label: 'Sandia / TMY2' },
              { value: 'iso', label: 'ISO 15927-4' },
              { value: 'custom', label: 'Custom weights' },
            ]}
            hint="Needs at least 10 consecutive complete years. Changing it rebuilds the typical year from the loaded data."
          />
        </div>
        {props.tmyMethod === 'custom' ? (
          <div className="month-grid">
            {INDEX_KEYS.map((k) => {
              const w = props.tmyWeights ?? METHOD_WEIGHTS.nsrdb;
              return <NumField key={k} label={INDEX_LABELS[k]} value={w[k]} min={0} step={1} onChange={(v) => props.onTmyMethod('custom', { ...w, [k]: Math.max(0, v) })} />;
            })}
          </div>
        ) : null}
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
        <TmyPanel weather={props.weather} lonDeg={site.lonDeg} />
      ) : (
        <Notice>No TMY yet. Fetch weather, upload a PVGIS file, or use the synthetic demo. The Array, Equipment and Sizing screens work without weather; simulation needs a TMY.</Notice>
      )}

      <Section title="Horizon profile (optional)">
        <p className="hint">
          Azimuth/elevation points of distant obstacles. The beam component is removed when the sun is below the profile at
          its azimuth. The diffuse light is reduced by the hidden share of the sky. Leave empty for a flat horizon.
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
