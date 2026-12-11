import { describe, expect, it } from 'vitest';
import { defaultProject, defaultSelfUse } from '../src/defaults';
import { clockHours, hourlyLoad, parseLoadCsv } from '../src/energy/load';
import { dispatchYear, selfConsumption, selfSufficiency, steadyYear } from '../src/energy/dispatch';
import { compareBatteries, hourlyPrice, irrOf, paybackOf, profitability } from '../src/energy/economics';
import { optimiseOrientation, orientationGrid } from '../src/optimise/orientation';
import { exportProjectJson, importProjectJson, normalizeProject } from '../src/storage/projects';
import type { Project, TmyHour } from '../src/types';

const N = 8760;
const tmy: TmyHour[] = Array.from({ length: N }, (_, i) => ({ ghi: 0, dni: 0, dhi: 0, tempC: 10 + 15 * Math.sin((i / N) * 2 * Math.PI), dewPointC: 0, windSpeed: 1 }));
const sum = (a: ArrayLike<number>) => Array.from(a).reduce((x, y) => x + y, 0);
/** 4 kWh/h from 10 h to 16 h; 1 kWh/h load all day. */
const pv = Float64Array.from({ length: N }, (_, i) => (i % 24 >= 10 && i % 24 < 16 ? 4 : 0));
const load = new Float64Array(N).fill(1);
const price = new Float64Array(N).fill(0.2);
const cfg = { ...defaultSelfUse(), timeZone: 'Europe/Paris' };
const none = { ...cfg.battery, capacityKwh: 0 };
const ideal = { ...cfg.battery, capacityKwh: 10, powerKw: 10, minSoc: 0, maxSoc: 1, chargeEff: 1, dischargeEff: 1 };

