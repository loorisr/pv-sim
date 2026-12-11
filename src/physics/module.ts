/**
 * Single-diode module model (Sauer et al., IEEE JPV 2015; validated against
 * pvlib's `calcparams_pvsyst` + `singlediode` reference implementation).
 *
 * Datasheet translation:
 *  1. Rsh(STC) = Vmp / (0.2 * (Isc - Imp))
 *  2. Rsh(0)   = 4 * Rsh (crystalline) or 12 * Rsh (most thin film); exponent 5.5
 *  3. For a given Rs, solve IL_ref, I0_ref, gamma_ref through Isc, Voc, MPP
 *  4. Rs is chosen (search) so the relative efficiency at 200 W/m² is −3%
 *     (low-light criterion), combined with keeping the STC Pmpp error small;
 *     the achieved values are reported in the fit result.
 *  5. muGamma is adjusted so the 25-45 °C Pmpp slope equals muPmpp.
 *  6. Inconsistent datasheets are rejected (e.g. Vmp/Voc > 86%).
 * Manual Rs / Rsh overrides are supported.
 */

import type { ModuleDatasheet } from '../types';

export const KB = 1.380649e-23; // J/K
export const QE = 1.602176634e-19; // C
const VT_REF = (KB * 298.15) / QE; // thermal voltage at 25 °C

export interface ModuleModel {
  iLRef: number;
  i0Ref: number;
  gammaRef: number;
  muGamma: number; // 1/K
  alphaSc: number; // A/K
  rsOhm: number;
  rShRefOhm: number;
  rSh0Ohm: number;
  rShExp: number;
  cellsInSeries: number;
  egRefEv: number;
}

export interface FitResult {
  model: ModuleModel;
  /** Datasheet vs fitted-curve deviations at STC (fractions). */
  stcDeviations: { isc: number; voc: number; pmpp: number };
  /** (eta at 200 W/m², 25 °C) / (eta at 1000 W/m², 25 °C) - 1, fraction. Low-light target ≈ -3%. */
  relEffAt200: number;
  /** Fitted Pmpp temperature slope 25-45 °C, fraction/K (negative). */
  pmppTempSlope: number;
  warnings: string[];
}

export const RSH_EXP = 5.5;

export function egRefForTechnology(tech: ModuleDatasheet['technology']): number {
  // "Temperature behaviour" literature values: Si 1.12, CIS 1.03, a-Si 1.7, CdTe 1.5 eV.
  return tech === 'crystalline' ? 1.12 : tech === 'cis' ? 1.03 : tech === 'aSi' ? 1.7 : 1.5;
}

export function validateDatasheet(m: ModuleDatasheet): string | null {
  if (!(m.iscA > 0 && m.vocV > 0 && m.impA > 0 && m.vmpV > 0)) return 'Isc, Voc, Imp and Vmp must all be positive.';
  if (m.vmpV >= m.vocV) return 'Vmp must be below Voc.';
  if (m.impA >= m.iscA) return 'Imp must be below Isc.';
  // Ratios above 84% used to be advised against; current TOPCon and back-contact
  // modules reach 84.7% and still fit well. The TOPCon 2.0 generation (e.g. DualSun
  // Flash 500, 85.8%) fits well too, so the guard is set at 86%: beyond that
  // the single-diode model cannot reproduce the MPP knee reliably.
  if (m.vmpV / m.vocV > 0.86)
    return `Vmp/Voc = ${((100 * m.vmpV) / m.vocV).toFixed(1)}% exceeds 86% — the datasheet values are inconsistent for a single-diode fit. Check Vmp/Voc (half-cut modules: use cells electrically in series).`;
  const ff = (m.vmpV * m.impA) / (m.vocV * m.iscA);
  if (ff < 0.5 || ff > 0.92) return `Fill factor ${(ff * 100).toFixed(1)}% is implausible — check the datasheet values.`;
  if (m.cellsInSeries < 1 || !Number.isFinite(m.cellsInSeries)) return 'Cells in series must be at least 1.';
  if (m.maxSystemVoltageV <= 0) return 'Maximum system voltage must be positive.';
  return null;
}

