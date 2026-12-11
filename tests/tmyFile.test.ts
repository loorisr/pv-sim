import { describe, expect, it } from 'vitest';
import { parseTmyCsv, parseTmyFile, serializeTmyCsv } from '../src/weather/tmyFile';
import type { TmyFileData } from '../src/weather/tmyFile';
import type { TmyHour } from '../src/types';
import { generateDemoSource } from '../src/weather/demo';
import { hoursToTmyDirect } from '../src/weather/tmy';
import { tmyQuality } from '../src/weather/quality';

function makeData(): TmyFileData {
  const hours: TmyHour[] = Array.from({ length: 8760 }, (_, i) => ({
    ghi: (i * 37) % 900,
    dni: (i * 53) % 800,
    dhi: (i * 29) % 300,
    tempC: 10 + ((i * 13) % 200) / 10,
    dewPointC: 5 + ((i * 7) % 100) / 10,
    windSpeed: 1 + ((i * 11) % 60) / 10,
  }));
  return {
    site: { name: 'Paris', latDeg: 48.8566, lonDeg: 2.3522 },
    origin: 'Open-Meteo ERA5 2006–2025 (TMY built in browser)',
    builtAtIso: '2026-12-11T10:00:00.000Z',
    warnings: ['Some warning'],
    months: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      year: 2000 + i,
      weightedScore: 0.01 * i,
      fsByIndex: {
        tMax: 0, tMin: 0, tMean: 0, dewMax: 0, dewMin: 0,
        dewMean: 0, windMax: 0, windMean: 0, ghiTotal: 0, dniTotal: 0,
      },
      screenedOutYears: i === 0 ? [1999] : [],
    })),
    hours,
  };
}

