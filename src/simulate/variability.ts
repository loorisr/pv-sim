/**
 * P50 / P90 ("P50 - P90 evaluations"): annual yields follow a
 * normal distribution centred on the TMY simulation (P50); its sigma combines
 * in quadrature the weather variability and the other uncertainties. Here the
 * weather variability is measured by simulating every year of the source.
 */
import type { SourceHour, TmyHour } from '../types';
import { completeLocalYears, hoursToTmyDirect } from '../weather/tmy';

/** Each usable year of the source as an 8760-hour series. */
export function yearlySeries(source: SourceHour[], lonDeg: number, years: number[]): { year: number; hours: TmyHour[] }[] {
  const byYear = completeLocalYears(source, lonDeg);
  return years.flatMap((year) => {
    const hs = byYear.get(year);
    return hs ? [{ year, hours: hoursToTmyDirect(hs, lonDeg).hours }] : [];
  });
}

export const EXCEEDANCE_Z = { P75: 0.6745, P90: 1.2816, P95: 1.6449, P99: 2.3263 };

export interface PStats {
  meanKwh: number;
  /** Sample standard deviation of the annual yields / their mean. */
  weatherSigma: number;
  totalSigma: number;
  P50: number;
  P75: number;
  P90: number;
  P95: number;
  P99: number;
}

export function pStats(p50Kwh: number, yearlyKwh: number[], otherSigma: number): PStats {
  const n = yearlyKwh.length;
  if (n < 2) throw new Error('P50/P90 needs several years of weather.');
  const mean = yearlyKwh.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(yearlyKwh.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
  const weatherSigma = mean > 0 ? sd / mean : 0;
  const totalSigma = Math.hypot(weatherSigma, otherSigma);
  const at = (z: number) => Math.max(0, p50Kwh * (1 - z * totalSigma));
  return {
    meanKwh: mean, weatherSigma, totalSigma, P50: p50Kwh,
    P75: at(EXCEEDANCE_Z.P75), P90: at(EXCEEDANCE_Z.P90), P95: at(EXCEEDANCE_Z.P95), P99: at(EXCEEDANCE_Z.P99),
  };
}
