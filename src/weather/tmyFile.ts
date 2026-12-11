/**
 * TMY file export/import (Site screen: "Save TMY as CSV" / "Load TMY file").
 *
 * The automatic IndexedDB weather cache already keeps downloaded weather, but
 * only in the same browser. This CSV format lets the user archive a generated
 * TMY (e.g. from Open-Meteo), move it to another browser, or inspect/share
 * it with any spreadsheet tool. It stores the assembled 8760 TMY hours plus
 * the month selection (so the quality panel keeps working); the multi-year
 * source series is NOT stored (too large, and not needed for simulation), so
 * long-term-mean statistics are unavailable for loaded files and the quality
 * panel says so.
 *
 * Layout: `#` comment lines carry the metadata (site, origin, month years
 * and scores), then a header row and 8760 hourly rows in local standard time
 * (nominal year 2023, no DST). Values are rounded to 3 decimals — far below
 * any physical significance for weather data. Files saved by the previous
 * JSON version are still accepted (auto-detected by a leading `{`).
 */
import type { SiteConfig, TmyHour } from '../types';
import type { MonthSelection } from './tmy';

export const TMY_CSV_FORMAT_TAG = 'pv-sim TMY, format csv/1';
const LEGACY_JSON_FORMAT = 'pv-sim-tmy';
const LEGACY_JSON_VERSION = 1;

export interface TmyFileData {
  site: SiteConfig;
  origin: string;
  builtAtIso: string;
  warnings: string[];
  months: MonthSelection[];
  hours: TmyHour[];
  timeShiftH?: number;
}

/** Shortest exact decimal text (also normalizes -0 to "0"). */
const num = (v: number): string => String(Object.is(v, -0) ? 0 : Math.round(v * 1000) / 1000);

export function serializeTmyCsv(data: TmyFileData): string {
  const lines: string[] = [
    `# ${TMY_CSV_FORMAT_TAG}`,
    `# site_name: ${data.site.name}`,
    `# latitude: ${data.site.latDeg}`,
    `# longitude: ${data.site.lonDeg}`,
    `# origin: ${data.origin}`,
    `# built_at: ${data.builtAtIso}`,
    `# month_years: ${data.months.map((m) => `${m.month}=${m.year}`).join(';')}`,
    `# month_scores: ${data.months.map((m) => `${m.month}=${m.weightedScore.toFixed(6)}`).join(';')}`,
  ];
  const screened = data.months
    .filter((m) => m.screenedOutYears.length > 0)
    .map((m) => `${m.month}=${m.screenedOutYears.join(',')}`)
    .join(';');
  if (screened) lines.push(`# month_screened_out: ${screened}`);
  if (data.timeShiftH) lines.push(`# time_shift_h: ${data.timeShiftH}`);
  if (data.warnings.length > 0) lines.push(`# warnings: ${data.warnings.join(' | ')}`);
  lines.push('local_time,ghi_wm2,dni_wm2,dhi_wm2,temp_c,dew_point_c,wind_speed_ms');
  for (let i = 0; i < data.hours.length; i++) {
    const h = data.hours[i]!;
    const t = new Date(Date.UTC(2023, 0, 1) + i * 3600000).toISOString().slice(0, 16);
    lines.push(`${t},${num(h.ghi)},${num(h.dni)},${num(h.dhi)},${num(h.tempC)},${num(h.dewPointC)},${num(h.windSpeed)}`);
  }
  return lines.join('\n') + '\n';
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function metaValue(comments: string[], key: string): string | null {
  const prefix = `# ${key}:`;
  const line = comments.find((l) => l.toLowerCase().startsWith(prefix));
  return line ? line.slice(prefix.length).trim() : null;
}

function parseMonthMap(raw: string, what: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const part of raw.split(';')) {
    const m = part.trim().match(/^(\d{1,2})=(.+)$/);
    if (!m) throw new Error(`TMY file has a malformed "${what}" entry ("${part.trim()}"). Save the file again with “Save TMY as CSV”.`);
    map.set(parseInt(m[1]!, 10), m[2]!.trim());
  }
  return map;
}

