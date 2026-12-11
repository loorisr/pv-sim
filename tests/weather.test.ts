import { describe, expect, it } from 'vitest';
import {
  buildArchiveRequestUrl,
  convertOpenMeteoHourly,
  sanitizeErrorMessage,
} from '../src/weather/openMeteo';
import { standardOffsetHours, lastCompleteYears } from '../src/weather/timeconv';
import { parsePvgisCsv, classifyPvgisHours } from '../src/weather/pvgis';
import { tmyQuality } from '../src/weather/quality';
import { generateDemoSource } from '../src/weather/demo';
import { hoursToTmyDirect } from '../src/weather/tmy';
import { sunPosition } from '../src/physics/sun';

describe('time conventions', () => {
  it('local standard time offset is round(lon/15)', () => {
    expect(standardOffsetHours(2.3522)).toBe(0);
    expect(standardOffsetHours(151.2093)).toBe(10);
    expect(standardOffsetHours(178.4501)).toBe(12);
    expect(standardOffsetHours(18.9553)).toBe(1);
    expect(standardOffsetHours(-33)).toBe(-2);
  });

  it('last 20 complete years in 2026 are 2006-2025', () => {
    const years = lastCompleteYears(new Date('2026-06-01T00:00:00Z'));
    expect(years).toHaveLength(20);
    expect(years[0]).toBe(2006);
    expect(years[19]).toBe(2025);
  });
});

describe('Open-Meteo conversion', () => {
  it('irradiance is the preceding-hour mean; temperature is averaged t-1,t', () => {
    const payload = {
      hourly: {
        time: ['2024-01-01T00:00:00', '2024-01-01T01:00:00', '2024-01-01T02:00:00'],
        temperature_2m: [10, 12, 14],
        dew_point_2m: [5, 6, 7],
        shortwave_radiation: [0, 100, 200],
        direct_radiation: [0, 80, 160],
        diffuse_radiation: [0, 20, 40],
        wind_speed_10m: [2, 4, 6],
      },
    };
    const hours = convertOpenMeteoHourly(payload);
    expect(hours).toHaveLength(3);
    expect(hours[0]!.endUtcMs).toBe(Date.UTC(2024, 0, 1, 0));
    expect(hours[1]!.tempC).toBe(11);
    expect(hours[2]!.tempC).toBe(13);
    expect(hours[1]!.ghi).toBe(100);
    expect(hours[1]!.windSpeed).toBe(3);
  });

  it('converts horizontal direct radiation to DNI using sun elevation at t−30min', () => {
    // ERA5/Open-Meteo direct_radiation is beam-on-horizontal (GHI − DHI), verified live.
    const payload = {
      hourly: {
        time: ['2024-06-21T12:00:00'],
        shortwave_radiation: [646],
        direct_radiation: [266],
        diffuse_radiation: [380],
      },
    };
    const [hour] = convertOpenMeteoHourly(payload, { latDeg: 48.8566, lonDeg: 2.3522 });
    const pos = sunPosition(Date.UTC(2024, 5, 21, 11, 30), 48.8566, 2.3522);
    const sinEl = Math.sin((pos.elevationDeg * Math.PI) / 180);
    expect(hour!.dni).toBeCloseTo(266 / sinEl, 6);
    expect(hour!.dni).toBeGreaterThan(266);
    // Closure now holds: GHI ≈ DHI + DNI·sinEl
    expect(hour!.dhi + hour!.dni * sinEl).toBeCloseTo(hour!.ghi, 6);
  });

  it('URL uses era5_seamless; key routes to customer host and is sanitised from errors', () => {
    const free = buildArchiveRequestUrl(48.85, 2.35, '2006-01-01', '2006-12-31', null);
    expect(free).toContain('era5_seamless');
    expect(free).toContain('archive-api.open-meteo.com');
    const keyed = buildArchiveRequestUrl(48.85, 2.35, '2006-01-01', '2006-12-31', 'SECRET123');
    expect(keyed).toContain('customer-archive-api.open-meteo.com');
    expect(sanitizeErrorMessage('failed for SECRET123 end', 'SECRET123')).not.toContain('SECRET123');
  });
});

