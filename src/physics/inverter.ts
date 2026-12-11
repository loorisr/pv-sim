/**
 * Inverter model (PLAN §4.2 / §4.3).
 * Efficiency curve: a parabola through (pOpt, etaMax) and (0.2, etaEuro),
 * p = Pdc / PdcNominal with PdcNominal = PacNom / etaMax, pOpt = 0.5.
 *   eta(p) = etaMax - k (p - 0.5)^2,  k = (etaMax - etaEuro) / 0.3^2
 * This is a transparent approximation from the two datasheet efficiencies;
 * the curve is editable only through those two inputs.
 * Limits are applied in PVsyst order and losses are reported by cause:
 * max voltage, min voltage (incl. reduced power below the full-power
 * voltage), max current, overload (AC power), minimum power, conversion.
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

export function inverterEfficiency(pRelative: number, etaMax: number, etaEuro: number): number {
  if (pRelative <= 0) return 0;
  const pOpt = 0.5;
  const k = etaMax > etaEuro ? (etaMax - etaEuro) / 0.09 : 0;
  const eta = etaMax - k * (pRelative - pOpt) ** 2;
  // At very low load efficiency falls to zero at p=0 in this curve only if
  // etaEuro is much lower; clamp to [0, etaMax] regardless.
  return Math.min(etaMax, Math.max(0, eta));
}

export interface InverterOperatingPoint {
  dcVoltageV: number;
  dcCurrentA: number;
  dcPowerW: number;
}

/**
 * @param inv datasheet (per-inverter values)
 * @param count number of inverters in parallel
 * @param op array operating point at inverter input (after DC losses)
 */
export function runInverter(inv: InverterDatasheet, count: number, op: InverterOperatingPoint): InverterResult {
  const zero: InverterResult = {
    pacW: 0,
    lossMinPowerW: 0,
    lossOverloadW: 0,
    lossMinVoltageW: 0,
    lossMaxVoltageW: 0,
    lossMaxCurrentW: 0,
    lossConversionW: 0,
    efficiency: 0,
  };
  const { dcPowerW: pIn, dcVoltageV: v, dcCurrentA: i } = op;
  if (pIn <= 0 || v <= 0) return zero;

  const pacNomTotal = inv.pacNomW * count;
  const pdcNomTotal = pacNomTotal / Math.max(inv.etaMax, 1e-9);
  const minPowerTotal = inv.minPowerW * count;

  // Maximum voltage.
  if (v > inv.maxDcVoltageV || v > inv.mpptMaxV) {
    return { ...zero, lossMaxVoltageW: pIn };
  }
  // Minimum MPPT voltage.
  if (v < inv.mpptMinV) {
    return { ...zero, lossMinVoltageW: pIn };
  }
  if (pIn < minPowerTotal) {
    return { ...zero, lossMinPowerW: pIn };
  }

  let lossMinVoltageW = 0;
  let lossMaxCurrentW = 0;
  let pCapped = pIn;

  // Below the full-power voltage, available DC power scales down with voltage.
  if (v < inv.fullPowerVoltageV && inv.fullPowerVoltageV > 0) {
    const pAllowed = Math.min(pIn, pdcNomTotal * (v / inv.fullPowerVoltageV));
    lossMinVoltageW = pIn - pAllowed;
    pCapped = pAllowed;
  }

  // Current limit.
  const iLimitTotal = inv.maxOperatingCurrentPerMpptA * inv.mpptCount * count;
  if (i > iLimitTotal && v > 0) {
    const pAllowedCurrent = Math.min(pCapped, v * iLimitTotal);
    lossMaxCurrentW = pCapped - pAllowedCurrent;
    pCapped = pAllowedCurrent;
  }

  if (pCapped < minPowerTotal) {
    // Caps pushed us below start-up power: attribute the remainder to min power? Keep
    // the earlier causes and count the rest as conversion-side min-power loss.
    return {
      ...zero,
      lossMinVoltageW,
      lossMaxCurrentW,
      lossMinPowerW: pCapped,
    };
  }

  const eta = inverterEfficiency(pCapped / pdcNomTotal, inv.etaMax, inv.etaEuro);
  let pac = pCapped * eta;
  let lossOverloadW = 0;
  if (pac > pacNomTotal) {
    // Excess DC that cannot be converted at nominal AC power.
    const pdcAtNom = pacNomTotal / Math.max(eta, 1e-9);
    lossOverloadW = Math.max(0, pCapped - pdcAtNom);
    pCapped = pdcAtNom;
    pac = pacNomTotal;
  }
  const lossConversionW = Math.max(0, pCapped - pac);

  return {
    pacW: pac,
    lossMinPowerW: 0,
    lossOverloadW,
    lossMinVoltageW,
    lossMaxVoltageW: 0,
    lossMaxCurrentW,
    lossConversionW,
    efficiency: pCapped > 0 ? pac / pCapped : 0,
  };
}

/** DC nominal power (input) corresponding to the AC nominal rating of one inverter. */
export function inverterDcNominalW(inv: InverterDatasheet): number {
  return inv.pacNomW / Math.max(inv.etaMax, 1e-9);
}
