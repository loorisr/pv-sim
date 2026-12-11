/**
 * Cell temperature (PLAN §4 step 6):
 *   Tc = Ta + 0.9 * G * (1 - eff) / (Uc + Uv * wind)
 * G = effective POA irradiance (W/m²), eff = module STC efficiency,
 * Uc depends on mounting (29 / 20 / 15 W/m²K defaults), Uv editable.
 * Wind in m/s. If wind data are absent pass 0.
 */
export function cellTemperature(
  ambientC: number,
  effectiveIrradianceWm2: number,
  windSpeedMs: number,
  opts: { uc: number; uv: number; moduleEffStc: number },
): number {
  const denom = opts.uc + opts.uv * Math.max(0, windSpeedMs);
  const eff = Math.min(0.9, Math.max(0, opts.moduleEffStc));
  return ambientC + (0.9 * effectiveIrradianceWm2 * (1 - eff)) / denom;
}
