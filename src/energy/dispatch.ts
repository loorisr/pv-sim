/**
 * Self-consumption with an optional battery ("self-consumption"
 * storage strategy): AC-coupled; charges only from the solar surplus, discharges
 * only to the load, never to the grid; SOC kept between two thresholds.
 */
import type { BatteryConfig } from '../types';
import { tmyIndexParts } from '../weather/timeconv';

export interface MonthFlows {
  pv: number;
  load: number;
  /** Solar energy used at once. */
  direct: number;
  /** Solar energy sent to the battery (before charging losses). */
  charged: number;
  /** Energy supplied by the battery. */
  discharged: number;
  imported: number;
  exported: number;
}

export interface Flows extends MonthFlows {
  /** Cost of the imported energy at the given prices. */
  importCost: number;
  /** Energy in the battery at the end, kWh. */
  endKwh: number;
  months: MonthFlows[];
}

const zero = (): MonthFlows => ({ pv: 0, load: 0, direct: 0, charged: 0, discharged: 0, imported: 0, exported: 0 });

let monthTable: Uint8Array | null = null;
const months = () => (monthTable ??= Uint8Array.from({ length: 8760 }, (_, i) => tmyIndexParts(i).month - 1));

/** One year. `pvScale` applies module ageing, `capacityScale` battery ageing. */
export function dispatchYear(
  pvKwh: ArrayLike<number>,
  loadKwh: ArrayLike<number>,
  price: ArrayLike<number>,
  battery: BatteryConfig,
  opts: { pvScale?: number; capacityScale?: number; startKwh?: number } = {},
): Flows {
  const monthOf = months();
  const pvScale = opts.pvScale ?? 1;
  const capacity = Math.max(0, battery.capacityKwh) * (opts.capacityScale ?? 1);
  const floor = capacity * battery.minSoc;
  const ceil = Math.max(floor, capacity * battery.maxSoc);
  const power = capacity > 0 ? Math.max(0, battery.powerKw) : 0;
  const etaC = Math.max(battery.chargeEff, 1e-6);
  const etaD = Math.max(battery.dischargeEff, 1e-6);
  let soc = Math.min(ceil, Math.max(floor, opts.startKwh ?? floor));
  const perMonth = Array.from({ length: 12 }, zero);
  let importCost = 0;
  for (let i = 0; i < 8760; i++) {
    const pv = pvKwh[i]! * pvScale;
    const load = loadKwh[i]!;
    const direct = Math.min(pv, load);
    let charged = 0;
    let discharged = 0;
    if (pv > load) {
      charged = Math.min(pv - load, power, (ceil - soc) / etaC);
      soc += charged * etaC;
    } else {
      discharged = Math.min(load - pv, power, (soc - floor) * etaD);
      soc -= discharged / etaD;
    }
    const imported = load - direct - discharged;
    const m = perMonth[monthOf[i]!]!;
    m.pv += pv;
    m.load += load;
    m.direct += direct;
    m.charged += charged;
    m.discharged += discharged;
    m.imported += imported;
    m.exported += pv - direct - charged;
    importCost += imported * price[i]!;
  }
  const total = zero();
  for (const m of perMonth) for (const k of Object.keys(total) as (keyof MonthFlows)[]) total[k] += m[k];
  return { ...total, importCost, endKwh: soc, months: perMonth };
}

/** A year that starts with the battery as it ends, so nothing is gained from the initial charge. */
export function steadyYear(...[pv, load, price, battery]: Parameters<typeof dispatchYear>): Flows {
  if (!(battery.capacityKwh > 0)) return dispatchYear(pv, load, price, battery);
  const warm = dispatchYear(pv, load, price, battery);
  return dispatchYear(pv, load, price, battery, { startKwh: warm.endKwh });
}

/** Share of the production not exported. */
export const selfConsumption = (f: MonthFlows): number => (f.pv > 0 ? 1 - f.exported / f.pv : 0);
/** Share of the consumption not bought. */
export const selfSufficiency = (f: MonthFlows): number => (f.load > 0 ? 1 - f.imported / f.load : 0);
