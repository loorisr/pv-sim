import { describe, expect, it } from 'vitest';
import { checkLayout, vocAtTemp } from '../src/sizing/limits';
import { DEFAULT_INVERTER, DEFAULT_MODULE } from '../src/defaults';

const module_ = DEFAULT_MODULE;
const inverter = DEFAULT_INVERTER;
// Hand-calculated per-module design values:
// Voc(-10C) = 50 * (1 - 0.0025 * (-35)) = 54.375 V; Vmp hot 35 V; Vmp cold 44 V.
const perModule = { vocAtTminV: vocAtTemp(module_, -10), vmpAtHotV: 35, vmpAtColdV: 44 };

const byId = (checks: ReturnType<typeof checkLayout>, id: string) => checks.find((c) => c.id === id)!;

describe('sizing limits (hand-calculated)', () => {
  it('Voc at −10 °C uses the datasheet μVoc', () => {
    expect(perModule.vocAtTminV).toBeCloseTo(54.375, 6);
  });

  it('cold voltage: 14 modules pass, 21 fail (blocking)', () => {
    const pass = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 2, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(pass, 'coldVoc').pass).toBe(true);
    expect(byId(pass, 'coldVoc').value).toBeCloseTo(14 * 54.375, 6);
    const fail = checkLayout(module_, inverter, { modulesPerString: 21, totalStrings: 2, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(fail, 'coldVoc').pass).toBe(false); // 21*54.375 = 1141.9 > 1100
    expect(byId(fail, 'coldVoc').severity).toBe('blocking');
  });

  it('cold voltage is also capped by the module max system voltage', () => {
    const small = { ...module_, maxSystemVoltageV: 700 };
    const checks = checkLayout(small, inverter, { modulesPerString: 14, totalStrings: 2, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(checks, 'coldVoc').pass).toBe(false); // 761.25 > 700
  });

  it('hot voltage: 14×35 = 490 V passes MPPT min 200; 5 fails', () => {
    const pass = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 2, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(pass, 'hotVoltage').pass).toBe(true);
    const fail = checkLayout(module_, inverter, { modulesPerString: 5, totalStrings: 2, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(fail, 'hotVoltage').pass).toBe(false);
  });

  it('short-circuit current per MPPT (blocking) with balancing', () => {
    // 4 strings over 1 inverter × 2 MPPTs => 2 per MPPT => 2 * 13.8 = 27.6 A ≤ 40 A pass.
    const pass = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 4, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(pass, 'shortCircuitCurrent').value).toBeCloseTo(27.6, 6);
    expect(byId(pass, 'shortCircuitCurrent').pass).toBe(true);
    // 6 strings => 3 per MPPT => 41.4 A > 40 A fail.
    const fail = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 6, inverterCount: 1 }, perModule, { availableAreaM2: 200 });
    expect(byId(fail, 'shortCircuitCurrent').pass).toBe(false);
  });

  it('Isc safety factor is applied when set', () => {
    const checks = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 4, inverterCount: 1 }, perModule, {
      availableAreaM2: 200,
      iscSafetyFactor: 1.5,
    });
    expect(byId(checks, 'shortCircuitCurrent').value).toBeCloseTo(2 * 13.8 * 1.5, 6);
    expect(byId(checks, 'shortCircuitCurrent').pass).toBe(false);
  });

  it('area check (blocking)', () => {
    const checks = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 4, inverterCount: 1 }, perModule, { availableAreaM2: 100 });
    // 56 modules * (1.134*2.278 = 2.583 m²) = 144.7 m² > 100
    expect(byId(checks, 'area').pass).toBe(false);
    expect(byId(checks, 'area').value).toBeCloseTo(56 * 1.134 * 2.278, 3);
  });

  it('overload loss warning above threshold', () => {
    const base = { availableAreaM2: 500 };
    const ok = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 4, inverterCount: 1 }, perModule, { ...base, overloadLossPct: 2.5 });
    expect(byId(ok, 'overloadLoss').pass).toBe(true);
    const bad = checkLayout(module_, inverter, { modulesPerString: 14, totalStrings: 4, inverterCount: 1 }, perModule, { ...base, overloadLossPct: 4 });
    expect(byId(bad, 'overloadLoss').pass).toBe(false);
    expect(byId(bad, 'overloadLoss').severity).toBe('warning');
  });
});
