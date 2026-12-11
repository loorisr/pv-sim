/**
 * Hourly consumption. People live by the wall clock (time zone, daylight
 * saving) whereas the TMY runs on solar standard time: everything here is
 * returned in TMY order, after conversion through the project's time zone.
 */
import type { SelfUseConfig, TmyHour } from '../types';
import { HOUR_MS, standardOffsetHours } from '../weather/timeconv';

const YEAR_START = Date.UTC(2023, 0, 1);
const HOURS = 8760;

export function isValidTimeZone(tz: unknown): tz is string {
  try {
    return typeof tz === 'string' && tz !== '' && !!new Intl.DateTimeFormat('en-GB', { timeZone: tz });
  } catch {
    return false;
  }
}

/** Offset of the wall clock from UTC, hours, as a function of the instant. */
function clockOffset(timeZone: string): (utcMs: number) => number {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  });
  return (utcMs) => {
    const p: Record<string, number> = {};
    for (const { type, value } of f.formatToParts(utcMs)) p[type] = Number(value);
    return (Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute) - Math.floor(utcMs / 60000) * 60000) / HOUR_MS;
  };
}

export interface ClockHour {
  month: number; // 1-12
  hour: number; // 0-23
  weekend: boolean;
}

/** Wall-clock hour of every TMY slot. */
export function clockHours(timeZone: string, lonDeg: number): ClockHour[] {
  const offsetAt = clockOffset(timeZone);
  const start = YEAR_START - standardOffsetHours(lonDeg) * HOUR_MS;
  const out: ClockHour[] = [];
  for (let d = 0; d < HOURS / 24; d++) {
    const day = start + d * 24 * HOUR_MS;
    const a = offsetAt(day);
    const same = a === offsetAt(day + 23 * HOUR_MS); // no clock change that day
    for (let h = 0; h < 24; h++) {
      const t = day + h * HOUR_MS;
      const c = new Date(t + (same ? a : offsetAt(t)) * HOUR_MS);
      out.push({ month: c.getUTCMonth() + 1, hour: c.getUTCHours(), weekend: c.getUTCDay() % 6 === 0 });
    }
  }
  return out;
}

/** Generic shapes (assumptions, not measurements): relative power per clock hour. */
const HOUSEHOLD = [0.6, 0.5, 0.45, 0.45, 0.45, 0.5, 0.8, 1.1, 1, 0.9, 0.85, 0.9, 1.15, 1.05, 0.9, 0.85, 0.9, 1.1, 1.4, 1.7, 1.7, 1.4, 1.1, 0.8];
const HOUSEHOLD_WEEKEND = [0.65, 0.55, 0.5, 0.45, 0.45, 0.45, 0.55, 0.8, 1.1, 1.25, 1.25, 1.3, 1.45, 1.35, 1.2, 1.1, 1.1, 1.2, 1.4, 1.65, 1.65, 1.4, 1.1, 0.85];
const HOUSEHOLD_MONTHS = [1.15, 1.1, 1.05, 0.98, 0.93, 0.9, 0.88, 0.85, 0.95, 1.02, 1.08, 1.16];
const HEATING_BASE_C = 15;

/** Consumption of each TMY hour, kWh. */
export function hourlyLoad(cfg: SelfUseConfig, tmy: TmyHour[], latDeg: number, lonDeg: number): Float64Array {
  const out = new Float64Array(HOURS);
  if (cfg.profile === 'file' && cfg.loadUtcW) {
    const off = standardOffsetHours(lonDeg);
    for (let i = 0; i < HOURS; i++) out[i] = cfg.loadUtcW[(((i - off) % HOURS) + HOURS) % HOURS]! / 1000;
    return out;
  }
  const addScaled = (kwh: number, weight: (i: number) => number) => {
    const w = Float64Array.from({ length: HOURS }, (_, i) => weight(i));
    const total = w.reduce((a, b) => a + b, 0);
    if (total > 0 && kwh > 0) for (let i = 0; i < HOURS; i++) out[i]! += (kwh * w[i]!) / total;
  };
  const clock = clockHours(cfg.timeZone, lonDeg);
  addScaled(cfg.annualKwh, (i) => {
    const c = clock[i]!;
    if (cfg.profile === 'flat') return 1;
    if (cfg.profile === 'daytime') return !c.weekend && c.hour >= 8 && c.hour < 18 ? 1 : 0.2;
    const month = (c.month - 1 + (latDeg < 0 ? 6 : 0)) % 12;
    return (c.weekend ? HOUSEHOLD_WEEKEND : HOUSEHOLD)[c.hour]! * HOUSEHOLD_MONTHS[month]!;
  });
  addScaled(cfg.heatingKwh, (i) => Math.max(0, HEATING_BASE_C - tmy[i]!.tempC));
  return out;
}

export interface LoadFile {
  /** Mean power of each UTC hour of a non-leap year, W. */
  loadUtcW: number[];
  annualKwh: number;
  notes: string[];
}

const STAMP = /^"?(?:(\d{4})-(\d\d)-(\d\d)|(\d\d)\/(\d\d)\/(\d{4}))[T ](\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?"?$/;

/**
 * Measured load curve (e.g. the Enedis export): rows with a date-time and a
 * value in W, kW, Wh or kWh, at steps of one hour or less. When it spans more
 * than a year the most recent values are used, not averages, which would hide
 * the peaks. A single column of 8760 values is accepted too (clock time).
 */