export interface FiveParams {
  iL: number;
  i0: number;
  rs: number;
  rSh: number;
  nNsVth: number;
}

/** pvlib single-diode translation, identical formulas. */
export function calcparamsSingleDiode(
  model: ModuleModel,
  effectiveIrradianceWm2: number,
  tempCellC: number,
): FiveParams {
  const G = Math.max(0, effectiveIrradianceWm2);
  const T = tempCellC + 273.15;
  const Tref = 298.15;
  const gamma = model.gammaRef + model.muGamma * (tempCellC - 25);
  const nNsVth = (gamma * KB * model.cellsInSeries * T) / QE;
  const iL = (G / 1000) * (model.iLRef + model.alphaSc * (T - Tref));
  const i0 =
    model.i0Ref *
    (T / Tref) ** 3 *
    Math.exp(((QE * model.egRefEv) / (KB * Math.max(0.05, gamma))) * (1 / Tref - 1 / T));
  const expNeg = Math.exp(-model.rShExp);
  const base = Math.max(0, (model.rShRefOhm - model.rSh0Ohm * expNeg) / (1 - expNeg));
  const rSh = base + (model.rSh0Ohm - base) * Math.exp((-model.rShExp * G) / 1000);
  return { iL, i0, rs: model.rsOhm, rSh, nNsVth };
}

