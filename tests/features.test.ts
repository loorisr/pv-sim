import { describe, expect, it } from 'vitest';
import { allocateMppt, maxStringsPerInput } from '../src/physics/mppt';
import { integratedIam } from '../src/physics/iam';
import { runInverterInputs } from '../src/physics/inverter';
import { runSimulation } from '../src/simulate/run';
import type { SimulationInput } from '../src/simulate/run';
import { pStats, yearlySeries } from '../src/simulate/variability';
import { fitModule } from '../src/physics/module';
import { defaultProject, DEFAULT_INVERTER } from '../src/defaults';
import { generateDemoSource } from '../src/weather/demo';
import { hoursToTmyDirect } from '../src/weather/tmy';
import { fetchOpenMeteoYears } from '../src/weather/openMeteo';
import { checkLayout, designTempsFromTmy, passesBlocking } from '../src/sizing/limits';
import { exportProjectJson, importProjectJson, importProjectWeather, listProjects, loadDraft, saveDraftProject, saveDraftWeather, saveProject } from '../src/storage/projects';
import { clearMemoryStoresForTests } from '../src/storage/db';
import type { ArrayConfig } from '../src/types';

const tmy = hoursToTmyDirect(generateDemoSource(48.8566, 2.3522), 2.3522).hours;
const input = (array: Partial<ArrayConfig>, layout = { modulesPerString: 14, totalStrings: 2, inverterCount: 1 }, inverter = DEFAULT_INVERTER): SimulationInput => {
  const p = defaultProject();
  return { latDeg: 48.8566, lonDeg: 2.3522, tmy, array: { ...p.array, ...array }, moduleModel: fitModule(p.module).model, module: p.module, inverter, layout };
};

describe('MPPT allocation', () => {
  const one = (strings: number) => [{ strings, modulesPerString: 10 }];
  it('spreads strings evenly', () => {
    expect(allocateMppt(one(3), 1, 2)).toEqual([[{ plane: 0, strings: 2 }, { plane: 0, strings: 1 }]]);
    expect(maxStringsPerInput(one(5), 4)).toEqual([2]);
  });
  it('keeps planes on separate inputs and conserves strings', () => {
    const planes = [{ strings: 5, modulesPerString: 12 }, { strings: 2, modulesPerString: 8 }];
    const a = allocateMppt(planes, 2, 2)!.flat();
    expect(a).toHaveLength(4);
    planes.forEach((p, k) => expect(a.filter((x) => x.plane === k).reduce((t, x) => t + x.strings, 0)).toBe(p.strings));
  });
  it('reports too few inputs', () => {
    expect(allocateMppt([...one(1), ...one(1), ...one(1)], 1, 2)).toBeNull();
  });
  it('limits current per input, not pooled', () => {
    const inv = { ...DEFAULT_INVERTER, maxOperatingCurrentPerMpptA: 20, fullPowerVoltageV: 0, pacNomW: 1e5 };
    const op = (a: number) => ({ dcVoltageV: 500, dcCurrentA: a, dcPowerW: 500 * a });
    expect(runInverterInputs(inv, [op(30), op(10)]).lossMaxCurrentW).toBeCloseTo(5000, 6);
    expect(runInverterInputs(inv, [op(20), op(20)]).lossMaxCurrentW).toBe(0);
  });
});

