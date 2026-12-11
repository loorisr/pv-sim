/**
 * Open-Meteo ERA5 download.
 * - Dataset `era5_seamless` for every year (single source; the default
 *   "best match" changes model in 2017).
 * - Requests in UTC (`timezone=GMT`), one chunk per year plus one day each side.
 * - Time convention applied in convertOpenMeteoHourly (see timeconv.ts).
 * The optional user API key routes to Open-Meteo's customer archive host;
 * the key is never included in error messages.
 */
import type { SourceHour } from '../types';
import { lastCompleteYears } from './timeconv';
import { extraterrestrialIrradiance, sunForInterval } from '../physics/sun';

export const ERA5_MODEL = 'era5_seamless';
export const FREE_ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
export const CUSTOMER_ARCHIVE_URL = 'https://customer-archive-api.open-meteo.com/v1/archive';

export function archiveUrl(apiKey: string | null): string {
  return apiKey ? CUSTOMER_ARCHIVE_URL : FREE_ARCHIVE_URL;
}

export function buildArchiveRequestUrl(
  latDeg: number,
  lonDeg: number,
  startDateIso: string,
  endDateIso: string,
  apiKey: string | null,
): string {
  const params = new URLSearchParams({
    latitude: String(latDeg),
    longitude: String(lonDeg),
    start_date: startDateIso,
    end_date: endDateIso,
    hourly:
      'temperature_2m,dew_point_2m,shortwave_radiation,direct_radiation,diffuse_radiation,wind_speed_10m',
    models: ERA5_MODEL,
    timezone: 'GMT',
    wind_speed_unit: 'ms',
  });
  if (apiKey) params.set('apikey', apiKey);
  return `${archiveUrl(apiKey)}?${params.toString()}`;
}