describe('PVGIS parser', () => {
  const csv = [
    '# PVGIS',
    '# some comment',
    'time(UTC),GHI,DNI,DHI,10m wind speed [m/s],2m temperature [°C],2m relative humidity [%]',
    '20230101:0000,0,0,0,3.2,10.0,80',
    '20230101:0100,0,0,0,3.0,9.5,82',
    '20230101:1200,450,300,150,2.5,15.0,55',
  ].join('\n');

  it('parses PVGIS timestamps as interval start (end = start + 1 h)', () => {
    const parsed = parsePvgisCsv(csv);
    expect(parsed.hours).toHaveLength(3);
    expect(parsed.hours[0]!.endUtcMs).toBe(Date.UTC(2023, 0, 1, 1));
    expect(parsed.hours[2]!.ghi).toBe(450);
    expect(parsed.hours[2]!.dni).toBe(300);
    expect(parsed.hours[2]!.dewPointC).toBeLessThan(15);
    expect(parsed.hours[2]!.dewPointC).toBeGreaterThan(-5);
    expect(parsed.hasDewPoint).toBe(true);
    expect(classifyPvgisHours(parsed)).toBe('tmy');
  });

  it('parses native PVGIS TMY columns (G(h), Gb(n), Gd(h), T2m, RH, WS10m)', () => {
    const native = [
      'Latitude (decimal degrees): 48.850',
      'Irradiance Time Offset (h): 0.1805',
      'month,year',
      '1,2005',
      'time(UTC),T2m,RH,G(h),Gb(n),Gd(h),IR(h),WS10m,WD10m,SP',
      '20050101:1100,8.41,98.95,147.0,59.87,129.0,348.4,2.41,192.0,102113.0',
      '20050101:1200,9.13,98.85,53.0,0.0,53.0,358.0,3.38,210.0,102014.0',
    ].join('\n');
    const parsed = parsePvgisCsv(native);
    expect(parsed.hours).toHaveLength(2);
    expect(parsed.hours[0]!.ghi).toBe(147);
    expect(parsed.hours[0]!.dni).toBeCloseTo(59.87, 6);
    expect(parsed.hours[0]!.dhi).toBe(129);
    expect(parsed.hours[0]!.tempC).toBeCloseTo(8.41, 6);
    expect(parsed.hours[0]!.windSpeed).toBeCloseTo(2.41, 6);
    expect(parsed.hours[0]!.dewPointC).toBeLessThan(8.41);
    expect(parsed.warnings.join(' ')).toMatch(/Time Offset|instantaneous/);
    expect(parsed.years).toEqual([2005]);
  });

  it('warns when DNI is missing', () => {
    const noDni = ['time(UTC),GHI,DHI,2m temperature [°C]', '20230101:0000,0,0,5'].join('\n');
    const parsed = parsePvgisCsv(noDni);
    expect(parsed.warnings.join(' ')).toMatch(/DNI/);
    expect(parsed.hasDewPoint).toBe(false);
  });

  it('rejects files without a PVGIS header', () => {
    expect(() => parsePvgisCsv('foo,bar\n1,2')).toThrow(/header/);
  });
});

describe('TMY quality on demo data', () => {
  it('closure gap is small for the synthetic demo (constructed consistently)', () => {
    const source = generateDemoSource(48.8566, 2.3522);
    const tmy = hoursToTmyDirect(source, 2.3522);
    const q = tmyQuality(tmy.hours, tmy.months, null, 48.8566, 2.3522);
    expect(q.closureGap).not.toBeNull();
    expect(q.closureGap!).toBeLessThan(0.05);
    expect(q.tmyAnnualGhiKwhM2).toBeGreaterThan(700);
    expect(q.lowestTempWithLightC).not.toBeNull();
  });
});
