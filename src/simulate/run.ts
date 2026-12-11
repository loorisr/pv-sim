/**
 * Hourly simulation (PLAN §4): sun -> transposition -> horizon -> IAM/soiling
 * -> cell temperature -> single-diode MPP -> DC losses -> inverter -> AC losses.
 *
 * Energy bookkeeping telescopes by construction:
 *   grid = Pmpp(Geff,25°C) − thermal − moduleQuality − LID − mismatch
 *          − DC wiring − inverter(minP, overload, minV, maxV, maxI, conversion)
 *          − AC wiring − availability        (all kWh; thermal is signed)
 * The loss diagram in the UI reports exactly these terms.
 *
 * Note: hourly averaging underestimates inverter clipping (PLAN §4.2).
 */
import type { ArrayConfig, InverterDatasheet, Layout, ModuleDatasheet, TmyHour } from '../types';
import { moduleAreaM2, modulePnomWp } from '../types';
import { sunPosition, aoiProjection, extraterrestrialIrradiance, relativeAirmass } from '../physics/sun';
import { transpose } from '../physics/transposition';
import { effectiveIrradiance, isSunAboveHorizon } from '../physics/optical';
import { cellTemperature } from '../physics/thermal';
import { moduleMpp } from '../physics/module';
import type { ModuleModel } from '../physics/module';
import { runInverter } from '../physics/inverter';
import { dcWiringResistance, dcWiringLossW } from '../physics/losses';
import { standardOffsetHours, tmySlotMidpointUtcMs, tmyIndexParts } from '../weather/timeconv';

export interface SimulationInput {
  latDeg: number;
  lonDeg: number;
  tmy: TmyHour[];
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
  /** Module Pmpp at effective irradiance and 25 °C cell temperature (chain input). */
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
  const n = layout.modulesPerString;
  const strings = layout.totalStrings;
  const modulesTotal = n * strings;
  const areaM2 = modulesTotal * moduleAreaM2(module);
  const kwp = (modulesTotal * modulePnomWp(module)) / 1000;
  const moduleEffStc = modulePnomWp(module) / (1000 * moduleAreaM2(module));

  const stcMpp = moduleMpp(moduleModel, 1000, 25);
  const arrayVmpStc = n * stcMpp.vMp;
  const arrayImpStc = strings * stcMpp.iMp;
  const wiring = dcWiringResistance(array.dcWiringLossAtStc, arrayVmpStc, arrayImpStc);

  const L: LossSummary = {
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
    const { month } = tmyIndexParts(idx);
    const m = monthly[month - 1]!;
    m.horizontalIrradiationKwhM2 += h.ghi / 1000;

    const isDay = h.ghi + h.dni + h.dhi > 0.5;
    let poa = 0;
    let geff = 0;
    let tcell = h.tempC;
    let pdcInv = 0;
    let pGrid = 0;

    if (isDay) {
      const midUtc = tmySlotMidpointUtcMs(idx, offset);
      const sun = sunPosition(midUtc, latDeg, lonDeg);
      const cosAoi = aoiProjection(array.tiltDeg, array.azimuthDeg, sun.apparentZenithDeg, sun.azimuthDeg);
      const aboveHorizon = sun.elevationDeg > -2 && isSunAboveHorizon(array.horizon, sun.azimuthDeg, sun.apparentElevationDeg);
      const dniBeam = aboveHorizon ? h.dni : 0;
      const t = transpose(
        {
          surfaceTiltDeg: array.tiltDeg,
          surfaceAzimuthDeg: array.azimuthDeg,
          apparentZenithDeg: sun.apparentZenithDeg,
          solarAzimuthDeg: sun.azimuthDeg,
          dni: dniBeam,
          dhi: h.dhi,
          ghi: h.ghi,
          dniExtra: extraterrestrialIrradiance(midUtc),
          airmassRelative: relativeAirmass(sun.apparentZenithDeg),
          albedo: array.albedo,
        },
        cosAoi,
        array.transposition,
      );
      poa = t.total;
      const aoiDeg = cosAoi >= -1 && cosAoi <= 1 ? (Math.acos(Math.min(1, Math.max(-1, cosAoi))) * 180) / Math.PI : 180;
      const eff = effectiveIrradiance(t.beam, t.skyDiffuse, t.groundReflected, aoiDeg, {
        b0: array.iamBeamB0,
        iamDiffuse: array.iamDiffuse,
        iamAlbedo: array.iamAlbedo,
        soilingLoss: array.soilingMonthly[month - 1] ?? 0,
      });
      geff = eff.total;
      tcell = cellTemperature(h.tempC, geff, h.windSpeed, { uc: array.uc, uv: array.uv, moduleEffStc });

      if (geff > 0.5) {
        const p25mod = moduleMpp(moduleModel, geff, 25).pMp;
        const pt = moduleMpp(moduleModel, geff, tcell);
        const p25 = p25mod * modulesTotal;
        let p = pt.pMp * modulesTotal;
        L.at25C += p25 / 1000;
        L.thermal += (p25 - p) / 1000;

        const apply = (loss: number) => {
          const lossW = p * Math.min(0.999999, Math.max(0, loss));
          p -= lossW;
          return lossW / 1000;
        };
        L.moduleQuality += apply(array.moduleQualityLoss);
        L.lid += apply(array.lidLoss);
        L.mismatch += apply(array.mismatchLoss);

        const vArray = n * pt.vMp;
        const iArray = strings * pt.iMp;
        const pBeforeFactors = pt.pMp * modulesTotal;
        const factor = pBeforeFactors > 0 ? p / pBeforeFactors : 0;
        const iAfter = iArray * factor;
        let wLoss = dcWiringLossW(wiring, iAfter);
        if (wLoss > p) wLoss = p;
        p -= wLoss;
        L.dcWiring += wLoss / 1000;
        pdcInv = p;

        const invRes = runInverter(inverter, layout.inverterCount, {
          dcVoltageV: vArray,
          dcCurrentA: iAfter,
          dcPowerW: pdcInv,
        });
        L.invMinPower += invRes.lossMinPowerW / 1000;
        L.invOverload += invRes.lossOverloadW / 1000;
        L.invMinVoltage += invRes.lossMinVoltageW / 1000;
        L.invMaxVoltage += invRes.lossMaxVoltageW / 1000;
        L.invMaxCurrent += invRes.lossMaxCurrentW / 1000;
        L.invConversion += invRes.lossConversionW / 1000;

        let pac = invRes.pacW;
        const acLoss = pac * Math.min(0.999999, Math.max(0, array.acWiringLoss));
        pac -= acLoss;
        L.acWiring += acLoss / 1000;
        const availLoss = pac * (1 - Math.min(1, Math.max(0, array.availability)));
        pac -= availLoss;
        L.availability += availLoss / 1000;
        pGrid = pac;
        L.grid += pac / 1000;
      }
    }

    m.gridKwh += pGrid / 1000;
    m.poaIrradiationKwhM2 += poa / 1000;
    m.effectiveIrradiationKwhM2 += geff / 1000;
    hourly[idx] = {
      index: idx,
      month,
      ghi: h.ghi,
      poaWm2: poa,
      effectiveWm2: geff,
      tempC: h.tempC,
      tcellC: tcell,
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
