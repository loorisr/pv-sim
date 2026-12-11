/** Conformity with the reference model equations (see docs/MODEL_REFERENCE.md). */
import { describe, expect, it } from 'vitest';
import { iamAt, integratedIam } from '../src/physics/iam';
import { decompose, erbsDiffuseFraction } from '../src/physics/decomposition';
import { sunForInterval, sunPosition } from '../src/physics/sun';
import { runSimulation } from '../src/simulate/run';
import type { SimulationInput } from '../src/simulate/run';
import { fitModule } from '../src/physics/module';
import { defaultProject } from '../src/defaults';
import { generateDemoSource } from '../src/weather/demo';
import { hoursToTmyDirect } from '../src/weather/tmy';
import { parsePvgisCsv } from '../src/weather/pvgis';
import { normalizeProject } from '../src/storage/projects';

const cosd = (d: number) => Math.cos((d * Math.PI) / 180);

const input = (patch: Partial<SimulationInput['array']> = {}, more: Partial<SimulationInput> = {}): SimulationInput => {
  const p = defaultProject();
  return {
    latDeg: 48.8566, lonDeg: 2.3522,
    tmy: hoursToTmyDirect(generateDemoSource(48.8566, 2.3522), 2.3522).hours,
    array: { ...p.array, ...patch },
    moduleModel: fitModule(p.module).model, module: p.module, inverter: p.inverter,
    layout: { modulesPerString: 14, totalStrings: 2, inverterCount: 1 },
    ...more,
  };
};

describe('Fresnel IAM', () => {
  it('normal glass: hand-computed single air-glass interface', () => {
    // 70°: Rs = 0.3104, Rp = 0.0412 -> T = 0.8242; normal T = 0.9566.
    expect(iamAt(cosd(70), 'fresnelGlass')).toBeCloseTo(0.8617, 2);
    expect(iamAt(1, 'fresnelGlass')).toBe(1);
    expect(iamAt(0, 'fresnelGlass')).toBe(0);
  });
  it('AR glass is better than normal glass at high incidence', () => {
    for (const a of [50, 60, 70, 80]) expect(iamAt(cosd(a), 'fresnelAr')).toBeGreaterThan(iamAt(cosd(a), 'fresnelGlass'));
  });
  it('integration: isotropic sky ~0.95; grazing ground is worse for low tilts', () => {
    const r = integratedIam(30, 'fresnelGlass');
    expect(r.diffuse).toBeGreaterThan(0.93);
    expect(r.diffuse).toBeLessThan(0.97);
    expect(r.ground).toBeLessThan(r.diffuse);
    const flat = integratedIam(90, 'fresnelGlass');
    expect(flat.ground).toBeCloseTo(flat.diffuse, 2);
  });
});

describe('irradiance decomposition', () => {
  it('Erbs is continuous at its published breakpoints', () => {
    for (const k of [0.22, 0.8]) expect(Math.abs(erbsDiffuseFraction(k) - erbsDiffuseFraction(k + 1e-9))).toBeLessThan(0.01);
  });
  const end = Date.UTC(2023, 5, 21, 12);
  const base = { endUtcMs: end, ghi: 700, dni: 0, dhi: 200, tempC: 20, dewPointC: 10, windSpeed: 2 };
  const sinH = Math.sin((sunForInterval(end - 3600000, end, 48.9, 2.35).elevationDeg * Math.PI) / 180);
  it.each([[{ dni: false, dhi: true }], [{ dni: false, dhi: false }]])('GHI = DHI + DNI sin(h) for %o', (have) => {
    const h = decompose([base], have, 48.9, 2.35, 0)[0]!;
    expect(h.dhi + h.dni * sinH).toBeCloseTo(700, 6);
    expect(h.dni).toBeGreaterThan(0);
  });
});

describe('time conventions', () => {
  it('sunrise hour uses the middle of the sunlit part', () => {
    // Paris, 21 March: sunrise shortly after 05:50 UTC, inside 05:00-06:00.
    const s = Date.UTC(2023, 2, 21, 5);
    const pos = sunForInterval(s, s + 3600000, 48.8566, 2.3522);
    expect(sunPosition(s + 1800000, 48.8566, 2.3522).elevationDeg).toBeLessThan(0);
    expect(pos.elevationDeg).toBeGreaterThan(0);
  });
  it('PVGIS header offset and series minutes become a time shift', () => {
    const head = 'time(UTC),T2m,RH,G(h),Gb(n),Gd(h),WS10m';
    expect(parsePvgisCsv(`Irradiance Time Offset (h): 0.18\n${head}\n20200601:1200,20,50,500,400,200,2`).timeShiftH).toBeCloseTo(-0.32, 6);
    expect(parsePvgisCsv(`${head}\n20200601:1210,20,50,500,400,200,2`).timeShiftH).toBeCloseTo(10 / 60 - 0.5, 6);
  });
});

describe('simulation chain', () => {
  const r = runSimulation(input());
  const s = r.summary;
  it('irradiation cascade closes', () => {
    expect(s.globInc - s.horizonLoss - s.iamLoss - s.soilingLoss).toBeCloseTo(s.globEff, 6);
    expect(s.nominal - s.irradianceLevel - s.at25C).toBeLessThan(0.5);
    expect(s.globInc).toBeCloseTo(r.poaAnnualKwhM2, 6);
  });
  it('horizon removes beam and circumsolar but not the PR reference irradiation', () => {
    const horizon = [{ azimuthDeg: 0, elevationDeg: 89 }];
    const b = runSimulation(input({ horizon }));
    expect(b.poaAnnualKwhM2).toBeCloseTo(r.poaAnnualKwhM2, 6);
    expect(b.summary.globEff).toBeLessThan(0.7 * s.globEff);
    expect(b.performanceRatio).toBeLessThan(r.performanceRatio);
  });
  it('a negative module quality loss is a gain', () => {
    const g = runSimulation(input({ moduleQualityLoss: -0.0075 }));
    expect(g.summary.moduleQuality).toBeLessThan(0);
    expect(g.annualGridKwh).toBeGreaterThan(r.annualGridKwh);
  });
  it('cell temperature uses the operating efficiency: T - Ta = 0.9 G (1-eta)/Uc', () => {
    const h = r.hourly.reduce((a, b) => (b.effectiveWm2 > a.effectiveWm2 ? b : a));
    const eta = 1 - ((h.tcellC - h.tempC) * 29) / (0.9 * h.effectiveWm2);
    expect(eta).toBeGreaterThan(0.17);
    expect(eta).toBeLessThan(0.23);
  });
  it('strings below the MPPT window still produce (clipped on the I/V curve)', () => {
    const p = defaultProject();
    const low = runSimulation(input({}, { inverter: { ...p.inverter, mpptMinV: 590, fullPowerVoltageV: 0 } }));
    expect(low.summary.invMinVoltage).toBeGreaterThan(0);
    expect(low.annualGridKwh).toBeGreaterThan(0.5 * r.annualGridKwh);
  });
});

describe('older projects', () => {
  it('migrates old projects without IAM or with the removed ASHRAE model to Fresnel', () => {
    const p = defaultProject();
    const { iamModel: _drop, ...array } = p.array;
    expect(normalizeProject({ ...p, array: array as typeof p.array }).array.iamModel).toBe('fresnelGlass');
    const legacy = JSON.parse(JSON.stringify({ ...p, array: { ...p.array, iamModel: 'ashrae' } }));
    expect(normalizeProject(legacy).array.iamModel).toBe('fresnelGlass');
  });
});
