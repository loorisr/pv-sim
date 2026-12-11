/**
 * Synthetic demo weather (not in the original scope; a labelled fallback when the
 * Open-Meteo quota is exhausted and no PVGIS file is at hand).
 * Clear-sky-diurnal model with seeded pseudo-random cloudiness. The result
 * is a direct TMY (8760 h). It is plausible-shaped only — do not size a real
 * installation from it.
 */
import type { SourceHour } from '../types';
import { sunForInterval, sunPosition } from '../physics/sun';
import { standardOffsetHours, tmySlotMidpointUtcMs } from './timeconv';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic synthetic source hours for typical year 2023 (endUtcMs convention). */
export function generateDemoSource(latDeg: number, lonDeg: number, seed = 20240601): SourceHour[] {
  const offset = standardOffsetHours(lonDeg);
  const rnd = mulberry32(seed + Math.round(latDeg * 100) * 31 + Math.round(lonDeg * 100));
  const hours: SourceHour[] = [];
  // Daily cloudiness drawn independently per day (a random walk can drift
  // seasonally and distort the annual shape).
  let tempAnomaly = 0;
  for (let day = 0; day < 365; day++) {
    const cloud = 0.08 + rnd() * 0.62;
    tempAnomaly = tempAnomaly * 0.6 + (rnd() - 0.5) * 4;
    // Seasonal mean temperature peaking in local summer (declination-driven).
    const midUtc = Date.UTC(2023, 0, 1) + (day + 0.5) * 86400000 - offset * 3600000;
    const decl = sunPosition(midUtc, latDeg, lonDeg).declinationDeg;
    const summerness = Math.cos(((decl - (latDeg >= 0 ? 23.44 : -23.44)) * Math.PI) / 180);
    const annualMean = 28 - 0.45 * Math.abs(latDeg);
    const dailyMeanTemp = annualMean + 9 * (summerness - 0.55) + tempAnomaly;
    const baseWind = 2 + rnd() * 4;
    for (let hour = 0; hour < 24; hour++) {
      const idx = day * 24 + hour;
      const endUtcMs = Date.UTC(2023, 0, 1) + (idx + 1) * 3600000 - offset * 3600000;
      const pos = sunForInterval(endUtcMs - 3600000, endUtcMs, latDeg, lonDeg);
      const sinEl = pos.elevationDeg > 0 ? Math.sin((pos.elevationDeg * Math.PI) / 180) : 0;
      const clearGhi = sinEl > 0 ? 1050 * Math.pow(sinEl, 1.25) : 0;
      const hourlyNoise = 0.85 + rnd() * 0.3;
      const ghi = clearGhi * (1 - cloud * 0.85) * hourlyNoise;
      const diffuseFrac = Math.min(0.9, 0.12 + cloud * 0.75);
      const dhi = ghi * diffuseFrac;
      const dni = sinEl > 0.01 ? Math.max(0, (ghi - dhi) / sinEl) : 0;
      const tempC = dailyMeanTemp + 4.5 * Math.sin(((hour - 9) / 24) * 2 * Math.PI) + (rnd() - 0.5) * 1.2;
      hours.push({
        endUtcMs,
        ghi: Math.round(ghi * 10) / 10,
        dni: Math.round(dni * 10) / 10,
        dhi: Math.round(dhi * 10) / 10,
        tempC: Math.round(tempC * 10) / 10,
        dewPointC: Math.round((tempC - 5 - cloud * 3) * 10) / 10,
        windSpeed: Math.max(0.2, Math.round((baseWind + (rnd() - 0.5) * 2) * 10) / 10),
      });
    }
  }
  return hours;
}
