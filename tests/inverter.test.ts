import { describe, expect, it } from 'vitest';
import { EURO_WEIGHTS, inverterEfficiency, runInverter } from '../src/physics/inverter';
import { DEFAULT_INVERTER } from '../src/defaults';

describe('inverter efficiency curve', () => {
  it('peaks at ηmax at 60% load and has ηEuro as its Euro-weighted mean', () => {
    expect(inverterEfficiency(0.6, 0.982, 0.975)).toBeCloseTo(0.982, 10);
    const euro = EURO_WEIGHTS.reduce((s, [p, w]) => s + w * inverterEfficiency(p, 0.982, 0.975), 0);
    expect(euro).toBeCloseTo(0.975, 10);
    // Low-load knee: clearly worse at 5% than at 20%.
    expect(inverterEfficiency(0.05, 0.982, 0.975)).toBeLessThan(0.93);
    expect(inverterEfficiency(0, 0.982, 0.975)).toBe(0);
  });

  it('never exceeds ηmax', () => {
    for (let p = 0.01; p <= 1.5; p += 0.01) {
      expect(inverterEfficiency(p, 0.982, 0.975)).toBeLessThanOrEqual(0.982 + 1e-12);
    }
  });
});

describe('inverter limits and loss causes', () => {
  const inv = DEFAULT_INVERTER; // 10 kW AC, ηmax 0.982, MPPT 200-1000, Vmax 1100, Vfull 400

  it('normal operation converts with losses accounted', () => {
    const op = { dcVoltageV: 550, dcCurrentA: 10, dcPowerW: 5500 };
    const r = runInverter(inv, 1, op);
    expect(r.pacW).toBeGreaterThan(0);
    expect(r.pacW + r.lossConversionW).toBeCloseTo(5500, 6);
  });

  it('above max voltage everything is lost as max-voltage', () => {
    const r = runInverter(inv, 1, { dcVoltageV: 1200, dcCurrentA: 10, dcPowerW: 12000 });
    expect(r.pacW).toBe(0);
    expect(r.lossMaxVoltageW).toBe(12000);
  });

  it('below MPPT minimum everything is lost as min-voltage', () => {
    const r = runInverter(inv, 1, { dcVoltageV: 150, dcCurrentA: 10, dcPowerW: 1500 });
    expect(r.pacW).toBe(0);
    expect(r.lossMinVoltageW).toBe(1500);
  });

  it('moves along the I/V curve at the voltage limits instead of losing everything', () => {
    const currentAt = (v: number) => Math.max(0, 10 * (1 - (v / 220) ** 8));
    const r = runInverter(inv, 1, { dcVoltageV: 180, dcCurrentA: currentAt(180), dcPowerW: 180 * currentAt(180), currentAt });
    const expected = 200 * currentAt(200);
    expect(r.lossMinVoltageW).toBeCloseTo(180 * currentAt(180) - expected, 6);
    expect(r.pacW).toBeGreaterThan(0.9 * expected);
  });

  it('a current limit that still allows Pnom is masked by the overload loss', () => {
    const r = runInverter(inv, 1, { dcVoltageV: 600, dcCurrentA: 60, dcPowerW: 36000 });
    expect(r.lossOverloadW).toBeGreaterThan(0);
    expect(r.lossMaxCurrentW).toBe(0);
  });

  it('below full-power voltage the current is limited to PnomDC / VminPnom', () => {
    // V=200 (MPPT min), full power at 400: allowed DC ≈ PdcNom * 0.5.
    const r = runInverter(inv, 1, { dcVoltageV: 200, dcCurrentA: 40, dcPowerW: 8000 });
    expect(r.lossMaxCurrentW).toBeGreaterThan(0);
    expect(r.pacW).toBeGreaterThan(0);
    expect(r.pacW).toBeLessThanOrEqual(inv.pacNomW);
  });

  it('overload caps AC at nominal', () => {
    const r = runInverter(inv, 1, { dcVoltageV: 600, dcCurrentA: 40, dcPowerW: 24000 });
    expect(r.pacW).toBeCloseTo(inv.pacNomW, 6);
    expect(r.lossOverloadW).toBeGreaterThan(0);
  });

  it('below start-up power is lost as min-power', () => {
    const r = runInverter(inv, 1, { dcVoltageV: 500, dcCurrentA: 0.01, dcPowerW: 5 });
    expect(r.pacW).toBe(0);
    expect(r.lossMinPowerW).toBeCloseTo(5, 9);
  });
});
