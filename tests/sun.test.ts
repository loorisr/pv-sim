import { describe, expect, it } from 'vitest';
import { sunPosition, extraterrestrialIrradiance, relativeAirmass } from '../src/physics/sun';
import ref from '../reference/pvlib_values.json';

const angDiff = (a: number, b: number) => {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

describe('sun position vs pvlib ephemeris', () => {
  for (const [name, c] of Object.entries(ref.sun)) {
    it(name, () => {
      const ms = Date.parse(`${c.utc}:00Z`);
      const p = sunPosition(ms, c.lat, c.lon);
      expect(Math.abs(p.elevationDeg - c.elevation_deg)).toBeLessThan(0.05);
      expect(Math.abs(p.apparentElevationDeg - c.apparent_elevation_deg)).toBeLessThan(0.05);
      expect(angDiff(p.azimuthDeg, c.azimuth_deg)).toBeLessThan(0.1);
    });
  }

  it('polar night in Tromsø in December', () => {
    const p = sunPosition(Date.parse('2023-12-21T10:00:00Z'), 69.6492, 18.9553);
    expect(p.elevationDeg).toBeLessThan(0);
  });

  it('extraterrestrial irradiance near perihelion exceeds aphelion', () => {
    const jan = extraterrestrialIrradiance(Date.UTC(2023, 0, 3));
    const jul = extraterrestrialIrradiance(Date.UTC(2023, 6, 4));
    expect(jan).toBeGreaterThan(1400);
    expect(jul).toBeLessThan(jan);
    expect(jul).toBeGreaterThan(1300);
  });

  it('relative airmass at 48° zenith is about 1.5', () => {
    expect(relativeAirmass(48)).toBeCloseTo(1.5, 1);
    expect(relativeAirmass(95)).toBeNaN();
  });
});