describe('several orientations', () => {
  const extra = (p: object) => [{ tiltDeg: 30, azimuthDeg: 180, availableAreaM2: 80, modulesPerString: 14, strings: 1, ...p }];
  const base = runSimulation(input({}));
  it('an identical second plane equals the same strings on one plane', () => {
    const r = runSimulation(input({ extraPlanes: extra({}) }, { modulesPerString: 14, totalStrings: 1, inverterCount: 1 }));
    expect(r.annualGridKwh).toBeCloseTo(base.annualGridKwh, 4);
    expect(r.poaAnnualKwhM2).toBeCloseTo(base.poaAnnualKwhM2, 6);
  });
  it('east/west lies between, balances close, and clips less than south', () => {
    const ew = runSimulation(input({ azimuthDeg: 90, extraPlanes: extra({ azimuthDeg: 270 }) }, { modulesPerString: 14, totalStrings: 1, inverterCount: 1 }));
    expect(ew.kwp).toBeCloseTo(base.kwp, 9);
    expect(ew.annualGridKwh).toBeLessThan(base.annualGridKwh);
    expect(ew.overloadPctOfGrid).toBeLessThan(base.overloadPctOfGrid);
    const s = ew.summary;
    expect(s.globInc - s.horizonLoss - s.iamLoss - s.soilingLoss).toBeCloseTo(s.globEff, 6);
    const rebuilt = s.at25C - s.thermal - s.lid - s.moduleQuality - s.mismatch - s.dcWiring - s.invMinPower - s.invOverload - s.invMinVoltage - s.invMaxVoltage - s.invMaxCurrent - s.invConversion - s.acWiring - s.availability;
    expect(rebuilt).toBeCloseTo(s.grid, 3);
  });
  it('too many orientations are refused by the checks and the simulation', () => {
    const planes = [...extra({}), ...extra({})];
    const p = defaultProject();
    const checks = checkLayout(p.module, p.inverter, p.layout, { vocAtTminV: 50, vmpAtHotV: 35, vmpAtColdV: 44 }, { availableAreaM2: 80, extraPlanes: planes });
    expect(passesBlocking(checks)).toBe(false);
    expect(() => runSimulation(input({ extraPlanes: planes }))).toThrow(/MPPT/);
  });
  it('checks each orientation', () => {
    const p = defaultProject();
    const checks = checkLayout(p.module, p.inverter, p.layout, { vocAtTminV: 55, vmpAtHotV: 35, vmpAtColdV: 44 }, { availableAreaM2: 80, extraPlanes: extra({ modulesPerString: 25, availableAreaM2: 20 }) });
    expect(checks.filter((c) => !c.pass && c.severity === 'blocking').map((c) => c.id).sort()).toEqual(['area-2', 'coldVoc-2']);
  });
});

describe('horizon on diffuse light', () => {
  it('uniform horizon h hides sin²h of the sky of a horizontal plane', () => {
    const r = integratedIam(0, 'fresnelGlass', 180, [{ azimuthDeg: 0, elevationDeg: 30 }]);
    expect(r.skyVisible).toBeCloseTo(0.75, 1);
    expect(integratedIam(30, 'fresnelGlass').skyVisible).toBe(1);
  });
  it('an obstacle in front of the plane hides more than one behind', () => {
    const at = (az: number) => [{ azimuthDeg: az - 60, elevationDeg: 0 }, { azimuthDeg: az - 59, elevationDeg: 30 }, { azimuthDeg: az + 59, elevationDeg: 30 }, { azimuthDeg: az + 60, elevationDeg: 0 }];
    const facingEast = (h: number) => integratedIam(40, 'fresnelGlass', 90, at(h)).skyVisible;
    expect(facingEast(90)).toBeLessThan(facingEast(270));
  });
});

describe('P50 / P90', () => {
  it('combines sigmas in quadrature around P50', () => {
    const s = pStats(1000, [970, 1000, 1030], 0.04);
    expect(s.weatherSigma).toBeCloseTo(0.03, 9);
    expect(s.totalSigma).toBeCloseTo(0.05, 9);
    expect(s.P90).toBeCloseTo(1000 * (1 - 1.2816 * 0.05), 6);
    expect(s.P50).toBe(1000);
  });
  it('splits the source into calendar years', () => {
    const src = [2022, 2023].flatMap((y) => generateDemoSource(48.8566, 2.3522).map((h) => ({ ...h, endUtcMs: h.endUtcMs + Date.UTC(y, 0, 1) - Date.UTC(2023, 0, 1), tempC: y - 2000 })));
    const series = yearlySeries(src, 2.3522, [2022, 2023]);
    expect(series.map((x) => [x.year, x.hours.length, x.hours[5000]!.tempC])).toEqual([[2022, 8760, 22], [2023, 8760, 23]]);
  });
});

describe('cold operating voltage', () => {
  it('uses the unwarmed cell, down to the long-term minimum', () => {
    const w = [{ ghi: 900, tempC: 30, windSpeed: 1 }, { ghi: 50, tempC: -4, windSpeed: 1 }];
    const o = { uc: 29, uv: 0, moduleEffStc: 0.2 };
    expect(designTempsFromTmy(w, o).tCellColdC).toBe(-4);
    expect(designTempsFromTmy(w, { ...o, tMinVocC: -9 }).tCellColdC).toBe(-9);
  });
});

