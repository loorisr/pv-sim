/**
 * Plane-of-array irradiance transposition.
 * Hay-Davies and Perez (allsitescomposite1990) follow pvlib's formulations
 * exactly; validated in tests/transposition.test.ts against pvlib values.
 * Angles: apparent zenith/azimuth for the sun, degrees East of North.
 */

const DEG = Math.PI / 180;
const cosd = (d: number) => Math.cos(d * DEG);
const sind = (d: number) => Math.sin(d * DEG);

export interface TransposeInput {
  surfaceTiltDeg: number;
  surfaceAzimuthDeg: number;
  apparentZenithDeg: number;
  solarAzimuthDeg: number;
  dni: number;
  dhi: number;
  ghi: number;
  dniExtra: number;
  /** Relative airmass (Kasten & Young). NaN below horizon. */
  airmassRelative: number;
  albedo: number;
}

export interface TransposeResult {
  beam: number;
  skyDiffuse: number;
  groundReflected: number;
  total: number;
  /** Components of sky diffuse (for tests / diagnostics). */
  skyIsotropic: number;
  skyCircumsolar: number;
  skyHorizon: number;
}

export function beamOnTilted(input: TransposeInput, cosAoi: number): number {
  return Math.max(0, input.dni * cosAoi);
}

export function groundReflected(input: TransposeInput): number {
  return Math.max(0, (input.ghi * input.albedo * (1 - cosd(input.surfaceTiltDeg))) / 2);
}

export function hayDavies(input: TransposeInput, cosAoi: number): { skyDiffuse: number; isotropic: number; circumsolar: number } {
  const cosZenith = cosd(input.apparentZenithDeg);
  const rb = Math.max(0, cosAoi) / Math.max(cosZenith, 0.01745);
  const anisotropy = input.dniExtra > 0 ? input.dni / input.dniExtra : 0;
  const isotropic = Math.max(0, input.dhi * (1 - anisotropy) * 0.5 * (1 + cosd(input.surfaceTiltDeg)));
  const circumsolar = Math.max(0, input.dhi * anisotropy * rb);
  return { skyDiffuse: isotropic + circumsolar, isotropic, circumsolar };
}

// Perez allsitescomposite1990 coefficients: rows are clearness bins 1..8,
// columns [F1: a,b,c][F2: a,b,c]. Source: Perez et al. 1990 (via pvlib).
const PEREZ_F1 = [
  [-0.008, 0.588, -0.062],
  [0.13, 0.683, -0.151],
  [0.33, 0.487, -0.221],
  [0.568, 0.187, -0.295],
  [0.873, -0.392, -0.362],
  [1.132, -1.237, -0.412],
  [1.06, -1.6, -0.359],
  [0.678, -0.327, -0.25],
];
const PEREZ_F2 = [
  [-0.06, 0.072, -0.022],
  [-0.019, 0.066, -0.029],
  [0.055, -0.064, -0.026],
  [0.109, -0.152, -0.014],
  [0.226, -0.462, 0.001],
  [0.288, -0.823, 0.056],
  [0.264, -1.127, 0.131],
  [0.156, -1.377, 0.251],
];
const PEREZ_EPS_EDGES = [1.065, 1.23, 1.5, 1.95, 2.8, 4.5, 6.2];

export function perez(input: TransposeInput, cosAoi: number): { skyDiffuse: number; isotropic: number; circumsolar: number; horizon: number } {
  const kappa = 1.041;
  const z = input.apparentZenithDeg * DEG;
  if (!Number.isFinite(input.airmassRelative) || input.dhi <= 0 || input.dniExtra <= 0) {
    const iso = Math.max(0, (input.dhi * (1 + cosd(input.surfaceTiltDeg))) / 2);
    return { skyDiffuse: iso, isotropic: iso, circumsolar: 0, horizon: 0 };
  }
  const delta = (input.dhi * input.airmassRelative) / input.dniExtra;
  const eps =
    input.dhi > 0
      ? ((input.dhi + input.dni) / input.dhi + kappa * z ** 3) / (1 + kappa * z ** 3)
      : Number.POSITIVE_INFINITY;
  let bin = 0;
  while (bin < PEREZ_EPS_EDGES.length && eps >= PEREZ_EPS_EDGES[bin]!) bin++;
  const f1c = PEREZ_F1[bin]!;
  const f2c = PEREZ_F2[bin]!;
  const f1 = Math.max(0, f1c[0]! + f1c[1]! * delta + f1c[2]! * z);
  const f2 = f2c[0]! + f2c[1]! * delta + f2c[2]! * z;
  const a = Math.max(0, cosAoi);
  const b = Math.max(cosd(input.apparentZenithDeg), cosd(85));
  const term1 = 0.5 * (1 - f1) * (1 + cosd(input.surfaceTiltDeg));
  const term2 = (f1 * a) / b;
  const term3 = f2 * sind(input.surfaceTiltDeg);
  const sky = Math.max(0, input.dhi * (term1 + term2 + term3));
  // When total sky diffuse is clamped to 0, pvlib zeroes the components too.
  if (sky === 0) return { skyDiffuse: 0, isotropic: 0, circumsolar: 0, horizon: 0 };
  return {
    skyDiffuse: sky,
    isotropic: input.dhi * term1,
    circumsolar: input.dhi * term2,
    horizon: input.dhi * term3,
  };
}

export function isotropicSky(input: TransposeInput): number {
  return Math.max(0, (input.dhi * (1 + cosd(input.surfaceTiltDeg))) / 2);
}

export type TranspositionKind = 'perez' | 'hay' | 'isotropic';

export function transpose(input: TransposeInput, cosAoi: number, model: TranspositionKind): TransposeResult {
  const beam = beamOnTilted(input, cosAoi);
  const ground = groundReflected(input);
  let skyDiffuse: number;
  let isotropic = 0;
  let circumsolar = 0;
  let horizon = 0;
  if (model === 'hay') {
    const r = hayDavies(input, cosAoi);
    skyDiffuse = r.skyDiffuse;
    isotropic = r.isotropic;
    circumsolar = r.circumsolar;
  } else if (model === 'isotropic') {
    skyDiffuse = isotropicSky(input);
    isotropic = skyDiffuse;
  } else {
    const r = perez(input, cosAoi);
    skyDiffuse = r.skyDiffuse;
    isotropic = r.isotropic;
    circumsolar = r.circumsolar;
    horizon = r.horizon;
  }
  return {
    beam,
    skyDiffuse,
    groundReflected: ground,
    total: beam + skyDiffuse + ground,
    skyIsotropic: isotropic,
    skyCircumsolar: circumsolar,
    skyHorizon: horizon,
  };
}
