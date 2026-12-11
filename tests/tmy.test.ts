import { describe, expect, it } from 'vitest';
import { METHOD_WEIGHTS, buildTmy, smoothBoundaries } from '../src/weather/tmy';
import type { SourceHour, TmyHour } from '../src/types';

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_BASE_TEMP = [-2, 0, 4, 9, 14, 18, 21, 20, 16, 11, 5, 0];
const MONTH_PEAK_GHI = [180, 300, 480, 650, 800, 880, 860, 760, 600, 420, 240, 150];

/**
 * Synthetic years (lon=0 => UTC = local standard time).
 * Year index `targetIdx` has an undisturbed January; every other year is
 * shifted in temperature (+0.4 K/yr step) and GHI scale in all months.
 * Hence the Finkelstein–Schafer selection for January must pick targetIdx.
 * Feb 29 (leap years) carries absurd values and must be dropped.
 */
function syntheticSource(yearsCount: number, targetIdx: number): SourceHour[] {
  const startYear = 2012;
  const out: SourceHour[] = [];
  const isLeap = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  for (let yi = 0; yi < yearsCount; yi++) {
    const year = startYear + yi;
    const jump = yi - targetIdx;
    for (let month = 1; month <= 12; month++) {
      const daysInMonth = month === 2 && isLeap(year) ? 29 : MONTH_DAYS[month - 1]!;
      for (let day = 1; day <= daysInMonth; day++) {
        const feb29 = month === 2 && day === 29;
        const janTarget = month === 1 && yi === targetIdx;
        const tempOffset = janTarget ? 0 : jump * 0.4;
        const ghiScale = janTarget ? 1 : 1 + jump * 0.06;
        const weekly = 1 + 0.12 * Math.sin(day * 2.7);
        for (let hour = 0; hour < 24; hour++) {
          const bell = hour >= 7 && hour <= 18 ? Math.sin((Math.PI * (hour - 6)) / 13) : 0;
          const ghi = Math.max(0, MONTH_PEAK_GHI[month - 1]! * bell * weekly * ghiScale);
          const temp = feb29 ? 99 : MONTH_BASE_TEMP[month - 1]! + tempOffset + 3 * Math.sin(((hour - 9) / 24) * 2 * Math.PI) + ((day * 7 + hour) % 5) * 0.3;
          out.push({
            endUtcMs: Date.UTC(year, month - 1, day, hour + 1),
            ghi: feb29 ? 5000 : ghi,
            dni: ghi * 0.7,
            dhi: ghi * 0.3,
            tempC: temp,
            dewPointC: temp - 4 + (janTarget ? 0 : jump * 0.2),
            windSpeed: 3 + ((day + hour) % 4) * 0.5 + (janTarget ? 0 : Math.abs(jump) * 0.1),
          });
        }
      }
    }
  }
  return out;
}

describe('TMY generation', () => {
  // 11 years: offsets are symmetric (−5…+5) around the target year, so the
  // target year is the median/typical year the FS statistics must select.
  const TARGET = 5;
  const START = 2012;
  const tmy = buildTmy(syntheticSource(11, TARGET), 0);

  it('produces 8760 hours', () => {
    expect(tmy.hours).toHaveLength(8760);
  });

  it('selects the known January year exactly', () => {
    const jan = tmy.months.find((m) => m.month === 1)!;
    expect(jan.year).toBe(START + TARGET);
  });

  it('drops Feb 29 (absurd values absent, February has 672 hours)', () => {
    const feb = tmy.hours.slice(744, 744 + 672);
    expect(feb).toHaveLength(672);
    expect(Math.max(...feb.map((h) => h.tempC))).toBeLessThan(50);
    expect(Math.max(...feb.map((h) => h.ghi))).toBeLessThan(2000);
  });

  it('requires 10 consecutive complete years (standard rule)', () => {
    expect(() => buildTmy(syntheticSource(9, 4), 0)).toThrow(/at least 10 consecutive/);
    const gap = syntheticSource(12, 5).filter((h) => new Date(h.endUtcMs - 3600000).getUTCFullYear() !== 2018);
    expect(() => buildTmy(gap, 0)).toThrow(/found 6/);
  });

  it('ISO, Sandia and custom methods run', () => {
    const src = syntheticSource(11, TARGET);
    // The run filter may drop the target itself, never push the choice far from it.
    expect(Math.abs(buildTmy(src, 0, { method: 'sandia' }).months[0]!.year - START - TARGET)).toBeLessThanOrEqual(1);
    // ISO: the long-term wind mean exceeds the target year's, so a windier year among the best 3 wins.
    const isoYear = buildTmy(src, 0, { method: 'iso' }).months[0]!.year;
    expect(isoYear).not.toBe(START + TARGET);
    expect(Math.abs(isoYear - START - TARGET)).toBeLessThanOrEqual(2);
    expect(() => buildTmy(src, 0, { method: 'custom', weights: { ...METHOD_WEIGHTS.iso, tMean: 0, ghiTotal: 0, rhMean: 0 } })).toThrow(/weight/);
    expect(buildTmy(src, 0, { method: 'iso' }).yearsUsed).toHaveLength(11);
  });

  it('weight tables sum as published', () => {
    const sum = (w: object) => Object.values(w).reduce((a, b) => a + b, 0);
    expect(sum(METHOD_WEIGHTS.nsrdb)).toBe(20);
    expect(sum(METHOD_WEIGHTS.sandia)).toBe(24);
    expect(sum(METHOD_WEIGHTS.iso)).toBe(3);
  });
});

describe('inter-month smoothing', () => {
  it('smooths temperature across a boundary but leaves irradiance untouched', () => {
    const hours: TmyHour[] = Array.from({ length: 8760 }, (_, i) => ({
      ghi: i < 720 ? 100 : 800,
      dni: 50,
      dhi: 30,
      tempC: i < 720 ? 0 : 12,
      dewPointC: i < 720 ? -2 : 5,
      windSpeed: i < 720 ? 2 : 6,
    }));
    const smoothed = smoothBoundaries(hours);
    expect(smoothed.map((h) => h.ghi)).toEqual(hours.map((h) => h.ghi));
    const near = smoothed.slice(714, 726).map((h) => h.tempC);
    for (let i = 1; i < near.length; i++) expect(near[i]!).toBeGreaterThanOrEqual(near[i - 1]!);
    expect(near[0]).toBeCloseTo(0, 5);
    expect(smoothed[725]!.tempC).toBeCloseTo(12, 5);
  });
});
