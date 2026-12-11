/**
 * Time conventions (PLAN §3.2), all in one place:
 * - Everything is requested/kept in UTC.
 * - Open-Meteo irradiance at timestamp t is the mean of the preceding hour
 *   (t-1h, t]; the sun position for that slot is evaluated at t-30min.
 * - Temperature/wind/dew point are instantaneous at t: a slot uses the
 *   average of t-1h and t.
 * - Calendar months/days for TMY work use local standard time:
 *   offset = round(lon/15) hours from UTC, no daylight saving.
 */

export const HOUR_MS = 3600000;

export function standardOffsetHours(lonDeg: number): number {
  const off = Math.round(lonDeg / 15);
  return Math.min(14, Math.max(-12, off));
}

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23, start of the interval in local standard time
}

/** Local standard-time parts of the *start* of the slot ending at `endUtcMs`. */
export function localStartParts(endUtcMs: number, offsetHours: number): LocalParts {
  const startLocalMs = endUtcMs + offsetHours * HOUR_MS - HOUR_MS;
  const d = new Date(startLocalMs);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
  };
}

export const MONTH_DAYS_NONLEAP = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function monthStartIndex(month: number): number {
  let s = 0;
  for (let m = 1; m < month; m++) s += MONTH_DAYS_NONLEAP[m - 1]! * 24;
  return s;
}

/** TMY hour index (0..8759) for a local standard-time slot. Returns null for Feb 29. */
export function tmyIndex(month: number, day: number, hour: number): number | null {
  if (month === 2 && day === 29) return null;
  if (month === 2 && day > 28) return null;
  return monthStartIndex(month) + (day - 1) * 24 + hour;
}

/** UTC instant of the midpoint of TMY slot `index`, for sun-position evaluation. */
export function tmySlotMidpointUtcMs(index: number, offsetHours: number): number {
  // Typical non-leap year 2023 keeps day-of-year alignment with the slot index.
  return Date.UTC(2023, 0, 1) + index * HOUR_MS - offsetHours * HOUR_MS + HOUR_MS / 2;
}

/** Local standard-time parts from a TMY index. */
export function tmyIndexParts(index: number): { month: number; day: number; hour: number } {
  let month = 1;
  let rem = index;
  while (rem >= MONTH_DAYS_NONLEAP[month - 1]! * 24) {
    rem -= MONTH_DAYS_NONLEAP[month - 1]! * 24;
    month++;
  }
  return { month, day: Math.floor(rem / 24) + 1, hour: rem % 24 };
}

/** Last 20 complete calendar years (PLAN §3.1), e.g. in 2026 -> 2006..2025. */
export function lastCompleteYears(now = new Date(), count = 20): number[] {
  const endYear = now.getUTCFullYear() - 1;
  const startYear = endYear - count + 1;
  const years: number[] = [];
  for (let y = startYear; y <= endYear; y++) years.push(y);
  return years;
}