function isoDateUTC(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Parse an Open-Meteo hourly timestamp (GMT zone, no offset suffix) as UTC. */
export function parseOpenMeteoTime(s: string): number {
  const hasTz = /(Z|[+-]\d{2}:?\d{2})$/.test(s.trim());
  const ms = Date.parse(hasTz ? s : `${s}Z`);
  return ms;
}

export interface OpenMeteoPayload {
  hourly: {
    time: string[];
    temperature_2m?: (number | null)[];
    dew_point_2m?: (number | null)[];
    shortwave_radiation?: (number | null)[];
    direct_radiation?: (number | null)[];
    diffuse_radiation?: (number | null)[];
    wind_speed_10m?: (number | null)[];
  };
}

const num = (v: number | null | undefined, fallback = 0): number =>
  v === null || v === undefined || !Number.isFinite(v) ? fallback : v;

/**
 * Convert one Open-Meteo hourly payload to source slots (endUtcMs = t):
 * irradiance as given (preceding-hour mean), temperature/dew/wind averaged
 * over t-1h and t. Missing values are carried as 0 for irradiance and are
 * replaced by the previous value for temperatures — era5_seamless is
 * expected to have none (spot-checked for Paris; still to verify elsewhere).
 *
 * IMPORTANT (verified against the live API): Open-Meteo/ERA5
 * `direct_radiation` is the beam component on the *horizontal* plane
 * (GHI − DHI exactly), not DNI. When lat/lon are supplied we convert it to
 * direct normal irradiance via DNI = direct_horizontal / sin(sun elevation
 * at t−30min). At very low sun the quotient is unstable and the (tiny)
 * beam energy is dropped.
 */
export function convertOpenMeteoHourly(
  payload: OpenMeteoPayload,
  site?: { latDeg: number; lonDeg: number },
): SourceHour[] {
  const h = payload.hourly;
  const n = h.time.length;
  const out: SourceHour[] = [];
  const avgAt = (arr: (number | null)[] | undefined, i: number): number => {
    if (!arr) return 0;
    const cur = num(arr[i], Number.NaN);
    const prev = i > 0 ? num(arr[i - 1], Number.NaN) : cur;
    if (Number.isFinite(cur) && Number.isFinite(prev)) return (cur + prev) / 2;
    if (Number.isFinite(cur)) return cur;
    if (Number.isFinite(prev)) return prev;
    // Last resort: nearest earlier finite value.
    for (let j = i - 1; j >= 0; j--) {
      const v = num(arr[j], Number.NaN);
      if (Number.isFinite(v)) return v;
    }
    return 0;
  };
  for (let i = 0; i < n; i++) {
    const t = parseOpenMeteoTime(h.time[i]!);
    if (!Number.isFinite(t)) continue;
    const directHorizontal = Math.max(0, num(h.direct_radiation?.[i]));
    let dni = directHorizontal;
    if (site && directHorizontal > 0) {
      const pos = sunForInterval(t - 3600000, t, site.latDeg, site.lonDeg);
      const sinEl = pos.elevationDeg > 0 ? Math.sin((pos.elevationDeg * Math.PI) / 180) : 0;
      dni = sinEl > 0.005 ? Math.min(extraterrestrialIrradiance(t), directHorizontal / sinEl) : 0;
    }
    out.push({
      endUtcMs: t,
      ghi: Math.max(0, num(h.shortwave_radiation?.[i])),
      dni: Math.max(0, dni),
      dhi: Math.max(0, num(h.diffuse_radiation?.[i])),
      tempC: avgAt(h.temperature_2m, i),
      dewPointC: avgAt(h.dew_point_2m, i),
      windSpeed: Math.max(0, avgAt(h.wind_speed_10m, i)),
    });
  }
  return out;
}

export function sanitizeErrorMessage(msg: string, apiKey: string | null): string {
  if (!apiKey) return msg;
  return msg.split(apiKey).join('***');
}

export interface FetchProgress {
  doneYears: number;
  totalYears: number;
  year: number;
  /** Seconds left before retrying, while waiting for the request limit. */
  waitSeconds?: number;
}

type FetchFn = typeof fetch;

const MAX_WAITS = 5;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(id);
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    if (signal?.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'));
      return;
    }
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Download `years` (default: last 20 complete) in yearly chunks, one day of
 * padding on each side, merged and de-duplicated by timestamp. Each year is
 * handed to `saveYear` and taken from `loadYear` when available, so an
 * interrupted download resumes where it stopped. The per-minute request limit
 * is waited out; hourly and daily limits are reported.
 */
export async function fetchOpenMeteoYears(
  latDeg: number,
  lonDeg: number,
  opts: {
    apiKey?: string | null;
    years?: number[];
    fetchFn?: FetchFn;
    onProgress?: (p: FetchProgress) => void;
    loadYear?: (year: number) => Promise<SourceHour[] | null>;
    saveYear?: (year: number, hours: SourceHour[]) => Promise<void>;
    signal?: AbortSignal;
    /** Wait one second (replaced in tests). */
    tick?: () => Promise<void>;
  } = {},
): Promise<SourceHour[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const apiKey = opts.apiKey ?? null;
  const years = opts.years ?? lastCompleteYears();
  const tick = opts.tick ?? (() => delay(1000, opts.signal));
  const byTime = new Map<number, SourceHour>();

  const fetchYear = async (year: number, yi: number): Promise<SourceHour[]> => {
    const startMs = Date.UTC(year, 0, 1) - 86400000;
    const endMs = Date.UTC(year, 11, 31) + 86400000;
    const url = buildArchiveRequestUrl(latDeg, lonDeg, isoDateUTC(startMs), isoDateUTC(endMs), apiKey);
    const progress = { doneYears: yi, totalYears: years.length, year };
    const pause = async (seconds: number) => {
      for (let s = seconds; s > 0; s--) {
        opts.onProgress?.({ ...progress, waitSeconds: s });
        await tick();
      }
      opts.onProgress?.(progress);
    };
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetchFn(url, opts.signal ? { signal: opts.signal } : undefined);
      } catch (e) {
        if (opts.signal?.aborted) throw e;
        if (attempt < 2) {
          await pause(5);
          continue;
        }
        throw new Error(sanitizeErrorMessage(`Network error while downloading ${year} from Open-Meteo: ${String(e)}. The years already received are kept; fetch again to resume.`, apiKey));
      }
      if (res.ok) {
        const payload = (await res.json()) as OpenMeteoPayload;
        if (!payload.hourly?.time?.length) throw new Error(`Open-Meteo returned no hourly data for ${year}.`);
        return convertOpenMeteoHourly(payload, { latDeg, lonDeg });
      }
      let reason = '';
      try {
        const body = (await res.json()) as { reason?: string; error?: string };
        reason = String(body.reason ?? body.error ?? '');
      } catch {
        /* no JSON body */
      }
      if (res.status === 429 && !/hourly|daily|monthly|tomorrow/i.test(reason) && attempt < MAX_WAITS) {
        await pause(61);
        continue;
      }
      const hint = res.status === 429 ? ' The years already received are kept: fetch again later to resume, or upload a PVGIS TMY instead.' : '';
      throw new Error(sanitizeErrorMessage(`Open-Meteo request for ${year} failed (HTTP ${res.status})${reason ? `: ${reason}` : '.'}${hint}`, apiKey));
    }
  };

  for (let yi = 0; yi < years.length; yi++) {
    const year = years[yi]!;
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    opts.onProgress?.({ doneYears: yi, totalYears: years.length, year });
    let hours = (await opts.loadYear?.(year)) ?? null;
    if (!hours) {
      hours = await fetchYear(year, yi);
      await opts.saveYear?.(year, hours);
    }
    for (const hour of hours) byTime.set(hour.endUtcMs, hour);
  }
  opts.onProgress?.({ doneYears: years.length, totalYears: years.length, year: years[years.length - 1]! });
  return [...byTime.values()].sort((a, b) => a.endUtcMs - b.endUtcMs);
}