describe('consumption', () => {
  it('follows the wall clock, daylight saving included', () => {
    const c = clockHours('Europe/Paris', 2.35); // TMY at Paris runs on UTC
    expect([c[0]!.hour, c[24 * 180]!.hour]).toEqual([1, 2]);
    expect(c[0]!.weekend).toBe(true); // 1 January 2023 is a Sunday
    expect(clockHours('Asia/Kolkata', 77)).toHaveLength(N);
  });
  it('adds up to the annual totals, heating in the cold hours only', () => {
    for (const profile of ['household', 'daytime', 'flat'] as const)
      expect(sum(hourlyLoad({ ...cfg, profile, annualKwh: 4000, heatingKwh: 3000 }, tmy, 48, 2))).toBeCloseTo(7000, 6);
    const heat = hourlyLoad({ ...cfg, annualKwh: 0, heatingKwh: 3000 }, tmy, 48, 2);
    heat.forEach((v, i) => expect(v > 0).toBe(tmy[i]!.tempC < 15));
  });
  it('reads a half-hourly load curve in UTC, whatever the stamps', () => {
    const rows = (stamp: (ms: number) => string) =>
      ['Horodate;Valeur', ...Array.from({ length: N * 2 }, (_, k) => {
        const start = Date.UTC(2025, 0, 1) + k * 1800000;
        const hourUtc = new Date(start).getUTCHours();
        return `${stamp(start + 1800000)};${hourUtc === 12 ? 1000 : 100}`;
      })].join('\n');
    const offset = rows((ms) => new Date(ms + 3600000).toISOString().slice(0, 19) + '+01:00');
    const f = parseLoadCsv(offset, 'Europe/Paris');
    expect([f.loadUtcW[12], f.loadUtcW[13], f.loadUtcW[4380 - (4380 % 24) + 12]]).toEqual([1000, 100, 1000]);
    expect(f.annualKwh).toBeCloseTo(365 * 3.3, 0);
    // The consumption lands on the matching TMY hours at another longitude.
    const l = hourlyLoad({ ...cfg, profile: 'file', loadUtcW: f.loadUtcW }, tmy, 48, 15);
    expect([l[12], l[13]]).toEqual([0.1, 1]);
  });
  it('reads kWh, decimal commas and French dates', () => {
    const p = (n: number) => String(n).padStart(2, '0');
    const csv = ['Date;Consommation (kWh)', ...Array.from({ length: N }, (_, k) => {
      const d = new Date(Date.UTC(2023, 0, 1) + k * 3600000);
      return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:00;0,5`;
    })].join('\n');
    expect(parseLoadCsv(csv, 'UTC').annualKwh).toBeCloseTo(4380, 6);
  });
  it('refuses daily totals and partial years', () => {
    const days = Array.from({ length: 365 }, (_, k) => `${new Date(Date.UTC(2023, 0, 1 + k)).toISOString().slice(0, 16)};12`).join('\n');
    expect(() => parseLoadCsv(days, 'UTC')).toThrow(/daily/);
    const part = Array.from({ length: 3000 }, (_, k) => `${new Date(Date.UTC(2023, 0, 1, k)).toISOString().slice(0, 16)};500`).join('\n');
    expect(() => parseLoadCsv(part, 'UTC')).toThrow(/34%/);
    expect(() => parseLoadCsv('hello', 'UTC')).toThrow(/No load curve/);
  });
});

describe('self-consumption and battery', () => {
  it('without battery', () => {
    const f = dispatchYear(pv, load, price, none);
    expect(f.direct).toBeCloseTo(6 * 365, 6);
    expect(f.exported).toBeCloseTo(18 * 365, 6);
    expect(selfConsumption(f)).toBeCloseTo(0.25, 9);
    expect(selfSufficiency(f)).toBeCloseTo(0.25, 9);
    expect(f.importCost).toBeCloseTo(18 * 365 * 0.2, 6);
  });
  it('an ideal 10 kWh battery moves 10 kWh a day', () => {
    const f = steadyYear(pv, load, price, ideal);
    expect(f.charged).toBeCloseTo(3650, 6);
    expect(f.discharged).toBeCloseTo(3650, 6);
  });
  it('conserves energy, losses included, within the SOC window', () => {
    const b = { ...ideal, minSoc: 0.2, maxSoc: 0.9, chargeEff: 0.9, dischargeEff: 0.8 };
    const f = steadyYear(pv, load, price, b);
    expect(f.direct + f.charged + f.exported).toBeCloseTo(f.pv, 6);
    expect(f.direct + f.discharged + f.imported).toBeCloseTo(f.load, 6);
    expect(f.discharged).toBeCloseTo(f.charged * 0.72, 6);
    expect(f.discharged / 365).toBeCloseTo(7 * 0.8, 6);
  });
  it('respects the power limit', () => {
    expect(steadyYear(pv, load, price, { ...ideal, powerKw: 0.5 }).charged / 365).toBeCloseTo(3, 6);
  });
});

describe('profitability', () => {
  const eco = { ...cfg.economics, pvCostPerKwp: 1000, runningCostPerKwp: 0, inverterLifeYears: 0, buyPriceGrowth: 0, exportPrice: 0, degradation: 0, discountRate: 0, years: 10 };
  const size = { kwp: 2, inverterKw: 2 };
  const base = { ...cfg, battery: none, economics: eco };
  it('matches a hand calculation', () => {
    const p = profitability(base, size, pv, load, price);
    expect(p.years[0]!.net).toBeCloseTo(438, 6); // 2190 kWh at 0.20
    expect(p.npv).toBeCloseTo(2380, 6);
    expect(p.paybackYears).toBeCloseTo(2000 / 438, 6);
    expect(p.roi).toBeCloseTo(1.19, 6);
    expect(p.lcoe).toBeCloseTo(2000 / (24 * 365 * 10), 9);
    expect(p.irr).toBeCloseTo(irrOf([-2000, ...Array(10).fill(438)])!, 9);
  });
  it('charges replacements and has no payback when the project loses money', () => {
    const p = profitability({ ...base, economics: { ...eco, inverterLifeYears: 5, inverterCostPerKw: 100, inflation: 0 } }, size, pv, load, price);
    expect(p.years.map((y) => y.replacements)).toEqual([0, 0, 0, 0, 0, 200, 0, 0, 0, 0]);
    expect(profitability({ ...base, economics: { ...eco, pvCostPerKwp: 9000 } }, size, pv, load, price).paybackYears).toBeNull();
  });
  it('payback ignores a surplus later lost to a replacement', () => {
    expect(paybackOf([-100, 10, -50, 50])).toBeCloseTo(2.5, 9);
  });
  it('off-peak hours may cross midnight', () => {
    const clock = Array.from({ length: 24 }, (_, hour) => ({ month: 1, hour, weekend: false }));
    const p = hourlyPrice({ ...eco, tariff: 'peakOffPeak', buyPrice: 2, offPeakPrice: 1, offPeakStart: 22, offPeakEnd: 6 }, clock);
    expect(sum(p)).toBe(8 * 1 + 16 * 2);
  });
  it('a bigger battery lowers purchases, never below zero', () => {
    const r = compareBatteries(base, size, pv, load, price, [0, 5, 50]);
    expect(r[1]!.result.flows.imported).toBeLessThan(r[0]!.result.flows.imported);
    expect(r[2]!.result.flows.imported).toBeGreaterThanOrEqual(-1e-9);
  });
});

describe('orientation', () => {
  const evaluate = async (t: number, a: number) => 1000 - (t - 37) ** 2 - (Math.abs(((a - 193 + 540) % 360) - 180) / 4) ** 2 * (t / 37);
  it('finds the optimum to 1°', async () => {
    const r = await optimiseOrientation({ latDeg: 48, start: { tiltDeg: 10, azimuthDeg: 90 }, free: 'both', evaluate });
    expect([r.best.tiltDeg, r.best.azimuthDeg]).toEqual([37, 193]);
    expect(r.grid).toHaveLength(r.tilts.length);
  });
  it('leaves fixed angles alone', async () => {
    const r = await optimiseOrientation({ latDeg: 48, start: { tiltDeg: 10, azimuthDeg: 90 }, free: 'tilt', evaluate });
    expect(r.best.azimuthDeg).toBe(90);
  });
  it('faces the equator', () => {
    expect(orientationGrid(-34, { tiltDeg: 0, azimuthDeg: 0 }, 'both').azimuths).toContain(0);
    expect(orientationGrid(-34, { tiltDeg: 0, azimuthDeg: 0 }, 'both').azimuths).not.toContain(180);
  });
  it('can be cancelled', async () => {
    const c = new AbortController();
    c.abort();
    await expect(optimiseOrientation({ latDeg: 48, start: { tiltDeg: 10, azimuthDeg: 90 }, free: 'both', evaluate, signal: c.signal })).rejects.toThrow(/Cancelled/);
  });
});

describe('project files', () => {
  it('keep the consumption and complete older projects', () => {
    const p = { ...defaultProject(), selfUse: { ...cfg, profile: 'file' as const, loadUtcW: Array(N).fill(250) } };
    const back = importProjectJson(exportProjectJson(p)).selfUse;
    expect([back.profile, back.loadUtcW?.length]).toEqual(['file', N]);
    const old = { ...defaultProject() } as Partial<Project>;
    delete old.selfUse;
    expect(normalizeProject(old as Project).selfUse.battery.maxSoc).toBe(0.95);
    expect(normalizeProject({ ...p, selfUse: { ...p.selfUse, loadUtcW: [1], timeZone: 'Mars/Base' } }).selfUse.profile).toBe('household');
  });
});
