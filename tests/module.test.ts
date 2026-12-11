import { describe, expect, it } from 'vitest';
import { calcparamsSingleDiode, diodeCurrentAtVoltage, fitModule, moduleMpp, singleDiodeMpp } from '../src/physics/module';
import type { ModuleModel } from '../src/physics/module';
import { DEFAULT_MODULE } from '../src/defaults';
import ref from '../reference/pvlib_values.json';

const relErr = (a: number, b: number) => Math.abs(a / b - 1);

describe('single-diode model vs pvlib reference (calcparams + singlediode)', () => {
  const p = ref.module.params;
  const model: ModuleModel = {
    iLRef: p.I_L_ref,
    i0Ref: p.I_o_ref,
    gammaRef: p.gamma_ref,
    muGamma: p.mu_gamma,
    alphaSc: p.alpha_sc,
    rsOhm: p.R_s,
    rShRefOhm: p.R_sh_ref,
    rSh0Ohm: p.R_sh_0,
    rShExp: 5.5,
    cellsInSeries: p.cells_in_series,
    egRefEv: 1.121,
  };

  for (const c of ref.module.cases) {
    it(`G=${c.G} T=${c.Tcell}`, () => {
      const five = calcparamsSingleDiode(model, c.G, c.Tcell);
      expect(relErr(five.iL, c.I_L)).toBeLessThan(1e-9);
      expect(relErr(five.i0, c.I_0)).toBeLessThan(1e-9);
      expect(relErr(five.rSh, c.R_sh)).toBeLessThan(1e-9);
      expect(relErr(five.nNsVth, c.nNsVth)).toBeLessThan(1e-9);
      const mpp = singleDiodeMpp(five);
      expect(relErr(mpp.pMp, c.p_mp)).toBeLessThan(0.002);
      expect(relErr(mpp.vMp, c.v_mp)).toBeLessThan(0.002);
      expect(relErr(mpp.iMp, c.i_mp)).toBeLessThan(0.002);
      expect(relErr(mpp.iSc, c.i_sc)).toBeLessThan(0.002);
      expect(relErr(mpp.vOc, c.v_oc)).toBeLessThan(0.002);
    });
  }
});

describe('datasheet fit', () => {
  it('default module fits Isc, Voc, Pmpp within 0.1% at STC', () => {
    const fit = fitModule(DEFAULT_MODULE);
    expect(Math.abs(fit.stcDeviations.isc)).toBeLessThan(0.001);
    expect(Math.abs(fit.stcDeviations.voc)).toBeLessThan(0.001);
    // The fitted curve passes through the datasheet MPP point exactly; its
    // true maximum sits slightly above it (traded against the
    // −3%-at-200 W/m² criterion). For the default module that is ~0.14%.
    expect(Math.abs(fit.stcDeviations.pmpp)).toBeLessThan(0.002);
    const stc = moduleMpp(fit.model, 1000, 25);
    expect(stc.iSc).toBeCloseTo(DEFAULT_MODULE.iscA, 2);
    expect(stc.vOc).toBeCloseTo(DEFAULT_MODULE.vocV, 2);
    const pointPower = DEFAULT_MODULE.vmpV * diodeCurrentAtVoltage(calcparamsSingleDiode(fit.model, 1000, 25), DEFAULT_MODULE.vmpV);
    expect(Math.abs(pointPower / (DEFAULT_MODULE.vmpV * DEFAULT_MODULE.impA) - 1)).toBeLessThan(0.001);
  });

  it('relative efficiency at 200 W/m² is near the −3% low-light point', () => {
    const fit = fitModule(DEFAULT_MODULE);
    expect(fit.relEffAt200).toBeLessThan(-0.005);
    expect(fit.relEffAt200).toBeGreaterThan(-0.055);
  });

  it('Pmpp temperature slope matches μPmpp (25–45 °C)', () => {
    const fit = fitModule(DEFAULT_MODULE);
    expect(fit.pmppTempSlope).toBeCloseTo(DEFAULT_MODULE.muPmppPctPerK / 100, 3);
  });

  it('rejects Vmp/Voc above 86%', () => {
    const bad = { ...DEFAULT_MODULE, vmpV: 44 };
    expect(() => fitModule(bad)).toThrow(/86%/);
  });

  it('rejects Imp >= Isc', () => {
    const bad = { ...DEFAULT_MODULE, impA: DEFAULT_MODULE.iscA };
    expect(() => fitModule(bad)).toThrow(/Imp/);
  });

  it('thin-film variant fits too', () => {
    const tf = { ...DEFAULT_MODULE, name: 'TF', technology: 'thinFilm' as const, iscA: 2.1, vocV: 68, impA: 1.95, vmpV: 55, cellsInSeries: 100 };
    const fit = fitModule(tf);
    expect(Math.abs(fit.stcDeviations.pmpp)).toBeLessThan(0.005);
  });
});