/** Current at a given terminal voltage, solving the implicit single-diode equation by Newton. */
export function diodeCurrentAtVoltage(p: FiveParams, voltageV: number, vocApproxV?: number): number {
  if (p.iL <= 0) return 0;
  const voc = vocApproxV ?? approxVoc(p);
  let current = Math.min(p.iL, Math.max(0, p.iL * (1 - voltageV / Math.max(voc, 1e-9))));
  for (let iter = 0; iter < 30; iter++) {
    const vd = voltageV + current * p.rs;
    const arg = Math.min(700, vd / p.nNsVth);
    const e = Math.exp(arg);
    const f = p.iL - p.i0 * (e - 1) - vd / p.rSh - current;
    const df = (-p.i0 * e * p.rs) / p.nNsVth - p.rs / p.rSh - 1;
    const delta = -f / df;
    current += delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return current;
}

export function approxVoc(p: FiveParams): number {
  if (p.iL <= 0 || p.i0 <= 0) return 0;
  // Voc solves IL - I0(exp(Voc/a)-1) - Voc/Rsh = 0; iterate ignoring then including shunt.
  let voc = p.nNsVth * Math.log(p.iL / p.i0 + 1);
  for (let i = 0; i < 4; i++) {
    const diode = p.iL - voc / p.rSh;
    if (diode <= 0) break;
    voc = p.nNsVth * Math.log(diode / p.i0 + 1);
  }
  return Math.max(0, voc);
}

export interface MppPoint {
  iMp: number;
  vMp: number;
  pMp: number;
  iSc: number;
  vOc: number;
}

/** Maximum-power point by golden-section search on P(V) = V*I(V). */
export function singleDiodeMpp(p: FiveParams): MppPoint {
  if (p.iL <= 0 || p.i0 <= 0) return { iMp: 0, vMp: 0, pMp: 0, iSc: 0, vOc: 0 };
  const vOc = approxVoc(p);
  const iSc = diodeCurrentAtVoltage(p, 0, vOc);
  if (vOc <= 0 || iSc <= 0) return { iMp: 0, vMp: 0, pMp: 0, iSc: 0, vOc };
  const gr = (Math.sqrt(5) - 1) / 2;
  let lo = 0;
  let hi = vOc;
  let c = hi - gr * (hi - lo);
  let d = lo + gr * (hi - lo);
  let fc = c * diodeCurrentAtVoltage(p, c, vOc);
  let fd = d * diodeCurrentAtVoltage(p, d, vOc);
  for (let i = 0; i < 36; i++) {
    if (fc < fd) {
      lo = c;
      c = d;
      fc = fd;
      d = lo + gr * (hi - lo);
      fd = d * diodeCurrentAtVoltage(p, d, vOc);
    } else {
      hi = d;
      d = c;
      fd = fc;
      c = hi - gr * (hi - lo);
      fc = c * diodeCurrentAtVoltage(p, c, vOc);
    }
  }
  const vMp = (lo + hi) / 2;
  const iMp = diodeCurrentAtVoltage(p, vMp, vOc);
  return { iMp, vMp, pMp: vMp * iMp, iSc, vOc };
}

export function moduleMpp(model: ModuleModel, irradianceWm2: number, tempCellC: number): MppPoint {
  return singleDiodeMpp(calcparamsSingleDiode(model, irradianceWm2, tempCellC));
}

/** Solve IL_ref, I0_ref for given gamma_ref and Rs such that the curve passes through (0,Isc) and (Voc,0) at STC. */
function solveIL_I0(
  m: ModuleDatasheet,
  rShRef: number,
  gammaRef: number,
  rs: number,
): { iLRef: number; i0Ref: number } {
  const a = gammaRef * m.cellsInSeries * VT_REF;
  const eVoc = Math.exp(Math.min(700, m.vocV / a));
  const eSc = Math.exp(Math.min(700, (m.iscA * rs) / a));
  // IL - I0*(eVoc-1) = Voc/Rsh ; IL - I0*(eSc-1) = Isc + Isc*Rs/Rsh
  const rhsVoc = m.vocV / rShRef;
  const rhsSc = m.iscA + (m.iscA * rs) / rShRef;
  const denom = eVoc - eSc;
  if (denom === 0) throw new Error('Singular datasheet fit (gamma/Rs).');
  const i0Ref = (rhsSc - rhsVoc) / denom;
  const iLRef = rhsVoc + i0Ref * (eVoc - 1);
  return { iLRef, i0Ref };
}

/** Gamma such that I(Vmp) = Imp at STC, for fixed Rs/Rsh. Bisection; null when no bracket. */
function gammaForRs(
  m: ModuleDatasheet,
  rShRef: number,
  rs: number,
): { gamma: number; iLRef: number; i0Ref: number } | null {
  const resid = (gamma: number): number => {
    const { iLRef, i0Ref } = solveIL_I0(m, rShRef, gamma, rs);
    if (!(iLRef > 0) || !(i0Ref > 0)) return Number.NaN;
    const p: FiveParams = { iL: iLRef, i0: i0Ref, rs, rSh: rShRef, nNsVth: gamma * m.cellsInSeries * VT_REF };
    return diodeCurrentAtVoltage(p, m.vmpV) - m.impA;
  };
  let lo = 0.2;
  let hi = 3.5;
  const flo = resid(lo);
  const fhi = resid(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) {
    // Scan for a sign change (residual is not guaranteed monotonic over the full range).
    let prevG = lo;
    let prevF = flo;
    let found: [number, number] | null = null;
    for (let g = lo + 0.05; g <= hi + 1e-9; g += 0.05) {
      const f = resid(g);
      if (Number.isFinite(f) && Number.isFinite(prevF) && prevF * f <= 0) {
        found = [prevG, g];
        break;
      }
      prevG = g;
      prevF = f;
    }
    if (!found) return null;
    [lo, hi] = found;
  }
  let flo2 = resid(lo);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const fm = resid(mid);
    if (!Number.isFinite(fm)) return null;
    if (flo2 * fm <= 0) {
      hi = mid;
    } else {
      lo = mid;
      flo2 = fm;
    }
  }
  const gamma = (lo + hi) / 2;
  const { iLRef, i0Ref } = solveIL_I0(m, rShRef, gamma, rs);
  return { gamma, iLRef, i0Ref };
}

/**
 * Fit a module model to its datasheet. Throws with a clear message when the
 * datasheet cannot be fitted (then suggest manual Rs/Rsh).
 */