describe('TMY CSV save/load', () => {
  it('writes a readable CSV: marker, metadata, header, 8760 rows', () => {
    const text = serializeTmyCsv(makeData());
    const lines = text.split('\n');
    expect(lines[0]).toContain('pv-sim TMY, format csv/1');
    expect(text).toContain('# latitude: 48.8566');
    expect(text).toContain('# month_years: 1=2000;2=2001');
    expect(text).toContain('local_time,ghi_wm2,dni_wm2,dhi_wm2,temp_c,dew_point_c,wind_speed_ms');
    expect(text).toContain('2023-01-01T00:00,');
    expect(text).toContain('2023-12-31T23:00,');
    expect(lines.filter((l) => l && !l.startsWith('#') && !l.startsWith('local_time'))).toHaveLength(8760);
  });

  it('round-trips hours, months, site and meta', () => {
    const data = makeData();
    const parsed = parseTmyFile(serializeTmyCsv(data));
    expect(parsed.site).toEqual(data.site);
    expect(parsed.origin).toBe(data.origin);
    expect(parsed.builtAtIso).toBe(data.builtAtIso);
    expect(parsed.warnings).toEqual(data.warnings);
    expect(parsed.hours).toEqual(data.hours);
    expect(parsed.months.map((m) => m.year)).toEqual(data.months.map((m) => m.year));
    expect(parsed.months.map((m) => m.weightedScore)).toEqual(data.months.map((m) => m.weightedScore));
    expect(parsed.months[0]!.screenedOutYears).toEqual([1999]);
  });

  it('rounds values to 3 decimals (negligible for weather data)', () => {
    const data = makeData();
    data.hours[0] = { ghi: 123.456789, dni: 0.00049, dhi: 7.5699999, tempC: -3.333333, dewPointC: 0.1, windSpeed: 4.56789 };
    const parsed = parseTmyFile(serializeTmyCsv(data));
    expect(parsed.hours[0]!.ghi).toBeCloseTo(123.457, 9);
    expect(parsed.hours[0]!.dni).toBe(0);
    expect(parsed.hours[0]!.tempC).toBeCloseTo(-3.333, 9);
  });

  it('clamps negative irradiance/wind to 0 instead of rejecting', () => {
    const data = makeData();
    data.hours[0] = { ghi: -5, dni: -1, dhi: -2, tempC: 10, dewPointC: 5, windSpeed: -3 };
    const parsed = parseTmyFile(serializeTmyCsv(data));
    expect(parsed.hours[0]).toEqual({ ghi: 0, dni: 0, dhi: 0, tempC: 10, dewPointC: 5, windSpeed: 0 });
  });

  it('rejects non-TMY text and foreign CSV', () => {
    expect(() => parseTmyFile('foo,bar\n1,2')).toThrow(/pv-sim TMY/);
    expect(() => parseTmyFile('time(UTC),G(h)\n20230101:0000,100')).toThrow(/pv-sim TMY/);
  });

  it('rejects wrong row counts', () => {
    const lines = serializeTmyCsv(makeData()).split('\n');
    const short = [...lines.slice(0, 100), ...lines.slice(8100)].join('\n');
    expect(() => parseTmyFile(short)).toThrow(/8760/);
  });

  it('rejects a broken timestamp sequence with the row number', () => {
    const lines = serializeTmyCsv(makeData()).split('\n');
    const idx = lines.findIndex((l) => l.startsWith('2023-06-15T12:00'));
    lines[idx] = lines[idx]!.replace('2023-06-15T12:00', '2023-06-15T13:00');
    expect(() => parseTmyFile(lines.join('\n'))).toThrow(/row .* expected timestamp 2023-06-15T12:00/);
  });

  it('rejects non-finite values with the row number', () => {
    const lines = serializeTmyCsv(makeData()).split('\n');
    const idx = lines.findIndex((l) => l.startsWith('2023-03-01T00:00'));
    const parts = lines[idx]!.split(',');
    parts[1] = 'oops';
    lines[idx] = parts.join(',');
    expect(() => parseTmyFile(lines.join('\n'))).toThrow(/row .* invalid ghi_wm2/);
  });

  it('rejects missing/invalid site coordinates', () => {
    const noLat = serializeTmyCsv(makeData()).split('\n').filter((l) => !l.startsWith('# latitude')).join('\n');
    expect(() => parseTmyFile(noLat)).toThrow(/coordinates/);
    const badLon = serializeTmyCsv(makeData()).replace('# longitude: 2.3522', '# longitude: 500');
    expect(() => parseTmyFile(badLon)).toThrow(/coordinates/);
  });

  it('rejects missing month selection', () => {
    const noMonths = serializeTmyCsv(makeData()).split('\n').filter((l) => !l.startsWith('# month_years')).join('\n');
    expect(() => parseTmyFile(noMonths)).toThrow(/month_years/);
  });

  it('still loads the previous JSON version', () => {
    const legacy = JSON.stringify({
      format: 'pv-sim-tmy',
      version: 1,
      site: { name: 'Paris', latDeg: 48.8566, lonDeg: 2.3522 },
      origin: 'old file',
      builtAtIso: '2026-12-11T10:00:00.000Z',
      warnings: [],
      months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, year: 2010 + i, weightedScore: 0, fsByIndex: {}, screenedOutYears: [] })),
      hours: Array.from({ length: 8760 }, () => ({ ghi: 100, dni: 60, dhi: 40, tempC: 15, dewPointC: 8, windSpeed: 3 })),
    });
    const parsed = parseTmyFile(legacy);
    expect(parsed.site.latDeg).toBeCloseTo(48.8566, 9);
    expect(parsed.hours).toHaveLength(8760);
    expect(parsed.months[5]!.year).toBe(2015);
  });

  it('preserves a real built TMY through save/load (the App path)', () => {
    const source = generateDemoSource(48.8566, 2.3522);
    const built = hoursToTmyDirect(source, 2.3522);
    const quality = tmyQuality(built.hours, built.months, null, 48.8566, 2.3522);
    const parsed = parseTmyFile(
      serializeTmyCsv({
        site: { name: 'Paris', latDeg: 48.8566, lonDeg: 2.3522 },
        origin: 'demo',
        builtAtIso: '2026-12-11T10:00:00.000Z',
        warnings: [],
        months: quality.months,
        hours: built.hours,
      }),
    );
    expect(parsed.hours.length).toBe(8760);
    for (let k = 0; k < parsed.hours.length; k++) {
      const a = parsed.hours[k]!;
      const b = built.hours[k]!;
      for (const key of ['ghi', 'dni', 'dhi', 'tempC', 'dewPointC', 'windSpeed'] as const) {
        expect(Math.abs(a[key] - b[key])).toBeLessThan(0.0015);
      }
    }
    const q2 = tmyQuality(parsed.hours, parsed.months, null, parsed.site.latDeg, parsed.site.lonDeg);
    expect(q2.tmyAnnualGhiKwhM2).toBeCloseTo(quality.tmyAnnualGhiKwhM2, 2);
    expect(q2.months.map((m) => m.year)).toEqual(quality.months.map((m) => m.year));
  });

  it('parseTmyCsv export matches the auto-detect entry point', () => {
    expect(parseTmyCsv(serializeTmyCsv(makeData())).hours).toHaveLength(8760);
  });
});
