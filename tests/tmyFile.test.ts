import { describe, expect, it } from 'vitest';
import { parseTmyFile, serializeTmy } from '../src/weather/tmyFile';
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
        tMax: 0.1, tMin: 0.1, tMean: 0.1, dewMax: 0.1, dewMin: 0.1,
        dewMean: 0.1, windMax: 0.1, windMean: 0.1, ghiTotal: 0.1, dniTotal: 0.1,
      },
      screenedOutYears: i === 0 ? [1999] : [],
    })),
    hours,
  };
}

describe('TMY file save/load', () => {
  it('round-trips hours, months, site and meta exactly', () => {
    const data = makeData();
    const parsed = parseTmyFile(serializeTmy(data));
    expect(parsed.site).toEqual(data.site);
    expect(parsed.origin).toBe(data.origin);
    expect(parsed.builtAtIso).toBe(data.builtAtIso);
    expect(parsed.warnings).toEqual(data.warnings);
    expect(parsed.hours).toEqual(data.hours);
    expect(parsed.months.map((m) => m.year)).toEqual(data.months.map((m) => m.year));
    expect(parsed.months[0]!.screenedOutYears).toEqual([1999]);
  });

  it('clamps negative irradiance/wind to 0 instead of rejecting', () => {
    const data = makeData();
    data.hours[0] = { ghi: -5, dni: -1, dhi: -2, tempC: 10, dewPointC: 5, windSpeed: -3 };
    const parsed = parseTmyFile(serializeTmy(data));
    expect(parsed.hours[0]).toEqual({ ghi: 0, dni: 0, dhi: 0, tempC: 10, dewPointC: 5, windSpeed: 0 });
  });

  it('rejects non-JSON', () => {
    expect(() => parseTmyFile('not json{{{')).toThrow(/JSON/);
  });

  it('rejects foreign JSON (PVGIS-style or project files)', () => {
    expect(() => parseTmyFile('{"hourly":{"time":[]}}')).toThrow(/pv-sim TMY/);
    expect(() => parseTmyFile('{"version":1,"site":{}}')).toThrow(/pv-sim TMY/);
  });

  it('rejects wrong hour counts', () => {
    const data = makeData();
    const short = { ...data, hours: data.hours.slice(0, 8000) };
    expect(() => parseTmyFile(serializeTmy(short))).toThrow(/8760/);
  });

  it('rejects non-finite values with the hour index', () => {
    const data = makeData();
    (data.hours[500] as unknown as Record<string, unknown>).ghi = 'oops';
    expect(() => parseTmyFile(serializeTmy(data))).toThrow(/hour 500.*ghi/);
  });

  it('rejects missing/invalid site coordinates', () => {
    const data = makeData();
    const noSite = JSON.parse(serializeTmy(data)) as Record<string, unknown>;
    delete noSite.site;
    expect(() => parseTmyFile(JSON.stringify(noSite))).toThrow(/coordinates/);
    const badLon = JSON.parse(serializeTmy(data)) as { site: { lonDeg: number } };
    badLon.site.lonDeg = 500;
    expect(() => parseTmyFile(JSON.stringify(badLon))).toThrow(/coordinates/);
  });

  it('rejects missing month selection', () => {
    const raw = JSON.parse(serializeTmy(makeData())) as Record<string, unknown>;
    delete raw.months;
    expect(() => parseTmyFile(JSON.stringify(raw))).toThrow(/months/);
  });

  it('fills missing optional month fields with defaults', () => {
    const raw = JSON.parse(serializeTmy(makeData())) as { months: object[] };
    raw.months = raw.months.map((m, i) => ({ month: i + 1, year: 2010 }));
    const parsed = parseTmyFile(JSON.stringify(raw));
    expect(parsed.months[0]!.weightedScore).toBe(0);
    expect(parsed.months[0]!.fsByIndex.ghiTotal).toBe(0);
    expect(parsed.months[0]!.screenedOutYears).toEqual([]);
  });

  it('preserves a real built TMY through save/load (the App path)', () => {
    const source = generateDemoSource(48.8566, 2.3522);
    const built = hoursToTmyDirect(source, 2.3522);
    const quality = tmyQuality(built.hours, built.months, null, 48.8566, 2.3522);
    const parsed = parseTmyFile(
      serializeTmy({
        site: { name: 'Paris', latDeg: 48.8566, lonDeg: 2.3522 },
        origin: 'demo',
        builtAtIso: '2026-12-11T10:00:00.000Z',
        warnings: [],
        months: quality.months,
        hours: built.hours,
      }),
    );
    // JSON cannot represent -0; normalize signed zeros before comparing.
    const norm = (h: TmyHour) => ({ ...h, dewPointC: h.dewPointC === 0 ? 0 : h.dewPointC });
    expect(parsed.hours.map(norm)).toEqual(built.hours.map(norm));
    const q2 = tmyQuality(parsed.hours, parsed.months, null, parsed.site.latDeg, parsed.site.lonDeg);
    expect(q2.tmyAnnualGhiKwhM2).toBeCloseTo(quality.tmyAnnualGhiKwhM2, 9);
    expect(q2.months.map((m) => m.year)).toEqual(quality.months.map((m) => m.year));
  });
});