/** Small probe request used by the "test key" button. Never echoes the key. */
export async function testOpenMeteoKey(apiKey: string, fetchFn: FetchFn = fetch): Promise<{ ok: boolean; message: string }> {
  const url = buildArchiveRequestUrl(48.8566, 2.3522, '2024-01-01', '2024-01-02', apiKey);
  try {
    const res = await fetchFn(url);
    if (res.ok) return { ok: true, message: 'Key accepted by the Open-Meteo archive API. Note: historical data may require a paid (Professional) plan — see the Open-Meteo FAQ.' };
    let reason = '';
    try {
      const body = (await res.json()) as { reason?: string };
      reason = body.reason ?? '';
    } catch { /* ignore */ }
    return { ok: false, message: sanitizeErrorMessage(`Key rejected (HTTP ${res.status})${reason ? `: ${reason}` : ''}. Historical archive access may require the Professional plan.`, apiKey) };
  } catch (e) {
    return { ok: false, message: sanitizeErrorMessage(`Could not reach Open-Meteo: ${String(e)}`, apiKey) };
  }
}

export interface PlaceResult {
  name: string;
  admin1?: string;
  country?: string;
  latDeg: number;
  lonDeg: number;
}

export async function geocodeSearch(query: string, fetchFn: FetchFn = fetch): Promise<PlaceResult[]> {
  const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' });
  const res = await fetchFn(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`);
  if (!res.ok) throw new Error(`Place search failed (HTTP ${res.status}). Enter coordinates manually instead.`);
  const body = (await res.json()) as { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] };
  return (body.results ?? []).map((r) => ({
    name: r.name,
    ...(r.admin1 ? { admin1: r.admin1 } : {}),
    ...(r.country ? { country: r.country } : {}),
    latDeg: r.latitude,
    lonDeg: r.longitude,
  }));
}
