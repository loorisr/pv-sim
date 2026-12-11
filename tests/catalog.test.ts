import { describe, expect, it } from 'vitest';
import { INVERTER_CATALOG, MODULE_CATALOG, catalogName, isMicroinverter, microinverterLayout } from '../src/equipment/catalog';
import { fitModule, modelVmpAt } from '../src/physics/module';
import { checkLayout, passesBlocking, vocAtTemp } from '../src/sizing/limits';
import { searchLayouts } from '../src/sizing/search';
import { modulePnomWp } from '../src/types';

const module = (name: string) => MODULE_CATALOG.find((e) => e.item.name.includes(name))!.item;
const inverter = (name: string) => INVERTER_CATALOG.find((e) => e.item.name.includes(name))!.item;
const atDesign = (m: ReturnType<typeof module>) => {
  const { model } = fitModule(m);
  return { vocAtTminV: vocAtTemp(m, -10), vmpAtHotV: modelVmpAt(model, 70), vmpAtColdV: modelVmpAt(model, -10) };
};

describe('equipment catalogue', () => {
  it('has unique names', () => {
    for (const c of [MODULE_CATALOG, INVERTER_CATALOG]) expect(new Set(c.map((e) => e.item.name)).size).toBe(c.length);
  });

  for (const { item } of MODULE_CATALOG) {
    it(`${item.name} fits, at its rated power`, () => {
      const rated = Number(/(\d+) Wp/.exec(item.name)![1]);
      expect(Math.abs(modulePnomWp(item) / rated - 1)).toBeLessThan(0.003);
      expect(Math.abs(fitModule(item).stcDeviations.pmpp)).toBeLessThan(0.002);
    });
  }

  for (const { item, group } of INVERTER_CATALOG) {
    it(`${item.name} is consistent`, () => {
      expect(item.mpptMinV).toBeLessThanOrEqual(item.fullPowerVoltageV);
      expect(item.fullPowerVoltageV).toBeLessThan(item.mpptMaxV);
      expect(item.mpptMaxV).toBeLessThanOrEqual(item.maxDcVoltageV);
      expect(item.etaEuro).toBeLessThan(item.etaMax);
      expect(isMicroinverter(item)).toBe(group.startsWith('Micro'));
      if (!isMicroinverter(item)) return;
      expect(group).toContain(`${item.mpptCount} module`);
      // Each microinverter accepts at least one module of the catalogue.
      const ok = MODULE_CATALOG.some(({ item: m }) =>
        passesBlocking(checkLayout(m, item, { modulesPerString: 1, totalStrings: item.mpptCount, inverterCount: 1 }, atDesign(m), { availableAreaM2: 100 })));
      expect(ok).toBe(true);
    });
  }

  it('recognises an untouched entry, not an edited one', () => {
    const m = module('LONGi');
    expect(catalogName(MODULE_CATALOG, { ...m })).toBe(m.name);
    expect(catalogName(MODULE_CATALOG, { ...m, vocV: m.vocV + 1 })).toBe('');
  });

  it('rewires the same modules on microinverters', () => {
    const plane = { tiltDeg: 30, azimuthDeg: 90, availableAreaM2: 50, modulesPerString: 5, strings: 1 };
    const r = microinverterLayout(inverter('HMS-800-2T'), { modulesPerString: 14, totalStrings: 2, inverterCount: 1 }, [plane]);
    expect(r.layout).toEqual({ modulesPerString: 1, totalStrings: 28, inverterCount: 17 });
    expect(r.extraPlanes[0]).toMatchObject({ modulesPerString: 1, strings: 5 });
  });

  it('searches microinverter layouts beyond 20 inverters, one per input', () => {
    const m = module('JAM54D40');
    for (const name of ['IQ8HC', 'HMS-800-2T']) {
      const inv = inverter(name);
      const found = searchLayouts(m, inv, atDesign(m), { kind: 'kwp', value: 13.8 }, { availableAreaM2: 100 });
      expect(found[0]!.layout).toEqual({ modulesPerString: 1, totalStrings: 30, inverterCount: 30 / inv.mpptCount });
      for (const c of found) expect(c.layout.inverterCount).toBe(Math.ceil(c.layout.totalStrings / inv.mpptCount));
      expect(passesBlocking(checkLayout(m, inv, found[0]!.layout, atDesign(m), { availableAreaM2: 100 }))).toBe(true);
    }
  });
});