export function parseTmyCsv(text: string): TmyFileData {
  const lines = text.split(/\r?\n/);
  const comments = lines.filter((l) => l.trimStart().startsWith('#'));
  if (!comments.some((l) => l.includes(TMY_CSV_FORMAT_TAG)))
    throw new Error('Not a pv-sim TMY file (missing the "pv-sim TMY, format csv/1" marker). Save one with “Save TMY as CSV”, or upload a PVGIS CSV instead.');

  const latRaw = metaValue(comments, 'latitude');
  const lonRaw = metaValue(comments, 'longitude');
  const latDeg = latRaw !== null ? parseFloat(latRaw) : Number.NaN;
  const lonDeg = lonRaw !== null ? parseFloat(lonRaw) : Number.NaN;
  if (!Number.isFinite(latDeg) || latDeg < -90 || latDeg > 90 || !Number.isFinite(lonDeg) || lonDeg < -180 || lonDeg > 180)
    throw new Error('TMY file has no valid site coordinates (# latitude −90…90, # longitude −180…180).');
  const siteName = metaValue(comments, 'site_name');
  const site: SiteConfig = { name: siteName || 'Loaded TMY site', latDeg, lonDeg };

  const yearsRaw = metaValue(comments, 'month_years');
  if (!yearsRaw) throw new Error('TMY file is missing the "# month_years" metadata. Save the file again with “Save TMY as CSV”.');
  const yearByMonth = parseMonthMap(yearsRaw, 'month_years');
  const scoresRaw = metaValue(comments, 'month_scores');
  const scoreByMonth = scoresRaw ? parseMonthMap(scoresRaw, 'month_scores') : new Map<number, string>();
  const screenedRaw = metaValue(comments, 'month_screened_out');
  const screenedByMonth = screenedRaw ? parseMonthMap(screenedRaw, 'month_screened_out') : new Map<number, string>();

  const headerIdx = lines.findIndex((l) => !l.trimStart().startsWith('#') && l.trim() !== '');
  if (headerIdx === -1) throw new Error('TMY file has no data header row.');
  const cols = lines[headerIdx]!.split(',').map((c) => c.trim().toLowerCase());
  const colIdx = (name: string): number => {
    const i = cols.indexOf(name);
    if (i === -1) throw new Error(`TMY file header is missing the "${name}" column. Save the file again with “Save TMY as CSV”.`);
    return i;
  };
  const iTime = colIdx('local_time');
  const iGhi = colIdx('ghi_wm2');
  const iDni = colIdx('dni_wm2');
  const iDhi = colIdx('dhi_wm2');
  const iTemp = colIdx('temp_c');
  const iDew = colIdx('dew_point_c');
  const iWind = colIdx('wind_speed_ms');

  const rows = lines.slice(headerIdx + 1).filter((l) => l.trim() !== '');
  if (rows.length !== 8760) throw new Error(`TMY file must contain exactly 8760 hourly rows (found ${rows.length}).`);

  const hours: TmyHour[] = rows.map((line, i) => {
    const parts = line.split(',');
    const expected = new Date(Date.UTC(2023, 0, 1) + i * 3600000).toISOString().slice(0, 16);
    if ((parts[iTime] ?? '').trim() !== expected)
      throw new Error(`TMY file row ${i + 1}: expected timestamp ${expected}, found "${(parts[iTime] ?? '').trim()}". Rows must be consecutive hours of local standard time.`);
    const vals = [iGhi, iDni, iDhi, iTemp, iDew, iWind].map((c) => parseFloat((parts[c] ?? '').trim()));
    const names = ['ghi_wm2', 'dni_wm2', 'dhi_wm2', 'temp_c', 'dew_point_c', 'wind_speed_ms'];
    vals.forEach((v, k) => {
      if (!Number.isFinite(v)) throw new Error(`TMY file row ${i + 1} has an invalid ${names[k]} (expected a finite number).`);
    });
    return {
      ghi: Math.max(0, vals[0]!),
      dni: Math.max(0, vals[1]!),
      dhi: Math.max(0, vals[2]!),
      tempC: vals[3]!,
      dewPointC: vals[4]!,
      windSpeed: Math.max(0, vals[5]!),
    };
  });

  const months: MonthSelection[] = [];
  for (let m = 1; m <= 12; m++) {
    const yearRaw = yearByMonth.get(m);
    const year = yearRaw !== undefined ? parseInt(yearRaw, 10) : Number.NaN;
    if (!Number.isFinite(year)) throw new Error(`TMY file "# month_years" has no valid year for month ${m}.`);
    const scoreRaw = scoreByMonth.get(m);
    const screened = (screenedByMonth.get(m) ?? '').split(',').map((s) => parseInt(s.trim(), 10)).filter((y) => Number.isFinite(y));
    months.push({
      month: m,
      year,
      weightedScore: scoreRaw !== undefined ? parseFloat(scoreRaw) || 0 : 0,
      fsByIndex: {
        tMax: 0, tMin: 0, tMean: 0, dewMax: 0, dewMin: 0,
        dewMean: 0, windMax: 0, windMean: 0, ghiTotal: 0, dniTotal: 0,
      },
      screenedOutYears: screened,
    });
  }

  const warningsRaw = metaValue(comments, 'warnings');
  const warnings = warningsRaw ? warningsRaw.split('|').map((w) => w.trim()).filter((w) => w !== '') : [];
  const origin = metaValue(comments, 'origin');
  const builtAt = metaValue(comments, 'built_at');
  return {
    site,
    origin: origin || 'TMY file',
    builtAtIso: builtAt || new Date().toISOString(),
    warnings,
    months,
    hours,
    timeShiftH: parseFloat(metaValue(comments, 'time_shift_h') ?? '0') || 0,
  };
}

