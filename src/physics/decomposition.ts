/**
 * Irradiance decomposition ("Irradiation models" step 1) for
 * imported files that lack DNI and/or DHI:
 *   GHI only -> Erbs;  GHI+DHI -> BHI = GHI-DHI;  GHI+DNI -> DHI = GHI-BHI.
 * Recent releases of the reference tool use a refitted ENGERER2 model whose
 * coefficients are not published; Erbs is the model used until then.
 */
import type { SourceHour } from '../types';
import { HOUR_MS } from '../weather/timeconv';
import { extraterrestrialIrradiance, sunPosition, sunForInterval } from './sun';

export function erbsDiffuseFraction(kt: number): number {
  if (kt <= 0.22) return 1 - 0.09 * Math.max(0, kt);
  if (kt <= 0.8) return 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
  return 0.165;
}

export function decompose(
  hours: SourceHour[],
  have: { dni: boolean; dhi: boolean },
  latDeg: number,
  lonDeg: number,
  timeShiftH: number,
): SourceHour[] {
  if (have.dni && have.dhi) return hours;
  return hours.map((h) => {
    if (h.ghi <= 0) return { ...h, dni: 0, dhi: 0 };
    const start = h.endUtcMs - HOUR_MS;
    const sun = timeShiftH !== 0
      ? sunPosition(start + (0.5 + timeShiftH) * HOUR_MS, latDeg, lonDeg)
      : sunForInterval(start, h.endUtcMs, latDeg, lonDeg);
    const sinH = Math.sin((sun.elevationDeg * Math.PI) / 180);
    if (sun.elevationDeg < 2) return { ...h, dni: 0, dhi: h.ghi };
    const eni = extraterrestrialIrradiance(h.endUtcMs);
    if (have.dni) return { ...h, dhi: Math.max(0, h.ghi - h.dni * sinH) };
    const dhi = have.dhi ? Math.min(h.dhi, h.ghi) : h.ghi * erbsDiffuseFraction(h.ghi / (eni * sinH));
    return { ...h, dhi, dni: Math.min(eni, (h.ghi - dhi) / sinH) };
  });
}
