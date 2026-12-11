/**
 * TMY generation (standard "TMY generation algorithms"): daily indices,
 * Finkelstein–Schafer statistic per month, weighted sum, method-specific
 * selection, concatenation and interpolation at month boundaries.
 *  - nsrdb / sandia / custom: best 5 re-ranked by closeness to the long-term
 *    mean and median, then filtered on runs of extremes. The run criteria are
 *    not published; the NREL TMY3 persistence rule is used.
 *  - iso (15927-4): best 3, then mean wind speed closest to the long term.
 * At least 10 consecutive complete years are required. Feb 29 is dropped.
 */
import type { SourceHour, TmyHour } from '../types';
import { MONTH_DAYS_NONLEAP, HOUR_MS, localStartParts, monthStartIndex, standardOffsetHours, tmyIndex } from './timeconv';

export interface DailyIndices {
  tMax: number;
  tMin: number;
  tMean: number;
  dewMax: number;
  dewMin: number;
  dewMean: number;
  windMax: number;
  windMean: number;
  ghiTotal: number;
  dniTotal: number;
  rhMean: number;
}

export const INDEX_KEYS: (keyof DailyIndices)[] = [
  'tMax', 'tMin', 'tMean', 'dewMax', 'dewMin', 'dewMean', 'windMax', 'windMean', 'ghiTotal', 'dniTotal', 'rhMean',
];

export type IndexWeights = Record<keyof DailyIndices, number>;
export type TmyMethod = 'nsrdb' | 'sandia' | 'iso' | 'custom';

export const MIN_TMY_YEARS = 10;
/** Standard weight table; only ratios matter (the weighted sum is normalised). */
export const METHOD_WEIGHTS: Record<Exclude<TmyMethod, 'custom'>, IndexWeights> = {
  nsrdb: { tMax: 1, tMin: 1, tMean: 2, dewMax: 1, dewMin: 1, dewMean: 2, windMax: 1, windMean: 1, ghiTotal: 5, dniTotal: 5, rhMean: 0 },
  sandia: { tMax: 1, tMin: 1, tMean: 2, dewMax: 1, dewMin: 1, dewMean: 2, windMax: 2, windMean: 2, ghiTotal: 12, dniTotal: 0, rhMean: 0 },
  iso: { tMax: 0, tMin: 0, tMean: 1, dewMax: 0, dewMin: 0, dewMean: 0, windMax: 0, windMean: 0, ghiTotal: 1, dniTotal: 0, rhMean: 1 },
};

export interface TmyOptions {
  method?: TmyMethod;
  /** Used by method 'custom'. */
  weights?: IndexWeights;
}

function weightsFor(opts: TmyOptions): IndexWeights {
  const m = opts.method ?? 'nsrdb';
  const w = m === 'custom' ? opts.weights ?? METHOD_WEIGHTS.nsrdb : METHOD_WEIGHTS[m];
  if (!(INDEX_KEYS.reduce((t, k) => t + Math.max(0, w[k] ?? 0), 0) > 0)) throw new Error('Custom TMY weights: at least one weight must be positive.');
  return w;
}

export interface MonthSelection {
  month: number;
  year: number;
  weightedScore: number;
  /** Finkelstein–Schafer score per index. */
  fsByIndex: Partial<Record<keyof DailyIndices, number>>;
  /** True when the abnormal-run screening rejected this candidate (diagnostic). */
  screenedOutYears: number[];
}

