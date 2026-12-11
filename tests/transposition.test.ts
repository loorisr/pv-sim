import { describe, expect, it } from 'vitest';
import { transpose, hayDavies, perez } from '../src/physics/transposition';
import { aoiProjection } from '../src/physics/sun';
import ref from '../reference/pvlib_values.json';

describe('transposition vs pvlib', () => {
  for (const [name, c] of Object.entries(ref.transposition)) {
    it(`${name} (Hay)`, () => {
      const input = {
        surfaceTiltDeg: c.surface_tilt_deg,
        surfaceAzimuthDeg: c.surface_azimuth_deg,
        apparentZenithDeg: c.apparent_zenith_deg,
        solarAzimuthDeg: c.solar_azimuth_deg,
        dni: c.dni,
        dhi: c.dhi,
        ghi: c.ghi,
        dniExtra: c.dni_extra,
        airmassRelative: c.airmass_relative,
        albedo: 0.2,
      };
      const cosAoi = aoiProjection(c.surface_tilt_deg, c.surface_azimuth_deg, c.apparent_zenith_deg, c.solar_azimuth_deg);
      const hay = hayDavies(input, cosAoi);
      expect(hay.skyDiffuse).toBeCloseTo(c.hay_poa_sky_diffuse, 0);
      expect(hay.circumsolar).toBeCloseTo(c.hay_circumsolar, 0);
      const t = transpose(input, cosAoi, 'hay');
      expect(t.skyDiffuse).toBeCloseTo(c.hay_poa_sky_diffuse, 0);
    });

    it(`${name} (Perez)`, () => {
      const input = {
        surfaceTiltDeg: c.surface_tilt_deg,
        surfaceAzimuthDeg: c.surface_azimuth_deg,
        apparentZenithDeg: c.apparent_zenith_deg,
        solarAzimuthDeg: c.solar_azimuth_deg,
        dni: c.dni,
        dhi: c.dhi,
        ghi: c.ghi,
        dniExtra: c.dni_extra,
        airmassRelative: c.airmass_relative,
        albedo: 0.2,
      };
      const cosAoi = aoiProjection(c.surface_tilt_deg, c.surface_azimuth_deg, c.apparent_zenith_deg, c.solar_azimuth_deg);
      const per = perez(input, cosAoi);
      expect(per.skyDiffuse).toBeCloseTo(c.perez_poa_sky_diffuse, 0);
      expect(per.isotropic).toBeCloseTo(c.perez_isotropic, 0);
      expect(per.circumsolar).toBeCloseTo(c.perez_circumsolar, 0);
      expect(per.horizon).toBeCloseTo(c.perez_horizon, 0);
    });
  }

  it('flat surface sky diffuse equals DHI for all models', () => {
    const input = {
      surfaceTiltDeg: 0, surfaceAzimuthDeg: 0, apparentZenithDeg: 40, solarAzimuthDeg: 180,
      dni: 500, dhi: 200, ghi: 700, dniExtra: 1400, airmassRelative: 1.3, albedo: 0.2,
    };
    const cosAoi = aoiProjection(0, 0, 40, 180);
    expect(transpose(input, cosAoi, 'perez').skyDiffuse).toBeCloseTo(200, 6);
    expect(transpose(input, cosAoi, 'hay').skyDiffuse).toBeCloseTo(200, 6);
    expect(transpose(input, cosAoi, 'isotropic').skyDiffuse).toBeCloseTo(200, 6);
  });
});
