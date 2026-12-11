/**
 * TMY quality indicators shown to the user.
 */
import type { SourceHour, TmyHour } from '../types';
import { sunForInterval, sunPosition } from '../physics/sun';
import { completeLocalYears } from './tmy';
import { HOUR_MS, localStartParts, standardOffsetHours, tmyIndexParts, tmySlotMidpointUtcMs } from './timeconv';
import type { MonthSelection } from './tmy';

export interface TmyQuality {
  months: MonthSelection[];
  /** TMY annual GHI, kWh/m². */
  tmyAnnualGhiKwhM2: number;
  /** 20-year mean annual GHI, kWh/m² (null for direct TMY uploads). */
  longTermAnnualGhiKwhM2: number | null;
  /** (TMY - long-term) / long-term, fraction. Warn above 2%. */
  ghiDeviation: number | null;
  /** Annual closure gap |ΣGHI − Σ(DHI + DNI·sinEl)| / ΣGHI. Warn above 2%. */
  closureGap: number | null;
  /** Lowest temperature with GHI > 10 W/m² in the record (cold-Voc check rule). */
  lowestTempWithLightC: number | null;
  warnings: string[];
  /** Monthly totals/means, TMY vs long-term (null without a multi-year source). */
  monthly: { tmyGhi: number[]; longTermGhi: number[] | null; tmyTemp: number[]; longTermTemp: number[] | null };
}

export const ERA5_RESOLUTION_NOTE =
  'ERA5 irradiance is modelled on a ~25 km grid: it is a regional estimate, not a site measurement. Compare with PVGIS for important decisions.';

export function tmyQuality(
  tmy: TmyHour[],
  months: MonthSelection[],
  source: SourceHour[] | null,
  latDeg: number,
  lonDeg: number,
  timeShiftH = 0,
): TmyQuality {
  const warnings: string[] = [];
  const tmyAnnualGhi = tmy.reduce((s, h) => s + h.ghi, 0) / 1000;

  let longTerm: number | null = null;
  let ghiDeviation: number | null = null;
  let lowestTemp: number | null = null;
  if (source && source.length > 0) {
    const byYear = completeLocalYears(source, lonDeg);
    if (byYear.size >= 2) {
      const annual = [...byYear.values()].map((hs) => hs.reduce((s, h) => s + h.ghi, 0) / 1000);
      longTerm = annual.reduce((a, b) => a + b, 0) / annual.length;
      ghiDeviation = longTerm > 0 ? tmyAnnualGhi / longTerm - 1 : null;
    }
    for (const h of source) {
      if (h.ghi > 10) lowestTemp = lowestTemp === null ? h.tempC : Math.min(lowestTemp, h.tempC);
    }
  } else {
    for (const h of tmy) {
      if (h.ghi > 10) lowestTemp = lowestTemp === null ? h.tempC : Math.min(lowestTemp, h.tempC);
    }
  }

  // Closure check on the TMY itself.
  const offset = standardOffsetHours(lonDeg);
  let sumGhi = 0;
  let sumCalc = 0;
  for (let i = 0; i < tmy.length; i++) {
    const h = tmy[i]!;
    sumGhi += h.ghi;
    if (h.ghi <= 0) continue;
    const mid = tmySlotMidpointUtcMs(i, offset);
    const pos = timeShiftH !== 0 ? sunPosition(mid + timeShiftH * HOUR_MS, latDeg, lonDeg) : sunForInterval(mid - HOUR_MS / 2, mid + HOUR_MS / 2, latDeg, lonDeg);
    const sinEl = pos.elevationDeg > 0 ? Math.sin((pos.elevationDeg * Math.PI) / 180) : 0;
    sumCalc += h.dhi + h.dni * sinEl;
  }
  const closureGap = sumGhi > 0 ? Math.abs(sumGhi - sumCalc) / sumGhi : null;

  if (ghiDeviation !== null && Math.abs(ghiDeviation) > 0.02)
    warnings.push(`TMY annual GHI deviates ${(ghiDeviation * 100).toFixed(1)}% from the long-term mean (warn above 2%). Yields from this TMY may be biased.`);
  if (closureGap !== null && closureGap > 0.02)
    warnings.push(`Radiation closure gap is ${(closureGap * 100).toFixed(1)}% (GHI vs DHI + DNI·sin(sun height)); above 2% the components are inconsistent — check the weather source.`);

  const monthStats = (hs: { month: number; ghi: number; tempC: number }[], years: number) => {
    const ghi = Array<number>(12).fill(0);
    const temp = Array<number>(12).fill(0);
    const n = Array<number>(12).fill(0);
    for (const h of hs) {
      ghi[h.month - 1]! += h.ghi / 1000 / years;
      temp[h.month - 1]! += h.tempC;
      n[h.month - 1]! += 1;
    }
    return { ghi, temp: temp.map((t, i) => (n[i] ? t / n[i]! : 0)) };
  };
  const tmyStats = monthStats(tmy.map((h, i) => ({ month: tmyIndexParts(i).month, ghi: h.ghi, tempC: h.tempC })), 1);
  let longStats: ReturnType<typeof monthStats> | null = null;
  if (source && longTerm !== null) {
    const byYear = completeLocalYears(source, lonDeg);
    const all = [...byYear.values()].flatMap((hs) =>
      hs.map((h) => ({ month: localStartParts(h.endUtcMs, offset).month, ghi: h.ghi, tempC: h.tempC })),
    );
    longStats = monthStats(all, byYear.size);
  }

  return {
    months,
    tmyAnnualGhiKwhM2: tmyAnnualGhi,
    longTermAnnualGhiKwhM2: longTerm,
    ghiDeviation,
    closureGap,
    lowestTempWithLightC: lowestTemp,
    warnings,
    monthly: { tmyGhi: tmyStats.ghi, longTermGhi: longStats?.ghi ?? null, tmyTemp: tmyStats.temp, longTermTemp: longStats?.temp ?? null },
  };
}
