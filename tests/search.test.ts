import { describe, expect, it } from 'vitest';
import { checkLayout, passesBlocking } from '../src/sizing/limits';
import { searchLayouts } from '../src/sizing/search';
import { DEFAULT_INVERTER, DEFAULT_MODULE } from '../src/defaults';

const perModule = { vocAtTminV: 55, vmpAtHotV: 35, vmpAtColdV: 44 };

describe('layout search', () => {
  it('returns at most 20 candidates, all passing blocking checks, closest first', () => {
    const candidates = searchLayouts(DEFAULT_MODULE, DEFAULT_INVERTER, perModule, { kind: 'kwp', value: 5 }, { availableAreaM2: 2000 });
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.length).toBeLessThanOrEqual(20);
    for (const c of candidates) {
      const checks = checkLayout(DEFAULT_MODULE, DEFAULT_INVERTER, c.layout, perModule, { availableAreaM2: 2000 });
      expect(passesBlocking(checks)).toBe(true);
    }
    for (let i = 1; i < candidates.length; i++) {
      expect(candidates[i]!.targetDistance).toBeGreaterThanOrEqual(candidates[i - 1]!.targetDistance);
    }
    // One module is ~0.55 kWp, so the closest layout must be within one module of 5 kWp.
    expect(candidates[0]!.targetDistance).toBeLessThan(0.6);
  });

  it('respects the available area', () => {
    const candidates = searchLayouts(DEFAULT_MODULE, DEFAULT_INVERTER, perModule, { kind: 'areaM2', value: 60 }, { availableAreaM2: 62 });
    for (const c of candidates) expect(c.areaM2).toBeLessThanOrEqual(62);
  });

  it('kWh target without a specific-yield estimate throws', () => {
    expect(() =>
      searchLayouts(DEFAULT_MODULE, DEFAULT_INVERTER, perModule, { kind: 'kwhPerYear', value: 5000 }, { availableAreaM2: 2000 }),
    ).toThrow(/specific-yield/i);
  });

  it('with a specific-yield estimate, kWh target centres on the right power', () => {
    const candidates = searchLayouts(
      DEFAULT_MODULE,
      DEFAULT_INVERTER,
      perModule,
      { kind: 'kwhPerYear', value: 10000 },
      { availableAreaM2: 2000, estimatedSpecificYieldKwhPerKwp: 1000 },
    );
    expect(candidates[0]!.kwp).toBeGreaterThan(9);
    expect(candidates[0]!.kwp).toBeLessThan(11);
  });
});