export interface TmyResult {
  hours: TmyHour[];
  months: MonthSelection[];
  offsetHours: number;
  filledHours: number;
  /** Years the selection was made from (empty for ready-made TMYs). */
  yearsUsed: number[];
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!;
};
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const percentile = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx]!;
};
const std = (xs: number[]): number => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
/** Fraction of values <= x (empirical CDF). xs must be sorted. */
function cdfAt(sortedXs: number[], x: number): number {
  let lo = 0;
  let hi = sortedXs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedXs[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo / sortedXs.length;
}

/** Relative humidity (%) from temperature and dew point (Magnus). */
export function relativeHumidity(tempC: number, dewPointC: number): number {
  const e = (t: number) => Math.exp((17.27 * t) / (237.7 + t));
  return Math.min(100, (100 * e(dewPointC)) / e(tempC));
}

export interface DayRecord {
  year: number;
  month: number;
  day: number;
  indices: DailyIndices;
  hours: { hour: number; rec: SourceHour }[];
}

/** Group source hours into local-standard-time days (Feb 29 dropped). */
export function groupDays(source: SourceHour[], offsetHours: number): DayRecord[] {
  const byKey = new Map<string, DayRecord>();
  const sorted = [...source].sort((a, b) => a.endUtcMs - b.endUtcMs);
  for (const rec of sorted) {
    const p = localStartParts(rec.endUtcMs, offsetHours);
    if (p.month === 2 && p.day === 29) continue;
    const key = `${p.year}-${p.month}-${p.day}`;
    let day = byKey.get(key);
    if (!day) {
      day = {
        year: p.year,
        month: p.month,
        day: p.day,
        indices: { tMax: -Infinity, tMin: Infinity, tMean: 0, dewMax: -Infinity, dewMin: Infinity, dewMean: 0, windMax: -Infinity, windMean: 0, ghiTotal: 0, dniTotal: 0, rhMean: 0 },
        hours: [],
      };
      byKey.set(key, day);
    }
    day.hours.push({ hour: p.hour, rec });
  }
  const days: DayRecord[] = [];
  for (const day of byKey.values()) {
    if (day.hours.length < 20) continue; // incomplete day: not usable for indices or TMY months
    let tSum = 0, dewSum = 0, windSum = 0, rhSum = 0;
    for (const { rec } of day.hours) {
      day.indices.tMax = Math.max(day.indices.tMax, rec.tempC);
      day.indices.tMin = Math.min(day.indices.tMin, rec.tempC);
      day.indices.dewMax = Math.max(day.indices.dewMax, rec.dewPointC);
      day.indices.dewMin = Math.min(day.indices.dewMin, rec.dewPointC);
      day.indices.windMax = Math.max(day.indices.windMax, rec.windSpeed);
      tSum += rec.tempC;
      dewSum += rec.dewPointC;
      rhSum += relativeHumidity(rec.tempC, rec.dewPointC);
      windSum += rec.windSpeed;
      day.indices.ghiTotal += rec.ghi;
      day.indices.dniTotal += rec.dni;
    }
    const n = day.hours.length;
    day.indices.tMean = tSum / n;
    day.indices.dewMean = dewSum / n;
    day.indices.rhMean = rhSum / n;
    day.indices.windMean = windSum / n;
    days.push(day);
  }
  return days.sort((a, b) => a.year - b.year || a.month - b.month || a.day - b.day);
}

/** Lengths of the runs (>= 1 day) of consecutive values satisfying `predicate`. */
function runLengths(values: number[], predicate: (v: number) => boolean): number[] {
  const runs: number[] = [];
  let cur = 0;
  for (const v of [...values, null]) {
    if (v !== null && predicate(v)) cur++;
    else if (cur > 0) {
      runs.push(cur);
      cur = 0;
    }
  }
  return runs;
}

/** Longest stretch of consecutive years having (almost) every day of the year. */
export function consecutiveCompleteYears(days: DayRecord[]): number[] {
  const count = new Map<number, number>();
  for (const d of days) count.set(d.year, (count.get(d.year) ?? 0) + 1);
  // One day of slack: UTC files lose a few hours at one end in local time.
  const years = [...count].filter(([, n]) => n >= 364).map(([y]) => y).sort((a, b) => a - b);
  let best: number[] = [];
  let cur: number[] = [];
  for (const y of years) {
    cur = cur.length && y === cur[cur.length - 1]! + 1 ? [...cur, y] : [y];
    if (cur.length >= best.length) best = cur;
  }
  return best;
}

function selectMonth(
  month: number,
  daysByYear: Map<number, DayRecord[]>,
  method: TmyMethod,
  weights: IndexWeights,
): MonthSelection {
  const weightSum = INDEX_KEYS.reduce((t, k) => t + Math.max(0, weights[k] ?? 0), 0);
  const weightOf = (k: keyof DailyIndices) => Math.max(0, weights[k] ?? 0) / weightSum;
  const years = [...daysByYear.keys()].sort((a, b) => a - b);
  // Long-term pools per index.
  const longTerm: Record<keyof DailyIndices, number[]> = {} as never;
  for (const k of INDEX_KEYS) longTerm[k] = [];
  for (const y of years) for (const d of daysByYear.get(y)!) for (const k of INDEX_KEYS) longTerm[k].push(d.indices[k]);
  const sortedLongTerm: Record<keyof DailyIndices, number[]> = {} as never;
  for (const k of INDEX_KEYS) sortedLongTerm[k] = [...longTerm[k]].sort((a, b) => a - b);

  interface Cand { year: number; ws: number; fs: Record<keyof DailyIndices, number>; }
  const cands: Cand[] = years.map((year) => {
    const days = daysByYear.get(year)!;
    const fs = {} as Record<keyof DailyIndices, number>;
    let ws = 0;
    for (const k of INDEX_KEYS) {
      const sortedYear = [...days.map((d) => d.indices[k])].sort((a, b) => a - b);
      let sum = 0;
      for (const d of days) {
        sum += Math.abs(cdfAt(sortedYear, d.indices[k]) - cdfAt(sortedLongTerm[k], d.indices[k]));
      }
      fs[k] = days.length ? sum / days.length : 0;
      ws += weightOf(k) * fs[k];
    }
    return { year, ws, fs };
  });
  cands.sort((a, b) => a.ws - b.ws);
  if (method === 'iso') {
    const ltWind = mean(longTerm.windMean);
    const windGap = (year: number) => Math.abs(mean(daysByYear.get(year)!.map((d) => d.indices.windMean)) - ltWind);
    const best = cands.slice(0, 3).sort((a, b) => windGap(a.year) - windGap(b.year))[0]!;
    return { month, year: best.year, weightedScore: best.ws, fsByIndex: best.fs, screenedOutYears: [] };
  }
  const top5 = cands.slice(0, 5);

  // Step 6: rank the five by closeness to long-term mean and median.
  const ltMean: Record<string, number> = {};
  const ltMedian: Record<string, number> = {};
  const scale: Record<string, number> = {};
  for (const k of INDEX_KEYS) {
    ltMean[k] = mean(longTerm[k]);
    ltMedian[k] = median(longTerm[k]);
    scale[k] = std(longTerm[k]) || Math.abs(median(longTerm[k])) || 1;
  }
  const closeness = (year: number): number => {
    const days = daysByYear.get(year)!;
    let s = 0;
    for (const k of INDEX_KEYS) {
      if (weightOf(k) === 0) continue;
      const vals = days.map((d) => d.indices[k]);
      s += weightOf(k) * (Math.abs(mean(vals) - ltMean[k]!) + Math.abs(median(vals) - ltMedian[k]!)) / scale[k]!;
    }
    return s;
  };
  const ranked = [...top5].sort((a, b) => closeness(a.year) - closeness(b.year));

  // Step 7: persistence (NREL TMY3): among the five, drop the month with the
  // longest run, the one with the most runs, and any with none. Runs: daily
  // mean temperature above P67 or below P33, daily GHI below P33.
  const p33T = percentile(longTerm.tMean, 33);
  const p67T = percentile(longTerm.tMean, 67);
  const p33G = percentile(longTerm.ghiTotal, 33);
  const runStats = ranked.map((c) => {
    const days = daysByYear.get(c.year)!;
    const t = days.map((d) => d.indices.tMean);
    const g = days.map((d) => d.indices.ghiTotal);
    const runs = [...runLengths(t, (v) => v > p67T), ...runLengths(t, (v) => v < p33T), ...runLengths(g, (v) => v < p33G)];
    return { cand: c, count: runs.length, longest: Math.max(0, ...runs) };
  });
  const maxLen = Math.max(...runStats.map((x) => x.longest));
  const maxCount = Math.max(...runStats.map((x) => x.count));
  // A tie is not evidence that one month is atypical: only a strict maximum is dropped.
  const unique = (key: 'longest' | 'count', v: number) => runStats.filter((x) => x[key] === v).length === 1;
  const kept = runStats.filter(
    (x) => x.count > 0 && !(x.longest === maxLen && unique('longest', maxLen)) && !(x.count === maxCount && unique('count', maxCount)),
  );
  const pool = kept.length > 0 && ranked.length >= 5 ? kept.map((x) => x.cand) : ranked;
  const screenedOutYears = ranked.filter((c) => !pool.includes(c)).map((c) => c.year);

  const chosen = pool[0] ?? ranked[0] ?? cands[0]!;
  return { month, year: chosen.year, weightedScore: chosen.ws, fsByIndex: chosen.fs, screenedOutYears };
}

/** Fill any missing TMY slots by linear interpolation (circular), counting them. */
function fillMissing(hours: (TmyHour | null)[]): { filled: TmyHour[]; filledCount: number } {
  const n = hours.length;
  let filledCount = 0;
  const out: TmyHour[] = new Array(n);
  // Find a known anchor first.
  let anchor = hours.findIndex((h) => h !== null);
  if (anchor === -1) throw new Error('TMY assembly produced no hours.');
  for (let i = 0; i < n; i++) {
    if (hours[i]) {
      out[i] = hours[i]!;
      anchor = i;
      continue;
    }
    // Search forward for the next known value.
    let next = i + 1;
    while (next < i + n && hours[next % n] === null) next++;
    const nextRec = hours[next % n]!;
    const prevRec = out[anchor]!;
    const span = next - anchor;
    const t = (i - anchor) / span;
    const lerp = (a: number, b: number) => a + t * (b - a);
    out[i] = {
      ghi: lerp(prevRec.ghi, nextRec.ghi),
      dni: lerp(prevRec.dni, nextRec.dni),
      dhi: lerp(prevRec.dhi, nextRec.dhi),
      tempC: lerp(prevRec.tempC, nextRec.tempC),
      dewPointC: lerp(prevRec.dewPointC, nextRec.dewPointC),
      windSpeed: lerp(prevRec.windSpeed, nextRec.windSpeed),
    };
    filledCount++;
  }
  return { filled: out, filledCount };
}

/** 6-hour inter-month interpolation of temp/dew/wind around each month boundary (circular). */
export function smoothBoundaries(hours: TmyHour[], monthYears?: number[]): TmyHour[] {
  const orig = hours.map((h) => ({ ...h }));
  const out = hours.map((h) => ({ ...h }));
  const n = hours.length;
  const boundaries: number[] = [];
  // Two months taken from the same year join without a discontinuity.
  for (let m = 2; m <= 12; m++) if (!monthYears || monthYears[m - 1] !== monthYears[m - 2]) boundaries.push(monthStartIndex(m));
  boundaries.push(0);
  for (const b of boundaries) {
    const leftAnchor = orig[((b - 6) % n + n) % n]!;
    const rightAnchor = orig[(b + 6) % n]!;
    for (let k = 0; k < 12; k++) {
      const idx = (((b - 6 + k) % n) + n) % n;
      const alpha = k / 12;
      out[idx]!.tempC = (1 - alpha) * leftAnchor.tempC + alpha * rightAnchor.tempC;
      out[idx]!.dewPointC = (1 - alpha) * leftAnchor.dewPointC + alpha * rightAnchor.dewPointC;
      out[idx]!.windSpeed = (1 - alpha) * leftAnchor.windSpeed + alpha * rightAnchor.windSpeed;
    }
  }
  return out;
}

/**
 * Build a TMY from multi-year source hours (local standard time by longitude).
 * Uses the longest run of consecutive complete years; throws below 10 (standard rule).
 */
export function buildTmy(source: SourceHour[], lonDeg: number, opts: TmyOptions = {}): TmyResult {
  const weights = weightsFor(opts);
  const offsetHours = standardOffsetHours(lonDeg);
  const allDays = groupDays(source, offsetHours);
  const yearsUsed = consecutiveCompleteYears(allDays);
  if (yearsUsed.length < MIN_TMY_YEARS)
    throw new Error(`TMY generation needs at least ${MIN_TMY_YEARS} consecutive complete years of weather data; found ${yearsUsed.length}. Choose a longer period, or upload a ready-made PVGIS TMY instead.`);
  const days = allDays.filter((d) => yearsUsed.includes(d.year));

  const assembled: (TmyHour | null)[] = new Array(8760).fill(null);
  const months: MonthSelection[] = [];
  for (let month = 1; month <= 12; month++) {
    const daysByYear = new Map<number, DayRecord[]>();
    for (const d of days) {
      if (d.month !== month) continue;
      if (!daysByYear.has(d.year)) daysByYear.set(d.year, []);
      daysByYear.get(d.year)!.push(d);
    }
    // A candidate year-month needs at least 28 days present.
    for (const [y, ds] of daysByYear) if (ds.length < 28) daysByYear.delete(y);
    if (daysByYear.size === 0) throw new Error(`No usable data for month ${month} in any year.`);
    const selection = selectMonth(month, daysByYear, opts.method ?? 'nsrdb', weights);
    months.push(selection);
    for (const day of daysByYear.get(selection.year)!) {
      for (const { hour, rec } of day.hours) {
        const idx = tmyIndex(month, day.day, hour);
        if (idx === null) continue;
        assembled[idx] = {
          ghi: rec.ghi,
          dni: rec.dni,
          dhi: rec.dhi,
          tempC: rec.tempC,
          dewPointC: rec.dewPointC,
          windSpeed: rec.windSpeed,
        };
      }
    }
  }
  const { filled, filledCount } = fillMissing(assembled);
  return { hours: smoothBoundaries(filled, months.map((m) => m.year)), months, offsetHours, filledHours: filledCount, yearsUsed };
}

/**
 * Use already-assembled TMY-like hours directly (PVGIS TMY upload, demo data):
 * map each hour by its local-standard month/day/hour, drop Feb 29, fill gaps.
 */
export function hoursToTmyDirect(source: SourceHour[], lonDeg: number): TmyResult {
  const offsetHours = standardOffsetHours(lonDeg);
  const assembled: (TmyHour | null)[] = new Array(8760).fill(null);
  const yearByMonth = new Map<number, number>();
  for (const rec of source) {
    const p = localStartParts(rec.endUtcMs, offsetHours);
    const idx = tmyIndex(p.month, p.day, p.hour);
    if (idx === null) continue;
    assembled[idx] = {
      ghi: rec.ghi,
      dni: rec.dni,
      dhi: rec.dhi,
      tempC: rec.tempC,
      dewPointC: rec.dewPointC,
      windSpeed: rec.windSpeed,
    };
    if (!yearByMonth.has(p.month)) yearByMonth.set(p.month, p.year);
  }
  const present = assembled.filter((h) => h !== null).length;
  if (present < 8000)
    throw new Error(`Uploaded file covers only ${present} of 8760 TMY hours. Upload a full PVGIS TMY (8760 hours) or a multi-year series.`);
  const { filled, filledCount } = fillMissing(assembled);
  const months: MonthSelection[] = [];
  for (let m = 1; m <= 12; m++) {
    months.push({
      month: m,
      year: yearByMonth.get(m) ?? 2023,
      weightedScore: 0,
      fsByIndex: { tMax: 0, tMin: 0, tMean: 0, dewMax: 0, dewMin: 0, dewMean: 0, windMax: 0, windMean: 0, ghiTotal: 0, dniTotal: 0 },
      screenedOutYears: [],
    });
  }
  return { hours: filled, months, offsetHours, filledHours: filledCount, yearsUsed: [] };
}

/** Group source hours by local year for quality statistics (complete years only). */
export function completeLocalYears(source: SourceHour[], lonDeg: number): Map<number, SourceHour[]> {
  const offsetHours = standardOffsetHours(lonDeg);
  const byYear = new Map<number, SourceHour[]>();
  for (const rec of source) {
    const p = localStartParts(rec.endUtcMs, offsetHours);
    const isLeapDay = p.month === 2 && p.day === 29;
    if (!byYear.has(p.year)) byYear.set(p.year, []);
    if (!isLeapDay) byYear.get(p.year)!.push(rec);
  }
  for (const [y, hs] of byYear) if (hs.length < 8500) byYear.delete(y);
  return byYear;
}

export { HOUR_MS };