/** Auto-detecting entry point: CSV, plus the previous JSON version (leading `{`). */
export function parseTmyFile(text: string): TmyFileData {
  if (text.trimStart().startsWith('{')) return parseLegacyTmyJson(text);
  return parseTmyCsv(text);
}

const INDEX_KEYS = [
  'tMax', 'tMin', 'tMean', 'dewMax', 'dewMin', 'dewMean', 'windMax', 'windMean', 'ghiTotal', 'dniTotal',
] as const;

/** Reader for files saved by pv-sim before the CSV switch (format "pv-sim-tmy" version 1). */
function parseLegacyTmyJson(text: string): TmyFileData {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('File is not a pv-sim TMY file. Save one with “Save TMY as CSV”, or upload a PVGIS CSV instead.');
  }
  if (typeof obj !== 'object' || obj === null) throw new Error('Not a pv-sim TMY file (expected a JSON object).');
  const o = obj as Record<string, unknown>;
  if (o.format !== LEGACY_JSON_FORMAT || o.version !== LEGACY_JSON_VERSION)
    throw new Error('Not a pv-sim TMY file (unrecognized JSON format). Save one with “Save TMY as CSV”, or upload a PVGIS CSV instead.');

  const siteRaw = o.site as Record<string, unknown> | undefined;
  const latDeg = siteRaw && isFiniteNum(siteRaw.latDeg) ? siteRaw.latDeg : Number.NaN;
  const lonDeg = siteRaw && isFiniteNum(siteRaw.lonDeg) ? siteRaw.lonDeg : Number.NaN;
  if (!Number.isFinite(latDeg) || latDeg < -90 || latDeg > 90 || !Number.isFinite(lonDeg) || lonDeg < -180 || lonDeg > 180)
    throw new Error('TMY file has no valid site coordinates.');
  const site: SiteConfig = {
    name: siteRaw && typeof siteRaw.name === 'string' && siteRaw.name ? siteRaw.name : 'Loaded TMY site',
    latDeg,
    lonDeg,
  };

  if (!Array.isArray(o.hours) || o.hours.length !== 8760)
    throw new Error(`TMY file must contain exactly 8760 hourly values (found ${Array.isArray(o.hours) ? o.hours.length : 'none'}).`);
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
    throw new Error('TMY file must contain a 12-entry "months" selection.');
  const months: MonthSelection[] = o.months.map((raw: unknown, i: number) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    if (!isFiniteNum(r.year)) throw new Error(`TMY file month entry ${i + 1} has no valid year.`);
    const fsRaw = (r.fsByIndex ?? {}) as Record<string, unknown>;
    const fsByIndex = {} as MonthSelection['fsByIndex'];
    for (const k of INDEX_KEYS) fsByIndex[k] = isFiniteNum(fsRaw[k]) ? (fsRaw[k] as number) : 0;
    const screened = Array.isArray(r.screenedOutYears) ? (r.screenedOutYears as unknown[]).filter(isFiniteNum) : [];
    return {
      month: isFiniteNum(r.month) ? Math.min(12, Math.max(1, Math.round(r.month as number))) : i + 1,
      year: Math.round(r.year),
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