export function parseLoadCsv(text: string, timeZone: string): LoadFile {
  const offsetAt = clockOffset(timeZone);
  const toUtc = (naive: number) => naive - offsetAt(naive - offsetAt(naive) * HOUR_MS) * HOUR_MS;
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const sep = lines.some((l) => l.includes(';')) ? ';' : lines.some((l) => l.includes('\t')) ? '\t' : ',';
  const num = (s: string | undefined): number => {
    const t = (s ?? '').trim().replace(/^"|"$/g, '').replace(/\s/g, '').replace(',', '.');
    return t === '' ? NaN : Number(t);
  };

  let header = '';
  const rows: { naive: number; utc: number; v: number }[] = [];
  const bare: number[] = [];
  for (const line of lines) {
    const cells = line.split(sep).map((c) => c.trim());
    const k = cells.findIndex((c) => STAMP.test(c));
    if (k < 0) {
      if (cells.length === 1 && Number.isFinite(num(cells[0]))) bare.push(num(cells[0]));
      else if (rows.length === 0) header += ` ${line}`;
      continue;
    }
    const v = cells.slice(k + 1).map(num).find(Number.isFinite);
    if (v === undefined) continue;
    const m = STAMP.exec(cells[k]!)!;
    const naive = Date.UTC(Number(m[1] ?? m[6]), Number(m[2] ?? m[5]) - 1, Number(m[3] ?? m[4]), Number(m[7]), Number(m[8]));
    let utc: number;
    if (m[9] === 'Z') utc = naive;
    else if (m[9]) {
      const digits = m[9].replace(':', '');
      utc = naive - (digits[0] === '-' ? -1 : 1) * (Number(digits.slice(1, 3)) + Number(digits.slice(3)) / 60) * HOUR_MS;
    } else utc = toUtc(naive);
    rows.push({ naive, utc, v });
  }

  const notes: string[] = [];
  const sum = new Float64Array(HOURS);
  const count = new Float64Array(HOURS);
  const finish = (): LoadFile => {
    if (sum.some((v, i) => v < 0 || (count[i]! > 0 && !Number.isFinite(v)))) throw new Error('The load file contains negative consumption.');
    const known = count.reduce((a, c) => a + (c > 0 ? 1 : 0), 0);
    if (known < 0.9 * HOURS) throw new Error(`The load file covers ${Math.round((known / HOURS) * 100)}% of a year; at least 90% is needed.`);
    // Missing hours: mean of the same hour of the day over the neighbouring days.
    const loadUtcW = Array.from({ length: HOURS }, (_, i) => {
      if (count[i]! > 0) return Math.round(sum[i]! / count[i]!);
      let s = 0;
      let n = 0;
      for (let d = 1; d <= 60 && n < 4; d++)
        for (const j of [i - 24 * d, i + 24 * d]) {
          const q = ((j % HOURS) + HOURS) % HOURS;
          if (count[q]! > 0) {
            s += sum[q]! / count[q]!;
            n++;
          }
        }
      return n > 0 ? Math.round(s / n) : 0;
    });
    if (known < HOURS) notes.push(`${HOURS - known} missing hours were filled from neighbouring days.`);
    return { loadUtcW, annualKwh: loadUtcW.reduce((a, b) => a + b, 0) / 1000, notes };
  };

  if (rows.length === 0 && bare.length === HOURS) {
    const kwh = bare.reduce((a, b) => a + b, 0) / HOURS < 50; // a mean under 50 W would be under 440 kWh a year
    notes.push(`8760 values without dates, read as ${kwh ? 'kWh' : 'W'} from 1 January in clock time.`);
    bare.forEach((v, i) => {
      const u = ((Math.floor((toUtc(YEAR_START + i * HOUR_MS) - YEAR_START) / HOUR_MS) % HOURS) + HOURS) % HOURS;
      sum[u]! += v * (kwh ? 1000 : 1);
      count[u]!++;
    });
    return finish();
  }
  if (rows.length < 100) throw new Error('No load curve found: expected rows with a date-time and a value, or 8760 values.');

  rows.sort((a, b) => a.utc - b.utc);
  const gaps = rows.slice(1).map((r, i) => r.utc - rows[i]!.utc).filter((g) => g > 0).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)] ?? 0;
  if (!(step > 0 && step <= HOUR_MS)) throw new Error('The load file needs one value per hour or finer; daily totals cannot be used.');
  const unit = /kwh/i.test(header) ? 'kWh' : /\bWh\b/i.test(header) ? 'Wh' : /\bkW\b/i.test(header) ? 'kW' : 'W';
  const perHour = HOUR_MS / step;
  const toW = { kWh: 1000 * perHour, Wh: perHour, kW: 1000, W: 1 }[unit];
  // Starting exactly at midnight: stamps mark the start of each interval; otherwise (Enedis) its end.
  const startStamped = rows[0]!.naive % (24 * HOUR_MS) === 0;
  notes.push(`${rows.length} values every ${Math.round(step / 60000)} min, in ${unit}, stamped at the ${startStamped ? 'start' : 'end'} of each interval.`);

  const hourly = new Map<number, { s: number; n: number }>();
  for (const r of rows) {
    const h = Math.floor((r.utc - (startStamped ? 0 : step)) / HOUR_MS);
    const e = hourly.get(h) ?? { s: 0, n: 0 };
    e.s += r.v * toW;
    e.n++;
    hourly.set(h, e);
  }
  for (const [h, e] of [...hourly].sort((a, b) => a[0] - b[0])) {
    const d = new Date(h * HOUR_MS);
    if (d.getUTCMonth() === 1 && d.getUTCDate() === 29) continue;
    const i = (Date.UTC(2023, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()) - YEAR_START) / HOUR_MS;
    sum[i] = e.s / e.n; // later years replace earlier ones
    count[i] = 1;
  }
  return finish();
}
