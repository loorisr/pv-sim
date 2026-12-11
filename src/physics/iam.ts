/**
 * Incidence angle modifier ("Array incidence loss (IAM)").
 * Default: Fresnel's laws, single pass (no multiple
 * reflections), normalised to normal incidence, for normal or AR-coated glass.
 * The modifier is applied to beam directly, and to isotropic diffuse and
 * ground-reflected light by integration over the visible directions.
 *
 * The reference documentation does not print the refractive indices; 1.526 (glass) and 1.29
 * (AR coating) are the usual literature values. EVA is treated as
 * index-matched to the glass.
 */
import type { HorizonPoint } from '../types';
import { horizonElevationAt } from './optical';

export type IamModel = 'fresnelGlass' | 'fresnelAr';

const N_GLASS = 1.526;
const N_AR = 1.29;

/** Unpolarised Fresnel transmission through a stack of media (first = air). */
function stackTransmission(cosI: number, indices: number[]): number {
  const sinAir = Math.sqrt(Math.max(0, 1 - cosI * cosI));
  let ts = 1;
  let tp = 1;
  for (let k = 0; k < indices.length - 1; k++) {
    const n1 = indices[k]!;
    const n2 = indices[k + 1]!;
    const c1 = Math.sqrt(Math.max(0, 1 - (sinAir / n1) ** 2));
    const c2 = Math.sqrt(Math.max(0, 1 - (sinAir / n2) ** 2));
    ts *= 1 - ((n1 * c1 - n2 * c2) / (n1 * c1 + n2 * c2)) ** 2;
    tp *= 1 - ((n1 * c2 - n2 * c1) / (n1 * c2 + n2 * c1)) ** 2;
  }
  return (ts + tp) / 2;
}

const STACKS = { fresnelGlass: [1, N_GLASS], fresnelAr: [1, N_AR, N_GLASS] };

export function iamAt(cosAoi: number, model: IamModel): number {
  if (cosAoi <= 1e-6) return 0;
  const stack = STACKS[model];
  return stackTransmission(Math.min(1, cosAoi), stack) / stackTransmission(1, stack);
}

export interface IntegratedIam {
  /** Mean IAM over the visible sky. */
  diffuse: number;
  ground: number;
  /** Share of the isotropic diffuse not hidden by the horizon (1 = flat horizon). */
  skyVisible: number;
}

/**
 * Cosine-weighted integrals over the directions seen by a tilted plane:
 * IAM for sky and ground, and the sky fraction above the horizon profile
 * (both are integrated together). Constant over the year.
 */
export function integratedIam(
  tiltDeg: number,
  model: IamModel,
  azimuthDeg = 180,
  horizon: HorizonPoint[] = [],
): IntegratedIam {
  const D = Math.PI / 180;
  const tilt = tiltDeg * D;
  const az = azimuthDeg * D;
  const profile = horizon.length > 0 ? Array.from({ length: 360 }, (_, i) => horizonElevationAt(horizon, i + 0.5)) : null;
  const nTheta = 90;
  const nPhi = 180;
  let skyAll = 0, skyW = 0, skyI = 0, gndW = 0, gndI = 0;
  for (let i = 0; i < nTheta; i++) {
    const th = ((i + 0.5) / nTheta) * (Math.PI / 2); // angle from the plane normal
    const w = Math.cos(th) * Math.sin(th);
    const f = iamAt(Math.cos(th), model);
    for (let j = 0; j < nPhi; j++) {
      const ph = ((j + 0.5) / nPhi) * 2 * Math.PI;
      const slope = Math.sin(th) * Math.cos(ph); // along the upslope direction
      const side = Math.sin(th) * Math.sin(ph);
      const up = Math.cos(th) * Math.cos(tilt) + slope * Math.sin(tilt);
      if (up < 0) {
        gndW += w;
        gndI += w * f;
        continue;
      }
      skyAll += w;
      if (profile) {
        const out = Math.cos(th) * Math.sin(tilt) - slope * Math.cos(tilt); // towards the plane azimuth
        const east = out * Math.sin(az) + side * Math.cos(az);
        const north = out * Math.cos(az) - side * Math.sin(az);
        const dirAz = (Math.atan2(east, north) / D + 360) % 360;
        if (Math.asin(Math.min(1, up)) / D < profile[Math.floor(dirAz) % 360]!) continue;
      }
      skyW += w;
      skyI += w * f;
    }
  }
  return {
    diffuse: skyW > 0 ? skyI / skyW : 1,
    ground: gndW > 0 ? gndI / gndW : 1,
    skyVisible: skyAll > 0 ? skyW / skyAll : 1,
  };
}
