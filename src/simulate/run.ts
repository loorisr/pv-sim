/**
 * Hourly simulation (physical chain): sun -> transposition -> horizon -> IAM -> soiling
 * -> cell temperature -> single-diode MPP -> DC losses -> inverter -> AC losses.
 *
 * Energy bookkeeping telescopes by construction:
 *   grid = Geff·Pnom − irradiance − thermal − LID − moduleQuality − mismatch
 *          − DC wiring − inverter(minP, overload, minV, maxV, maxI, conversion)
 *          − AC wiring − availability        (all kWh; thermal is signed)
 * The loss diagram in the UI reports exactly these terms.
 *
 * Note: hourly averaging underestimates inverter clipping.
 */
import type { ArrayConfig, InverterDatasheet, Layout, ModuleDatasheet, TmyHour } from '../types';
import { moduleAreaM2, modulePnomWp } from '../types';
import { sunForInterval, sunPosition, aoiProjection, extraterrestrialIrradiance, relativeAirmass } from '../physics/sun';
import { transpose } from '../physics/transposition';
import { isSunAboveHorizon } from '../physics/optical';
import { iamAt, integratedIam } from '../physics/iam';
import { cellTemperature } from '../physics/thermal';
import { calcparamsSingleDiode, diodeCurrentAtVoltage, moduleMpp, singleDiodeMpp } from '../physics/module';
import type { ModuleModel } from '../physics/module';
import { runInverterInputs } from '../physics/inverter';
import { dcWiringResistance, dcWiringLossW } from '../physics/losses';
import { allocateMppt } from '../physics/mppt';
import type { MpptInput } from '../physics/mppt';
import type { InverterOperatingPoint } from '../physics/inverter';
import { HOUR_MS, standardOffsetHours, tmySlotMidpointUtcMs, tmyIndexParts } from '../weather/timeconv';

export interface SimulationInput {
  latDeg: number;
  lonDeg: number;
  tmy: TmyHour[];
  /** Time shift: irradiance instant minus the middle of the slot, hours (0 = hourly mean). */
  timeShiftH?: number;
  array: ArrayConfig;
  moduleModel: ModuleModel;
  module: ModuleDatasheet;
  inverter: InverterDatasheet;
  layout: Layout;
}

export interface MonthlyResult {
  month: number;
  gridKwh: number;
  horizontalIrradiationKwhM2: number;
  poaIrradiationKwhM2: number;
  effectiveIrradiationKwhM2: number;
}

export interface HourlyResult {
  index: number;
  month: number;
  ghi: number;
  poaWm2: number;
  effectiveWm2: number;
  tempC: number;
  tcellC: number;
  /** DC power at inverter input, W. */
  pdcW: number;
  /** Grid-injected power after all losses, W. */
  pacGridW: number;
}

export interface LossSummary {
  /** Irradiation cascade, kWh/m²: horizontal -> plane -> horizon -> IAM -> soiling -> effective. */
  globHor: number;
  globInc: number;
  horizonLoss: number;
  iamLoss: number;
  soilingLoss: number;
  globEff: number;
  /** Array energy at STC efficiency for the effective irradiation, kWh. */
  nominal: number;
  /** Loss due to irradiance level (one-diode model), kWh. */
  irradianceLevel: number;
  /** Module Pmpp at effective irradiance and 25 °C cell temperature. */
  at25C: number;
  thermal: number;
  moduleQuality: number;
  lid: number;
  mismatch: number;
  dcWiring: number;
  invMinPower: number;
  invOverload: number;
  invMinVoltage: number;
  invMaxVoltage: number;
  invMaxCurrent: number;
  invConversion: number;
  acWiring: number;
  availability: number;
  grid: number;
}

export interface SimulationResult {
  summary: LossSummary;
  monthly: MonthlyResult[];
  hourly: HourlyResult[];
  kwp: number;
  annualGridKwh: number;
  specificYieldKwhPerKwp: number;
  performanceRatio: number;
  poaAnnualKwhM2: number;
  horizontalAnnualKwhM2: number;
  /** Inverter overload (AC saturation) loss as % of grid energy. */
  overloadPctOfGrid: number;
  options: {
    modulesTotal: number;
    areaM2: number;
  };
}

