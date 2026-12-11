/**
 * Profitability (standard "Economic evaluation"): yearly balance = energy
 * sold + self-consumption saving (at the purchase tariff) - running costs -
 * replacements; NPV, IRR, payback (undiscounted), ROI and LCOE.
 * Cash purchase, no loan and no income tax.
 */
import type { BatteryConfig, EconomicsConfig, SelfUseConfig } from '../types';
import { dispatchYear, steadyYear } from './dispatch';
import type { Flows } from './dispatch';
import type { ClockHour } from './load';

/** Purchase price of every TMY hour in year 1. */
export function hourlyPrice(e: EconomicsConfig, clock: ClockHour[]): Float64Array {
  const { offPeakStart: a, offPeakEnd: b } = e;
  const offPeak = (h: number) => (a === b ? false : a < b ? h >= a && h < b : h >= a || h < b);
  return Float64Array.from(clock, (c) => (e.tariff === 'peakOffPeak' && offPeak(c.hour) ? e.offPeakPrice : e.buyPrice));
}

export interface YearBalance {
  year: number;
  productionKwh: number;
  saving: number;
  sales: number;
  runningCosts: number;
  replacements: number;
  net: number;
  cumulative: number;
}

export interface Profitability {
  investment: number;
  /** Year 1. */
  flows: Flows;
  billWithout: number;
  years: YearBalance[];
  npv: number;
  irr: number | null;
  paybackYears: number | null;
  roi: number;
  lcoe: number;
}

export interface SystemSize {
  kwp: number;
  inverterKw: number;
}

export function irrOf(flows: number[]): number | null {
  const npv = (r: number) => flows.reduce((s, f, t) => s + f / (1 + r) ** t, 0);
  let lo = -0.9;
  let hi = 1;
  if (!(npv(lo) > 0 && npv(hi) < 0)) return null;
  for (let k = 0; k < 80; k++) {
    const m = (lo + hi) / 2;
    if (npv(m) > 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Years until the cumulative balance turns positive for good. */
export function paybackOf(cumulative: number[]): number | null {
  if (!(cumulative[cumulative.length - 1]! >= 0)) return null;
  let t = cumulative.length - 1;
  while (t > 0 && cumulative[t - 1]! >= 0) t--;
  if (t === 0) return 0;
  const before = cumulative[t - 1]!;
  return t - 1 + -before / (cumulative[t]! - before);
}

export function profitability(
  cfg: SelfUseConfig,
  size: SystemSize,
  pvKwh: ArrayLike<number>,
  loadKwh: ArrayLike<number>,
  price: ArrayLike<number>,
  battery: BatteryConfig = cfg.battery,
): Profitability {
  const e = cfg.economics;
  const hasBattery = battery.capacityKwh > 0;
  const batteryCost = hasBattery ? battery.capacityKwh * e.batteryCostPerKwh : 0;
  const gross = size.kwp * e.pvCostPerKwp + batteryCost;
  const investment = gross - e.grant;
  const flows = steadyYear(pvKwh, loadKwh, price, battery);
  let billWithout = 0;
  for (let i = 0; i < 8760; i++) billWithout += loadKwh[i]! * price[i]!;

  const n = Math.max(1, Math.min(50, Math.round(e.years)));
  const years: YearBalance[] = [];
  let cumulative = -investment;
  let pvCosts = investment;
  let pvEnergy = 0;
  let npv = -investment;
  let startKwh = flows.endKwh;
  let batteryAge = 0;
  for (let year = 1; year <= n; year++) {
    const k = year - 1;
    // Replacements fall at the end of a life, never in the last year analysed.
    const due = (life: number) => life > 0 && k > 0 && k % Math.round(life) === 0;
    const growth = (1 + e.inflation) ** k;
    let replacements = 0;
    if (due(e.inverterLifeYears)) replacements += size.inverterKw * e.inverterCostPerKw * growth;
    if (hasBattery && due(battery.lifeYears)) {
      replacements += batteryCost;
      batteryAge = 0;
    }
    const f = dispatchYear(pvKwh, loadKwh, price, battery, {
      pvScale: Math.max(0, 1 - e.degradation * k),
      capacityScale: Math.max(0, 1 - battery.fadePerYear * batteryAge),
      startKwh,
    });
    startKwh = f.endKwh;
    batteryAge++;
    const saving = (billWithout - f.importCost) * (1 + e.buyPriceGrowth) ** k;
    const sales = f.exported * e.exportPrice * (1 + e.exportPriceGrowth) ** k;
    const runningCosts = e.runningCostPerKwp * size.kwp * growth;
    const net = saving + sales - runningCosts - replacements;
    cumulative += net;
    const discount = (1 + e.discountRate) ** year;
    npv += net / discount;
    pvCosts += (runningCosts + replacements) / discount;
    pvEnergy += f.pv / discount;
    years.push({ year, productionKwh: f.pv, saving, sales, runningCosts, replacements, net, cumulative });
  }
  return {
    investment, flows, billWithout, years, npv,
    irr: irrOf([-investment, ...years.map((y) => y.net)]),
    paybackYears: paybackOf([-investment, ...years.map((y) => y.cumulative)]),
    roi: investment > 0 ? cumulative / investment : 0,
    lcoe: pvEnergy > 0 ? pvCosts / pvEnergy : 0,
  };
}

/** Year-1 gain on the electricity bill, sales included. */
export const firstYearGain = (p: { flows: Flows; billWithout: number }, e: EconomicsConfig): number =>
  p.billWithout - p.flows.importCost + p.flows.exported * e.exportPrice;

/** The same project with batteries of several sizes, at the configured power-to-capacity ratio (0.5 without battery). */
export function compareBatteries(
  cfg: SelfUseConfig,
  size: SystemSize,
  pvKwh: ArrayLike<number>,
  loadKwh: ArrayLike<number>,
  price: ArrayLike<number>,
  capacities: number[] = [0, 2.5, 5, 7.5, 10, 15, 20],
): { capacityKwh: number; result: Profitability }[] {
  const b = cfg.battery;
  const ratio = b.capacityKwh > 0 ? b.powerKw / b.capacityKwh : 0.5;
  return capacities.map((capacityKwh) => ({
    capacityKwh,
    result: profitability(cfg, size, pvKwh, loadKwh, price, { ...b, capacityKwh, powerKw: capacityKwh * ratio }),
  }));
}