describe('resumable download', () => {
  const payload = (year: number) => ({ hourly: { time: [`${year}-06-01T12:00`], shortwave_radiation: [500], direct_radiation: [300], diffuse_radiation: [200], temperature_2m: [20], dew_point_2m: [10], wind_speed_10m: [2] } });
  const ok = (url: string) => new Response(JSON.stringify(payload(Number(/start_date=(\d{4})/.exec(url)![1]) + 1)));
  const limit = (reason: string) => new Response(JSON.stringify({ reason }), { status: 429 });
  it('waits out the per-minute limit, then continues', async () => {
    let calls = 0, ticks = 0;
    const f = (async (u: string) => (++calls === 2 ? limit('Minutely API request limit exceeded. Please try again in one minute.') : ok(u))) as unknown as typeof fetch;
    const hours = await fetchOpenMeteoYears(48, 2, { years: [2020, 2021, 2022], fetchFn: f, tick: async () => void ticks++ });
    expect(hours).toHaveLength(3);
    expect(calls).toBe(4);
    expect(ticks).toBe(61);
  });
  it('does not wait for a daily limit and resumes from saved years', async () => {
    const saved = new Map<number, never[]>();
    let calls = 0;
    const fail = (async (u: string) => (++calls > 2 ? limit('Daily API request limit exceeded. Please try again tomorrow.') : ok(u))) as unknown as typeof fetch;
    const store = { loadYear: async (y: number) => saved.get(y) ?? null, saveYear: async (y: number, h: unknown) => void saved.set(y, h as never[]) };
    await expect(fetchOpenMeteoYears(48, 2, { years: [2020, 2021, 2022], fetchFn: fail, ...store })).rejects.toThrow(/resume/);
    expect([...saved.keys()]).toEqual([2020, 2021]);
    calls = 0;
    const hours = await fetchOpenMeteoYears(48, 2, { years: [2020, 2021, 2022], fetchFn: (async (u: string) => (calls++, ok(u))) as unknown as typeof fetch, ...store });
    expect(calls).toBe(1);
    expect(hours).toHaveLength(3);
  });
  it('can be cancelled', async () => {
    const c = new AbortController();
    c.abort();
    await expect(fetchOpenMeteoYears(48, 2, { years: [2020], signal: c.signal })).rejects.toThrow(/Cancelled/);
  });
});

describe('autosave and project files', () => {
  const weather = { tmy, origin: 'x', warnings: ['w'], builtAtIso: '2026-01-01T00:00:00.000Z', quality: null, latDeg: 48.8566, lonDeg: 2.3522, yearsUsed: [2020], timeShiftH: -0.3 };
  it('restores the draft without listing it as a saved project', async () => {
    clearMemoryStoresForTests();
    expect(await loadDraft()).toBeNull();
    await saveProject(defaultProject());
    await saveDraftProject({ ...defaultProject(), name: 'Draft' }, 'abc');
    await saveDraftWeather(weather);
    const d = await loadDraft();
    expect([d?.project.name, d?.savedId, d?.weather?.tmy.length]).toEqual(['Draft', 'abc', 8760]);
    expect(await listProjects()).toHaveLength(1);
  });
  it('project JSON carries the TMY and stays readable without it', () => {
    const text = exportProjectJson(defaultProject(), weather);
    expect(importProjectJson(text).name).toBe('Untitled project');
    const back = importProjectWeather(text)!;
    expect({ ...back, tmy: [] }).toEqual({ ...weather, tmy: [] });
    back.tmy.forEach((h, i) => expect(Math.abs(h.ghi - tmy[i]!.ghi) + Math.abs(h.tempC - tmy[i]!.tempC)).toBeLessThan(0.002));
    expect(importProjectWeather(exportProjectJson(defaultProject()))).toBeNull();
    expect(() => importProjectWeather(text.replace(/"rows":\[\[[^\]]*\],/, '"rows":['))).toThrow(/damaged/);
  });
});
