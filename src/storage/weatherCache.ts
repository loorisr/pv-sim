/**
 * Weather cache in IndexedDB: generated TMY + 20-year source data,
 * keyed by coordinates, dataset and period. Hours are stored as compact
 * number tuples [endUtcMs, ghi, dni, dhi, tempC, dewPointC, windSpeed].
 */
import type { SourceHour, TmyHour } from '../types';
import type { MonthSelection } from '../weather/tmy';
import { storeDelete, storeGet, storePut } from './db';

export interface WeatherCacheRecord {
  key: string;
  latDeg: number;
  lonDeg: number;
  dataset: string;
  periodStartYear: number;
  periodEndYear: number;
  storedAtIso: string;
  sourceTuples: number[][];
  tmyHours: TmyHour[];
  months: MonthSelection[];
  /** Present when the TMY came from an upload/demo rather than a download. */
  origin?: string;
}

export function weatherCacheKey(latDeg: number, lonDeg: number, dataset: string, periodStartYear: number, periodEndYear: number): string {
  return `${latDeg.toFixed(3)},${lonDeg.toFixed(3)}|${dataset}|${periodStartYear}-${periodEndYear}`;
}

type Tuple = number[];

export function sourceToTuples(hours: SourceHour[]): number[][] {
  return hours.map((h) => [h.endUtcMs, h.ghi, h.dni, h.dhi, h.tempC, h.dewPointC, h.windSpeed]);
}

export function tuplesToSource(tuples: number[][]): SourceHour[] {
  return tuples.map((t: Tuple) => ({
    endUtcMs: t[0]!,
    ghi: t[1]!,
    dni: t[2]!,
    dhi: t[3]!,
    tempC: t[4]!,
    dewPointC: t[5]!,
    windSpeed: t[6]!,
  }));
}

export async function loadWeatherCache(key: string): Promise<WeatherCacheRecord | null> {
  const rec = await storeGet<WeatherCacheRecord>('weather', key);
  return rec ?? null;
}

export async function saveWeatherCache(record: Omit<WeatherCacheRecord, 'storedAtIso'>): Promise<void> {
  await storePut('weather', { ...record, storedAtIso: new Date().toISOString() });
}

/** Years of an unfinished download, kept for a week so that it can resume. */
const PARTIAL_MAX_AGE_MS = 7 * 86400000;
const partialKey = (cacheKey: string, year: number) => `${cacheKey}|part:${year}`;

export async function loadPartialYear(cacheKey: string, year: number): Promise<SourceHour[] | null> {
  const rec = await storeGet<{ storedMs: number; tuples: number[][] }>('weather', partialKey(cacheKey, year));
  return rec && Date.now() - rec.storedMs < PARTIAL_MAX_AGE_MS ? tuplesToSource(rec.tuples) : null;
}

export async function savePartialYear(cacheKey: string, year: number, hours: SourceHour[]): Promise<void> {
  await storePut('weather', { key: partialKey(cacheKey, year), storedMs: Date.now(), tuples: sourceToTuples(hours) });
}

export async function clearPartialYears(cacheKey: string, years: number[]): Promise<void> {
  for (const y of years) await storeDelete('weather', partialKey(cacheKey, y));
}
