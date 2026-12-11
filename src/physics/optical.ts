/**
 * Optical model (PLAN §4 steps 3-5).
 * Beam IAM: ASHRAE model IAM = 1 - b0 * (1/cos(theta) - 1), b0 editable
 * (0.05 typical for glass/crystalline PV).
 * Diffuse and ground-reflected IAM: constant factors (editable, defaults
 * 0.95 / 0.90 — marked [verify] in PLAN; typical PVsyst glass values).
 * Horizon: beam removed when the (apparent) sun is below the horizon
 * profile at its azimuth. Diffuse is left untouched (documented simplification).
 */
import type { HorizonPoint } from '../types';

export function iamBeam(aoiDeg: number, b0: number): number {
  if (aoiDeg >= 90) return 0;
  const cosT = Math.cos((aoiDeg * Math.PI) / 180);
  if (cosT <= 0) return 0;
  return Math.max(0, Math.min(1, 1 - b0 * (1 / cosT - 1)));
}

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

export interface EffectiveIrradianceParts {
  beamEffective: number;
  diffuseEffective: number;
  groundEffective: number;
  total: number;
}

/** Applies IAM factors and soiling to POA components. Soiling is a loss fraction. */
export function effectiveIrradiance(
  beam: number,
  skyDiffuse: number,
  ground: number,
  aoiDeg: number,
  opts: { b0: number; iamDiffuse: number; iamAlbedo: number; soilingLoss: number },
): EffectiveIrradianceParts {
  const soil = 1 - opts.soilingLoss;
  const beamEffective = beam * iamBeam(aoiDeg, opts.b0) * soil;
  const diffuseEffective = skyDiffuse * opts.iamDiffuse * soil;
  const groundEffective = ground * opts.iamAlbedo * soil;
  return {
    beamEffective,
    diffuseEffective,
    groundEffective,
    total: beamEffective + diffuseEffective + groundEffective,
  };
}