export function runSimulation(input: SimulationInput): SimulationResult {
  const { latDeg, lonDeg, tmy, array, moduleModel, module, inverter, layout } = input;
  const offset = standardOffsetHours(lonDeg);
  const moduleArea = moduleAreaM2(module);
  const moduleEffStc = modulePnomWp(module) / (1000 * moduleArea);
  const stcMpp = moduleMpp(moduleModel, 1000, 25);

  const planes = [
    { tiltDeg: array.tiltDeg, azimuthDeg: array.azimuthDeg, modulesPerString: layout.modulesPerString, strings: layout.totalStrings },
    ...(array.extraPlanes ?? []),
  ]
    .filter((p) => p.strings > 0 && p.modulesPerString > 0)
    .map((p) => {
      const integrated = integratedIam(p.tiltDeg, array.iamModel, p.azimuthDeg, array.horizon);
      return {
        ...p,
        modules: p.modulesPerString * p.strings,
        iamDiffuse: integrated.diffuse,
        iamGround: integrated.ground,
        skyVisible: integrated.skyVisible,
        /** Wiring resistance seen by one string. */
        wiring: dcWiringResistance(array.dcWiringLossAtStc, p.modulesPerString * stcMpp.vMp, stcMpp.iMp),
      };
    });
  const modulesTotal = planes.reduce((t, p) => t + p.modules, 0);
  const areaM2 = modulesTotal * moduleArea;
  const kwp = (modulesTotal * modulePnomWp(module)) / 1000;

  const allocation = allocateMppt(planes, layout.inverterCount, inverter.mpptCount);
  if (!allocation) throw new Error(`${planes.length} orientations need at least ${planes.length} MPPT inputs; the inverters have ${layout.inverterCount * inverter.mpptCount}.`);
  // Identical inverters are simulated once.
  const inverterGroups = new Map<string, { inputs: MpptInput[]; count: number }>();
  for (const inputs of allocation) {
    if (inputs.length === 0) continue;
    const sig = JSON.stringify(inputs);
    const g = inverterGroups.get(sig);
    if (g) g.count++;
    else inverterGroups.set(sig, { inputs, count: 1 });
  }
  const groups = [...inverterGroups.values()];
  const shiftMs = (input.timeShiftH ?? 0) * HOUR_MS;

  const L: LossSummary = {
    globHor: 0, globInc: 0, horizonLoss: 0, iamLoss: 0, soilingLoss: 0, globEff: 0, nominal: 0, irradianceLevel: 0,
    at25C: 0, thermal: 0, moduleQuality: 0, lid: 0, mismatch: 0, dcWiring: 0,
    invMinPower: 0, invOverload: 0, invMinVoltage: 0, invMaxVoltage: 0, invMaxCurrent: 0,
    invConversion: 0, acWiring: 0, availability: 0, grid: 0,
  };
  const monthly: MonthlyResult[] = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, gridKwh: 0, horizontalIrradiationKwhM2: 0, poaIrradiationKwhM2: 0, effectiveIrradiationKwhM2: 0,
  }));
  const hourly: HourlyResult[] = new Array(tmy.length);

  for (let idx = 0; idx < tmy.length; idx++) {
    const h = tmy[idx]!;
    L.globHor += h.ghi / 1000;
    const { month } = tmyIndexParts(idx);
    const m = monthly[month - 1]!;
    m.horizontalIrradiationKwhM2 += h.ghi / 1000;

    const isDay = h.ghi + h.dni + h.dhi > 0.5;
    let poa = 0;
    let geffMean = 0;
    let tcellMean = isDay ? 0 : h.tempC;
    let pdcInv = 0;
    let pGrid = 0;

    if (isDay) {
      const midUtc = tmySlotMidpointUtcMs(idx, offset);
      const sun = shiftMs !== 0
        ? sunPosition(midUtc + shiftMs, latDeg, lonDeg)
        : sunForInterval(midUtc - HOUR_MS / 2, midUtc + HOUR_MS / 2, latDeg, lonDeg);
      const eni = extraterrestrialIrradiance(midUtc);
      const airmass = relativeAirmass(sun.apparentZenithDeg);
      const sunVisible = array.horizon.length === 0 || isSunAboveHorizon(array.horizon, sun.azimuthDeg, sun.apparentElevationDeg);
      const soiling = array.soilingMonthly[month - 1] ?? 0;

      /** Operating point of one string of each plane, after the DC losses. */
      const strings = planes.map((plane): { v: number; i: number; p: number; currentAt: (v: number) => number } | null => {
        const share = plane.modules / modulesTotal;
        const planeKwp = kwp * share;
        const cosAoi = aoiProjection(plane.tiltDeg, plane.azimuthDeg, sun.apparentZenithDeg, sun.azimuthDeg);
        const t = transpose(
          {
            surfaceTiltDeg: plane.tiltDeg,
            surfaceAzimuthDeg: plane.azimuthDeg,
            apparentZenithDeg: sun.apparentZenithDeg,
            solarAzimuthDeg: sun.azimuthDeg,
            // Beam is cut below 2° sun height (standard cutoff); never above extraterrestrial.
            dni: sun.elevationDeg < 2 ? 0 : Math.min(h.dni, eni),
            dhi: h.dhi,
            ghi: h.ghi,
            dniExtra: eni,
            airmassRelative: airmass,
            albedo: array.albedo,
          },
          cosAoi,
          array.transposition,
        );
        // Circumsolar follows the beam for shading and IAM (default since v7).
        const circ = sun.elevationDeg < 2 ? 0 : t.skyCircumsolar;
        const isoSky = Math.max(0, t.skyDiffuse - t.skyCircumsolar);
        const direct = t.beam + circ;
        const globInc = direct + isoSky + t.groundReflected;
        const directLit = sunVisible ? direct : 0;
        const skyLit = isoSky * plane.skyVisible;
        const lit = directLit + skyLit + t.groundReflected;
        const afterIam =
          directLit * iamAt(cosAoi, array.iamModel) + skyLit * plane.iamDiffuse + t.groundReflected * plane.iamGround;
        const geff = afterIam * (1 - soiling);
        // Irradiations are averages weighted by the plane areas.
        poa += share * globInc;
        geffMean += share * geff;
        L.globInc += (share * globInc) / 1000;
        L.horizonLoss += (share * (globInc - lit)) / 1000;
        L.iamLoss += (share * (lit - afterIam)) / 1000;
        L.soilingLoss += (share * afterIam * soiling) / 1000;
        L.globEff += (share * geff) / 1000;

        // Steady-state temperature with the one-diode efficiency (2-3 iterations).
        const tcellFor = (e: number) => cellTemperature(h.tempC, geff, h.windSpeed, { uc: array.uc, uv: array.uv, moduleEff: e });
        let tcell = tcellFor(moduleEffStc);
        if (geff > 0.5) {
          for (let k = 0; k < 2; k++) tcell = tcellFor(moduleMpp(moduleModel, geff, tcell).pMp / (geff * moduleArea));
        }
        tcellMean += share * tcell;
        L.nominal += (geff / 1000) * planeKwp;
        if (geff <= 0.5) return null;

        const p25 = moduleMpp(moduleModel, geff, 25).pMp * plane.modules;
        const diode = calcparamsSingleDiode(moduleModel, geff, tcell);
        const pt = singleDiodeMpp(diode);
        let p = pt.pMp * plane.modules;
        L.at25C += p25 / 1000;
        L.irradianceLevel += (geff * planeKwp - p25) / 1000;
        L.thermal += (p25 - p) / 1000;

        const apply = (loss: number) => {
          const lossW = p * Math.min(0.999999, loss); // negative = gain (module quality)
          p -= lossW;
          return lossW / 1000;
        };
        L.lid += apply(array.lidLoss);
        L.moduleQuality += apply(array.moduleQualityLoss);
        L.mismatch += apply(array.mismatchLoss);

        const factor = pt.pMp > 0 ? p / (pt.pMp * plane.modules) : 0;
        const iString = pt.iMp * factor;
        let pString = p / plane.strings;
        const wLoss = Math.min(pString, dcWiringLossW(plane.wiring, iString));
        pString -= wLoss;
        L.dcWiring += (wLoss * plane.strings) / 1000;
        pdcInv += pString * plane.strings;
        const r = plane.wiring.resistanceOhm;
        return {
          v: Math.max(0, plane.modulesPerString * pt.vMp - r * iString),
          i: iString,
          p: pString,
          currentAt: (v) => {
            let i = iString;
            for (let k = 0; k < 4; k++) {
              const vMod = (v + r * i) / plane.modulesPerString;
              i = vMod >= pt.vOc ? 0 : Math.max(0, diodeCurrentAtVoltage(diode, vMod, pt.vOc)) * factor;
            }
            return i;
          },
        };
      });

      for (const g of groups) {
        const ops: InverterOperatingPoint[] = [];
        for (const x of g.inputs) {
          const st = strings[x.plane];
          if (st) ops.push({ dcVoltageV: st.v, dcCurrentA: st.i * x.strings, dcPowerW: st.p * x.strings, currentAt: (v) => st.currentAt(v) * x.strings });
        }
        if (ops.length === 0) continue;
        const inv = runInverterInputs(inverter, ops);
        const k = g.count / 1000;
        L.invMinPower += inv.lossMinPowerW * k;
        L.invOverload += inv.lossOverloadW * k;
        L.invMinVoltage += inv.lossMinVoltageW * k;
        L.invMaxVoltage += inv.lossMaxVoltageW * k;
        L.invMaxCurrent += inv.lossMaxCurrentW * k;
        L.invConversion += inv.lossConversionW * k;
        pGrid += inv.pacW * g.count;
      }
      const acLoss = pGrid * Math.min(0.999999, Math.max(0, array.acWiringLoss));
      pGrid -= acLoss;
      L.acWiring += acLoss / 1000;
      const availLoss = pGrid * (1 - Math.min(1, Math.max(0, array.availability)));
      pGrid -= availLoss;
      L.availability += availLoss / 1000;
      L.grid += pGrid / 1000;
    }

    m.gridKwh += pGrid / 1000;
    m.poaIrradiationKwhM2 += poa / 1000;
    m.effectiveIrradiationKwhM2 += geffMean / 1000;
    hourly[idx] = {
      index: idx,
      month,
      ghi: h.ghi,
      poaWm2: poa,
      effectiveWm2: geffMean,
      tempC: h.tempC,
      tcellC: tcellMean,
      pdcW: pdcInv,
      pacGridW: pGrid,
    };
  }

  const poaAnnual = monthly.reduce((s, x) => s + x.poaIrradiationKwhM2, 0);
  const horizontalAnnual = monthly.reduce((s, x) => s + x.horizontalIrradiationKwhM2, 0);
  const annualGrid = L.grid;
  // Reference yield Yr = POA annual irradiation / (1 kW/m²) in hours;
  // PR = specific yield / Yr. poaAnnual is in kWh/m² so Yr [h] = poaAnnual.
  const performanceRatio = poaAnnual > 0 && kwp > 0 ? annualGrid / kwp / poaAnnual : 0;

  return {
    summary: L,
    monthly,
    hourly,
    kwp,
    annualGridKwh: annualGrid,
    specificYieldKwhPerKwp: kwp > 0 ? annualGrid / kwp : 0,
    performanceRatio,
    poaAnnualKwhM2: poaAnnual,
    horizontalAnnualKwhM2: horizontalAnnual,
    overloadPctOfGrid: annualGrid > 0 ? (L.invOverload / annualGrid) * 100 : 0,
    options: { modulesTotal, areaM2 },
  };
}
