/**
 * Far shading (distant horizon): the beam and circumsolar components are
 * removed when the apparent sun is below the horizon profile at its azimuth.
 * Isotropic diffuse is reduced by the hidden share of the sky (see iam.ts);
 * albedo is left untouched (left to the user).
 */
import type { HorizonPoint } from '../types';

/** Horizon elevation (deg) at a given azimuth, linearly interpolated on the circle. */
export function horizonElevationAt(horizon: HorizonPoint[], azimuthDeg: number): number {
  if (horizon.length === 0) return 0;
  const pts = [...horizon].sort((a, b) => a.azimuthDeg - b.azimuthDeg);
  const az = ((azimuthDeg % 360) + 360) % 360;
  const first = pts[0]!;
  if (pts.length === 1) return first.elevationDeg;
  const last = pts[pts.length - 1]!;
  // Wrap segment last -> first (+360).
  if (az < first.azimuthDeg || az > last.azimuthDeg) {
    const a0 = last.azimuthDeg;
    const a1 = first.azimuthDeg + 360;
    const x = az < first.azimuthDeg ? az + 360 : az;
    const t = (x - a0) / Math.max(1e-9, a1 - a0);
    return last.elevationDeg + t * (first.elevationDeg - last.elevationDeg);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    if (az >= p0.azimuthDeg && az <= p1.azimuthDeg) {
      const t = (az - p0.azimuthDeg) / Math.max(1e-9, p1.azimuthDeg - p0.azimuthDeg);
      return p0.elevationDeg + t * (p1.elevationDeg - p0.elevationDeg);
    }
  }
  return first.elevationDeg;
}

export function isSunAboveHorizon(
  horizon: HorizonPoint[],
  sunAzimuthDeg: number,
  sunApparentElevationDeg: number,
): boolean {
  if (horizon.length === 0) return sunApparentElevationDeg > 0;
  return sunApparentElevationDeg > horizonElevationAt(horizon, sunAzimuthDeg);
}
