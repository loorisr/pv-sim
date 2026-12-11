import { describe, expect, it } from 'vitest';
import { runSimulation } from '../src/simulate/run';
import { fitModule } from '../src/physics/module';
import { generateDemoSource } from '../src/weather/demo';
import { hoursToTmyDirect } from '../src/weather/tmy';
import { DEFAULT_INVERTER, DEFAULT_MODULE, defaultProject } from '../src/defaults';
import type { SimulationInput } from '../src/simulate/run';

function makeInput(layout: SimulationInput['layout']): SimulationInput {
  const project = defaultProject();
  const source = generateDemoSource(48.8566, 2.3522);
  const tmy = hoursToTmyDirect(source, 2.3522).hours;
  return {
    latDeg: 48.8566,
    lonDeg: 2.3522,
    tmy,
    array: project.array,
    moduleModel: fitModule(DEFAULT_MODULE).model,
    module: DEFAULT_MODULE,
    inverter: DEFAULT_INVERTER,
    layout,
  };
}

describe('hourly simulation (synthetic Paris weather)', () => {
  const layout = { modulesPerString: 14, totalStrings: 2, inverterCount: 1 };
  const result = runSimulation(makeInput(layout));

  it('produces plausible annual energy for Paris', () => {
    expect(result.annualGridKwh).toBeGreaterThan(10000);
    expect(result.specificYieldKwhPerKwp).toBeGreaterThan(600);
    expect(result.specificYieldKwhPerKwp).toBeLessThan(1600);
    expect(result.performanceRatio).toBeGreaterThan(0.6);
    expect(result.performanceRatio).toBeLessThanOrEqual(1.05);
  });

  it('energy balance telescopes to 0.01%', () => {
    const s = result.summary;
    const reconstructed =
      s.at25C -
      s.thermal -
      s.moduleQuality -
      s.lid -
      s.mismatch -
      s.dcWiring -
      s.invMinPower -
      s.invOverload -
      s.invMinVoltage -
      s.invMaxVoltage -
      s.invMaxCurrent -
      s.invConversion -
      s.acWiring -
      s.availability;
    expect(Math.abs(reconstructed - s.grid) / Math.max(s.at25C, 1)).toBeLessThan(0.0001);
    expect(Math.abs(result.monthly.reduce((a, m) => a + m.gridKwh, 0) - s.grid)).toBeLessThan(0.01);
  });

  it('no grid injection at night', () => {
    const night = result.hourly.filter((h) => h.ghi === 0);
    expect(night.length).toBeGreaterThan(1000);
    for (const h of night) expect(h.pacGridW).toBe(0);
  });

  it('summer months exceed winter months (northern hemisphere)', () => {
    const jun = result.monthly[5]!.gridKwh;
    const dec = result.monthly[11]!.gridKwh;
    expect(jun).toBeGreaterThan(dec * 2);
  });

  it('heavy DC oversizing shows up as overload loss', () => {
    const clipped = runSimulation(makeInput({ modulesPerString: 14, totalStrings: 20, inverterCount: 1 }));
    expect(clipped.overloadPctOfGrid).toBeGreaterThan(5);
    expect(clipped.summary.invOverload).toBeGreaterThan(0);
  });
});