export function fitModule(m: ModuleDatasheet): FitResult {
  const invalid = validateDatasheet(m);
  if (invalid) throw new Error(invalid);

  const alphaSc = (m.muIscPctPerK / 100) * m.iscA;
  const rShRefFitted = m.vmpV / (0.2 * (m.iscA - m.impA));
  let rShRef = m.overrideRshRefOhm && m.overrideRshRefOhm > 0 ? m.overrideRshRefOhm : rShRefFitted;
  const rSh0Ratio = (m.technology === 'crystalline' ? 4 : 12);
  const egRef = egRefForTechnology(m.technology);
  const pTarget = m.vmpV * m.impA;

  const evalRs = (rs: number) => {
    const sol = gammaForRs(m, rShRef, rs);
    if (!sol) return null;
    const model: ModuleModel = {
      iLRef: sol.iLRef,
      i0Ref: sol.i0Ref,
      gammaRef: sol.gamma,
      muGamma: 0,
      alphaSc,
      rsOhm: rs,
      rShRefOhm: rShRef,
      rSh0Ohm: rSh0Ratio * rShRef,
      rShExp: RSH_EXP,
      cellsInSeries: m.cellsInSeries,
      egRefEv: egRef,
    };
    const mpp = moduleMpp(model, 1000, 25);
    const relPmppError = mpp.pMp / pTarget - 1;
    // Low-light criterion: relative efficiency at 200 W/m² ≈ −3%.
    const p200 = moduleMpp(model, 200, 25).pMp;
    const relEffAt200 = mpp.pMp > 0 ? (p200 / 200) / (mpp.pMp / 1000) - 1 : 0;
    return { model, relPmppError, relEffAt200, mpp };
  };

  let best: ReturnType<typeof evalRs> = null;
  if (m.overrideRsOhm !== undefined && m.overrideRsOhm >= 0) {
    best = evalRs(m.overrideRsOhm);
    if (!best) throw new Error('Manual Rs/Rsh values cannot reproduce the datasheet MPP. Adjust Rs or Rsh, or clear the overrides.');
  } else {
    // Search Rs for the low-light criterion: relative efficiency at 200 W/m² of
    // −3%, while keeping the STC Pmpp error small. Score combines both
    // (fractions); coarse scan + pattern refinement.
    const score = (r: NonNullable<ReturnType<typeof evalRs>>) =>
      Math.abs(r.relEffAt200 + 0.03) + 2 * Math.abs(r.relPmppError);
    const rsUpper = Math.max(0.05, 1.5 * ((m.vocV - m.vmpV) / Math.max(m.impA, 1e-9)));
    let bestRs = 0;
    let bestScore = Infinity;
    const scan = (from: number, to: number, steps: number) => {
      for (let i = 0; i <= steps; i++) {
        const rs = from + ((to - from) * i) / steps;
        const r = evalRs(rs);
        if (r && score(r) < bestScore) {
          bestScore = score(r);
          bestRs = rs;
          best = r;
        }
      }
    };
    // Default procedure: adjust Rs at the default Rsh; when the −3%
    // target is out of reach, raise Rsh (up to 4x). The last resort, a
    // slight increase of Voc, is not applied here.
    const rshFactors = m.overrideRshRefOhm ? [1] : [1, 1.5, 2, 3, 4];
    let bestOverall: ReturnType<typeof evalRs> = null;
    let bestOverallScore = Infinity;
    for (const factor of rshFactors) {
      rShRef = factor * (m.overrideRshRefOhm && m.overrideRshRefOhm > 0 ? m.overrideRshRefOhm : rShRefFitted);
      best = null;
      bestScore = Infinity;
      bestRs = 0;
      scan(0, rsUpper, 24);
      if (!best) continue;
      let span = rsUpper / 12;
      for (let round = 0; round < 4; round++) {
        scan(Math.max(0, bestRs - span), bestRs + span, 16);
        span /= 4;
      }
      if (bestScore < bestOverallScore) {
        bestOverallScore = bestScore;
        bestOverall = best;
      }
      if (Math.abs((best as NonNullable<ReturnType<typeof evalRs>>).relEffAt200 + 0.03) < 0.003) break;
    }
    best = bestOverall;
    if (!best) throw new Error('Datasheet cannot be fitted with the single-diode model. Check Isc/Voc/Imp/Vmp, or set manual Rs and Rsh.');
  }
  if (!best) throw new Error('Datasheet cannot be fitted (no feasible gamma/Rs).');
  if (Math.abs(best.relPmppError) > 0.01 && !m.overrideRsOhm)
    throw new Error(
      `Datasheet cannot be fitted: best achievable Pmpp deviates ${((best.relPmppError * 100).toFixed(2))}% from Vmp·Imp. Check the datasheet values, or set manual Rs and Rsh.`,
    );

  const warnings: string[] = [];
  if (Math.abs(best.relPmppError) > 0.001)
    warnings.push(`Fitted Pmpp deviates ${(best.relPmppError * 100).toFixed(2)}% from the datasheet (target 0.1%).`);
  if (Math.abs(best.relEffAt200 + 0.03) > 0.03)
    warnings.push(`Relative efficiency at 200 W/m² is ${(best.relEffAt200 * 100).toFixed(1)}% (low-light design point −3%).`);
  if (m.overrideRshRefOhm) warnings.push('Using manual Rsh override.');
  if (m.overrideRsOhm !== undefined && m.overrideRsOhm >= 0) warnings.push('Using manual Rs override.');

  // muGamma: match the 25-45 °C Pmpp slope to muPmpp.
  const baseModel = best.model;
  const targetSlope = m.muPmppPctPerK / 100; // fraction/K
  const slopeFor = (muGamma: number): number => {
    const model = { ...baseModel, muGamma };
    const p25 = moduleMpp(model, 1000, 25).pMp;
    const p45 = moduleMpp(model, 1000, 45).pMp;
    return (p45 - p25) / (20 * p25);
  };
  let muGamma = 0;
  {
    let lo = -0.01;
    let hi = 0.01;
    // Keep gamma(45°C) positive and sane.
    lo = Math.max(lo, -(baseModel.gammaRef - 0.3) / 20);
    const flo = slopeFor(lo) - targetSlope;
    const fhi = slopeFor(hi) - targetSlope;
    if (Number.isFinite(flo) && Number.isFinite(fhi) && flo * fhi <= 0) {
      for (let i = 0; i < 48; i++) {
        const mid = (lo + hi) / 2;
        const fm = slopeFor(mid) - targetSlope;
        if ((slopeFor(lo) - targetSlope) * fm <= 0) hi = mid;
        else lo = mid;
      }
      muGamma = (lo + hi) / 2;
    } else {
      muGamma = Math.abs(flo) < Math.abs(fhi) ? lo : hi;
      warnings.push(
        `muPmpp=${m.muPmppPctPerK}%/K is outside the range this model can reproduce; fitted slope is ${(slopeFor(muGamma) * 100).toFixed(3)}%/K.`,
      );
    }
  }

  const model: ModuleModel = { ...baseModel, muGamma };
  const stc = moduleMpp(model, 1000, 25);
  const at200 = moduleMpp(model, 200, 25).pMp;
  const relEffAt200 = at200 > 0 && stc.pMp > 0 ? (at200 / 200) / (stc.pMp / 1000) - 1 : 0;
  const pmppTempSlope = slopeFor(muGamma);

  return {
    model,
    stcDeviations: {
      isc: stc.iSc / m.iscA - 1,
      voc: stc.vOc / m.vocV - 1,
      pmpp: stc.pMp / pTarget - 1,
    },
    relEffAt200,
    pmppTempSlope,
    warnings,
  };
}

/** Voc at cell temperature T (at 1000 W/m² for the cold check scaling uses STC), from the fitted model. */
export function modelVocAt(model: ModuleModel, tempCellC: number, irradiance = 1000): number {
  return moduleMpp(model, irradiance, tempCellC).vOc;
}

export function modelVmpAt(model: ModuleModel, tempCellC: number, irradiance = 1000): number {
  return moduleMpp(model, irradiance, tempCellC).vMp;
}
