/**
 * PVGIS TMY / series CSV import (alternative weather source).
 *
 * Native PVGIS columns: G(h) (GHI), Gb(n) (DNI), Gd(h) (DHI), T2m, RH,
 * WS10m — generic GHI/DNI/DHI headers are accepted too.
 *
 * Time convention: per the PVGIS 5 manual, PVGIS hourly irradiance is the
 * *instantaneous* value at the timestamp plus a site-specific "Irradiance
 * Time Offset" (satellite scan timing, given in the file header, typically
 * ±0.5 h). The slot starts at the timestamp's hour; `timeShiftH` tells the
 * simulation at which instant to evaluate the sun ("time shift").
 *
 * Accepted files: PVGIS TMY CSV (8760/8784 rows, possibly mixed years) or a
 * multi-year PVGIS series CSV. If dew point is absent but relative humidity
 * is present, dew point is derived with the Magnus formula; if neither is
 * present dew point = air temperature (a warning is surfaced).
 */
import type { SourceHour } from '../types';
import { HOUR_MS } from './timeconv';

export interface ParsedPvgis {
  hours: SourceHour[];
  years: number[];
  warnings: string[];
  hasDewPoint: boolean;
  hasDni: boolean;
  hasDhi: boolean;
  /** Irradiance instant minus the middle of the slot, hours ("time shift"). 0 = hourly mean. */
  timeShiftH: number;
}

function parsePvgisTimestamp(raw: string): number | null {
  const s = raw.trim();
  // PVGIS native: 20000101:0000 or 200001010000
  let m = s.match(/^(\d{4})(\d{2})(\d{2})[: ]?(\d{2})(\d{2})$/);
  if (m) return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0));
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function dewPointFromRh(tempC: number, rhPct: number): number {
  const a = 17.27;
  const b = 237.7;
  const alpha = (a * tempC) / (b + tempC) + Math.log(Math.max(0.1, Math.min(100, rhPct)) / 100);
  return (b * alpha) / (a - alpha);
}

function splitLine(line: string): string[] {
  const delim = line.includes(';') && !line.includes(',') ? ';' : line.includes('\t') ? '\t' : ',';
  return line.split(delim).map((c) => c.trim());
}

export function parsePvgisCsv(text: string): ParsedPvgis {
  const lines = text.split(/\r?\n/);
  const warnings: string[] = [];
  const offsetMatch = text.match(/Irradiance Time Offset \(h\):\s*(-?[\d.]+)/i);
  if (offsetMatch) {
    warnings.push(
      `PVGIS irradiance is instantaneous at timestamp + ${offsetMatch[1]} h (file header); the sun position is evaluated at that instant.`,
    );
  }
  let headerIdx = -1;
  let cols: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const low = line.toLowerCase();
    if (/time/i.test(line) && (low.includes('g(h)') || /ghi/i.test(line) || /global/i.test(line))) {
      headerIdx = i;
      cols = splitLine(line.replace(/^#/, ''));
      break;
    }
  }
  if (headerIdx === -1) throw new Error('No PVGIS header line found (expected a "time(UTC),…,G(h),…" or "time,…,GHI,…" header). Is this a PVGIS CSV export?');
  const norm = (c: string) => c.toLowerCase().replace(/\s+/g, '');
  // Exact-token matches first (native PVGIS names), then substring fallbacks.
  const find = (tokens: string[], ...needles: string[]): number => {
    const byToken = cols.findIndex((c) => tokens.includes(norm(c)));
    if (byToken !== -1) return byToken;
    return cols.findIndex((c) => needles.some((n) => c.toLowerCase().includes(n)) && !/wind\s*dir/i.test(c) && !(needles[0] === 'dni' && /wind/i.test(c)));
  };
  const idxTime = find(['time(utc)', 'time', 'timestamp'], 'time', 'date');
  const idxGhi = find(['g(h)', 'ghi'], 'ghi', 'global');
  const idxDni = find(['gb(n)', 'dni'], 'dni', 'beam', 'direct');
  const idxDhi = find(['gd(h)', 'dhi'], 'dhi', 'diffuse');
  const idxWind = find(['ws10m'], 'wind');
  const idxTemp = find(['t2m'], 'temperature', 'temp');
  const idxDew = find([], 'dew');
  const idxRh = find(['rh'], 'humidity');
  if (idxTime === -1 || idxGhi === -1) throw new Error('PVGIS header must contain time and GHI columns.');

  const hours: SourceHour[] = [];
  const years = new Set<number>();
  const minutes = new Set<number>();
  const numAt = (parts: string[], idx: number): number => {
    if (idx === -1) return 0;
    const v = parseFloat((parts[idx] ?? '').replace(/\s+/g, ''));
    return Number.isFinite(v) ? v : 0;
  };
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = splitLine(line);
    const tStart = parsePvgisTimestamp(parts[idxTime] ?? '');
    if (tStart === null) continue;
    const tempC = numAt(parts, idxTemp);
    let dewPointC: number;
    if (idxDew !== -1) dewPointC = numAt(parts, idxDew);
    else if (idxRh !== -1) dewPointC = dewPointFromRh(tempC, numAt(parts, idxRh));
    else dewPointC = tempC;
    years.add(new Date(tStart).getUTCFullYear());
    minutes.add(new Date(tStart).getUTCMinutes());
    hours.push({
      endUtcMs: tStart + HOUR_MS,
      ghi: Math.max(0, numAt(parts, idxGhi)),
      dni: Math.max(0, idxDni === -1 ? 0 : numAt(parts, idxDni)),
      dhi: Math.max(0, idxDhi === -1 ? 0 : numAt(parts, idxDhi)),
      tempC,
      dewPointC,
      windSpeed: Math.max(0, numAt(parts, idxWind)),
    });
  }
  if (hours.length === 0) throw new Error('No data rows found in the PVGIS file.');
  hours.sort((a, b) => a.endUtcMs - b.endUtcMs);
  const hasDewPoint = idxDew !== -1 || idxRh !== -1;
  if (!hasDewPoint) warnings.push('File has no dew-point (or humidity) column: dew point was set to air temperature, so dew-point TMY indices carry no information for this file.');
  if (idxDni === -1) warnings.push('File has no DNI column: DNI is computed from GHI − DHI (Erbs diffuse model when DHI is missing too).');
  if (idxDhi === -1) warnings.push('File has no DHI column: DHI is computed from GHI and DNI (Erbs diffuse model when DNI is missing too).');
  // Instantaneous values: minutes in the timestamp (series) or header offset (TMY).
  const minute = minutes.size === 1 ? [...minutes][0]! : 0;
  const timeShiftH = minute > 0 ? minute / 60 - 0.5 : offsetMatch ? parseFloat(offsetMatch[1]!) - 0.5 : 0;
  return { hours, years: [...years].sort((a, b) => a - b), warnings, hasDewPoint, hasDni: idxDni !== -1, hasDhi: idxDhi !== -1, timeShiftH };
}

/** Multi-year series -> build TMY; single assembled TMY -> use directly. */
export function classifyPvgisHours(parsed: ParsedPvgis): 'series' | 'tmy' {
  return parsed.hours.length >= 10000 && parsed.years.length >= 2 ? 'series' : 'tmy';
}
