/**
 * Grid inverter model ("Inverter model: efficiency" and
 * "Inverter Operating Limits" of the reference documentation).
 *
 * Efficiency curve built from the maximum and Euro efficiencies: output =
 * input − threshold consumption − proportional loss − resistive loss (R·I²):
 *   eta(p) = 1 − c0/p − c1 − c2·p,  p = Pdc / PdcNom
 * with the maximum at p = 0.6 (=> c2 = c0/0.36) and the Euro-weighted
 * average equal to etaEuro. The reference tool fixes the resistive share with
 * its own "normalized resistance factor", in undocumented units; placing the
 * maximum at 60% of Pnom is the published condition used here instead.
 *
 * Limits: the inverter moves the operating point along the array I/V curve
 * to the limit; the power difference from the MPP is the loss of that cause.
 */
import type { InverterDatasheet } from '../types';

export interface InverterResult {
  /** AC power out of the inverter(s), before AC wiring/availability, W. */
  pacW: number;
  /** DC power discarded by each cause, W (DC-equivalent, for energy balance). */
  lossMinPowerW: number;
  lossOverloadW: number;
  lossMinVoltageW: number;
  lossMaxVoltageW: number;
  lossMaxCurrentW: number;
  /** Conversion loss: capped DC - AC, W. */
  lossConversionW: number;
  efficiency: number;
}

/** Euro-efficiency weights: [load fraction, weight]. */
export const EURO_WEIGHTS: [number, number][] = [
  [0.05, 0.03], [0.1, 0.06], [0.2, 0.13], [0.3, 0.1], [0.5, 0.48], [1, 0.2],
];
const P_MAX_EFF = 0.6;
const lossShape = (p: number) => 1 / p + p / (P_MAX_EFF * P_MAX_EFF);
const EURO_SHAPE = EURO_WEIGHTS.reduce((s, [p, w]) => s + w * lossShape(p), 0);

export function inverterEfficiency(pRelative: number, etaMax: number, etaEuro: number): number {
  if (pRelative <= 0) return 0;
  const c0 = Math.max(0, etaMax - etaEuro) / (EURO_SHAPE - lossShape(P_MAX_EFF));
  const eta = etaMax - c0 * (lossShape(pRelative) - lossShape(P_MAX_EFF));
  return Math.min(etaMax, Math.max(0, eta));
}

export interface InverterOperatingPoint {
  /** Array MPP at the inverter input (after DC losses). */
  dcVoltageV: number;
  dcCurrentA: number;
  dcPowerW: number;
  /** Array current at a given inverter input voltage, for clipping along the I/V curve.
   *  Without it, power outside the MPPT window counts as entirely lost. */
  currentAt?: (voltageV: number) => number;
}

/** `count` inverters seen as one, with a single pooled input (all MPPTs alike). */
export function runInverter(inv: InverterDatasheet, count: number, op: InverterOperatingPoint): InverterResult {
  return runInverterInputs(
    {
      ...inv,
      pacNomW: inv.pacNomW * count,
      minPowerW: inv.minPowerW * count,
      maxOperatingCurrentPerMpptA: inv.maxOperatingCurrentPerMpptA * inv.mpptCount * count,
    },
    [op],
  );
}

/** One inverter with independent MPPT inputs. Voltage and current limits apply per
 *  input; threshold, overload and efficiency to the total. */
export function runInverterInputs(inv: InverterDatasheet, ops: InverterOperatingPoint[]): InverterResult {
  const res: InverterResult = {
    pacW: 0, lossMinPowerW: 0, lossOverloadW: 0, lossMinVoltageW: 0,
    lossMaxVoltageW: 0, lossMaxCurrentW: 0, lossConversionW: 0, efficiency: 0,
  };
  const pdcNom = inv.pacNomW / Math.max(inv.etaMax, 1e-9);
  const vMax = Math.min(inv.mpptMaxV, inv.maxDcVoltageV);

  // 1. MPPT voltage window: hold each input at the window edge.
  const inputs: { p: number; v: number; i: number; currentAt: ((v: number) => number) | undefined }[] = [];
  for (const op of ops) {
    let { dcPowerW: p, dcVoltageV: v, dcCurrentA: i } = op;
    if (p <= 0 || v <= 0) continue;
    if (v < inv.mpptMinV || v > vMax) {
      const below = v < inv.mpptMinV;
      v = below ? inv.mpptMinV : vMax;
      i = op.currentAt ? Math.max(0, op.currentAt(v)) : 0;
      const clipped = Math.min(p, v * i);
      if (below) res.lossMinVoltageW += p - clipped;
      else res.lossMaxVoltageW += p - clipped;
      p = clipped;
    }
    if (p > 0) inputs.push({ p, v, i, currentAt: op.currentAt });
  }
  let p = inputs.reduce((s, x) => s + x.p, 0);

  // 2. Threshold.
  if (p < inv.minPowerW || p <= 0) {
    res.lossMinPowerW = p;
    return res;
  }

  // 3. Input current limits: per MPPT, and PnomDC / VminPNom for the whole
  // inverter. Moving up the I/V curve; masked by the overload loss when the
  // limits still allow Pnom.
  const iTotal = inputs.reduce((s, x) => s + x.i, 0);
  const scale = inv.fullPowerVoltageV > 0 ? Math.min(1, pdcNom / inv.fullPowerVoltageV / iTotal) : 1;
  let pCurrentLimited = 0;
  for (const x of inputs) {
    const iLimit = Math.min(inv.maxOperatingCurrentPerMpptA, x.i * scale);
    if (x.i <= iLimit) {
      pCurrentLimited += x.p;
      continue;
    }
    let v = x.v;
    if (x.currentAt) {
      let lo = v;
      let hi = vMax;
      if (x.currentAt(hi) > iLimit) lo = hi;
      for (let k = 0; k < 30; k++) {
        const m = (lo + hi) / 2;
        if (x.currentAt(m) > iLimit) lo = m;
        else hi = m;
      }
      v = hi;
    }
    pCurrentLimited += Math.min(x.p, v * iLimit);
  }

  // 4. Overload: DC power whose conversion gives PacNom.
  const effAt = (q: number) => inverterEfficiency(q / pdcNom, inv.etaMax, inv.etaEuro);
  let pAfterOverload = p;
  if (p * effAt(Math.min(p, pdcNom)) > inv.pacNomW) {
    let pdcAtNom = pdcNom;
    for (let k = 0; k < 6; k++) pdcAtNom = inv.pacNomW / Math.max(effAt(pdcAtNom), 1e-9);
    pAfterOverload = Math.min(p, pdcAtNom);
  }
  res.lossOverloadW = p - pAfterOverload;
  p = pAfterOverload;
  if (pCurrentLimited < p) {
    res.lossMaxCurrentW = p - pCurrentLimited;
    p = pCurrentLimited;
  }

  // 5. Conversion.
  res.pacW = Math.min(inv.pacNomW, p * effAt(p));
  res.lossConversionW = p - res.pacW;
  res.efficiency = p > 0 ? res.pacW / p : 0;
  return res;
}

/** DC nominal power (input) corresponding to the AC nominal rating of one inverter. */
export function inverterDcNominalW(inv: InverterDatasheet): number {
  return inv.pacNomW / Math.max(inv.etaMax, 1e-9);
}
