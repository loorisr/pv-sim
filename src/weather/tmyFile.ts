/**
 * TMY file export/import (Site screen: "Save TMY to file" / "Load TMY file").
 *
 * The automatic IndexedDB weather cache already keeps downloaded weather, but
 * only in the same browser. This versioned JSON format lets the user archive
 * a generated TMY (e.g. from Open-Meteo), move it to another browser, or
 * share it. It stores the assembled 8760 TMY hours plus the month selection
 * (so the quality panel keeps working); the multi-year source series is NOT
 * stored (too large, and not needed for simulation), so long-term-mean
 * statistics are unavailable for loaded files and the quality panel says so.
 */
import type { SiteConfig, TmyHour } from '../types';
import type { MonthSelection } from './tmy';

export const TMY_FILE_FORMAT = 'pv-sim-tmy';
export const TMY_FILE_VERSION = 1;

export interface TmyFileData {
  site: SiteConfig;
  origin: string;
  builtAtIso: string;
  warnings: string[];
  months: MonthSelection[];
  hours: TmyHour[];
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function serializeTmy(data: TmyFileData): string {
  return JSON.stringify(
    {
      format: TMY_FILE_FORMAT,
      version: TMY_FILE_VERSION,
      site: data.site,
      origin: data.origin,
      builtAtIso: data.builtAtIso,
      warnings: data.warnings,
      months: data.months,
      hours: data.hours,
    },
    null,
    2,
  );
}

const INDEX_KEYS = [
  'tMax', 'tMin', 'tMean', 'dewMax', 'dewMin', 'dewMean', 'windMax', 'windMean', 'ghiTotal', 'dniTotal',
] as const;

export function parseTmyFile(text: string): TmyFileData {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('File is not valid JSON — not a pv-sim TMY file. (To use weather from elsewhere, upload a PVGIS CSV on the Site screen.)');
  }
  if (typeof obj !== 'object' || obj === null) throw new Error('Not a pv-sim TMY file (expected a JSON object).');
  const o = obj as Record<string, unknown>;
  if (o.format !== TMY_FILE_FORMAT || o.version !== TMY_FILE_VERSION)
    throw new Error(
      'Not a pv-sim TMY file (expected format "pv-sim-tmy" version 1). Save one with “Save TMY to file”, or upload a PVGIS CSV instead.',
    );

  const siteRaw = o.site as Record<string, unknown> | undefined;
  const latDeg = siteRaw && isFiniteNum(siteRaw.latDeg) ? siteRaw.latDeg : Number.NaN;
  const lonDeg = siteRaw && isFiniteNum(siteRaw.lonDeg) ? siteRaw.lonDeg : Number.NaN;
  if (!Number.isFinite(latDeg) || latDeg < -90 || latDeg > 90 || !Number.isFinite(lonDeg) || lonDeg < -180 || lonDeg > 180)
    throw new Error('TMY file has no valid site coordinates (site.latDeg −90…90, site.lonDeg −180…180).');
  const site: SiteConfig = {
    name: siteRaw && typeof siteRaw.name === 'string' && siteRaw.name ? siteRaw.name : 'Loaded TMY site',
    latDeg,
    lonDeg,
  };

  if (!Array.isArray(o.hours) || o.hours.length !== 8760)
    throw new Error(
      `TMY file must contain exactly 8760 hourly values (found ${Array.isArray(o.hours) ? o.hours.length : 'none'}).`,
    );
  const hours: TmyHour[] = o.hours.map((raw: unknown, i: number) => {
    const r = raw as Record<string, unknown>;
    for (const k of ['ghi', 'dni', 'dhi', 'tempC', 'dewPointC', 'windSpeed'] as const) {
      if (!isFiniteNum(r?.[k])) throw new Error(`TMY file hour ${i} has an invalid ${k} (expected a finite number).`);
    }
    return {
      ghi: Math.max(0, r.ghi as number),
      dni: Math.max(0, r.dni as number),
      dhi: Math.max(0, r.dhi as number),
      tempC: r.tempC as number,
      dewPointC: r.dewPointC as number,
      windSpeed: Math.max(0, r.windSpeed as number),
    };
  });

  if (!Array.isArray(o.months) || o.months.length !== 12)
    throw new Error('TMY file must contain a 12-entry "months" selection (save the file again with “Save TMY to file”).');
  const months: MonthSelection[] = o.months.map((raw: unknown, i: number) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const year = r.year;
    if (!isFiniteNum(year)) throw new Error(`TMY file month entry ${i + 1} has no valid year.`);
    const fsRaw = (r.fsByIndex ?? {}) as Record<string, unknown>;
    const fsByIndex = {} as MonthSelection['fsByIndex'];
    for (const k of INDEX_KEYS) fsByIndex[k] = isFiniteNum(fsRaw[k]) ? (fsRaw[k] as number) : 0;
    const screened = Array.isArray(r.screenedOutYears) ? (r.screenedOutYears as unknown[]).filter(isFiniteNum) : [];
    return {
      month: isFiniteNum(r.month) ? Math.min(12, Math.max(1, Math.round(r.month as number))) : i + 1,
      year: Math.round(year),
      weightedScore: isFiniteNum(r.weightedScore) ? (r.weightedScore as number) : 0,
      fsByIndex,
      screenedOutYears: screened,
    };
  });

  const warnings = Array.isArray(o.warnings) ? (o.warnings as unknown[]).filter((w): w is string => typeof w === 'string') : [];
  return {
    site,
    origin: typeof o.origin === 'string' && o.origin ? o.origin : 'TMY file',
    builtAtIso: typeof o.builtAtIso === 'string' && o.builtAtIso ? o.builtAtIso : new Date().toISOString(),
    warnings,
    months,
    hours,
  };
}
