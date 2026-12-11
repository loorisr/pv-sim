import type { InverterDatasheet, ModuleDatasheet, Project, SelfUseConfig } from './types';
import { MOUNTING_UC } from './types';

export const DEFAULT_MODULE: ModuleDatasheet = {
  name: 'Example 550 Wp mono (72 cells in series)',
  iscA: 13.8,
  vocV: 50.0,
  impA: 13.25,
  vmpV: 41.5,
  muIscPctPerK: 0.05,
  muPmppPctPerK: -0.34,
  muVocPctPerK: -0.25,
  cellsInSeries: 72,
  technology: 'crystalline',
  maxSystemVoltageV: 1500,
  widthM: 1.134,
  lengthM: 2.278,
};

export const DEFAULT_INVERTER: InverterDatasheet = {
  name: 'Example 10 kW string inverter',
  pacNomW: 10000,
  maxDcVoltageV: 1100,
  mpptMinV: 200,
  mpptMaxV: 1000,
  fullPowerVoltageV: 400,
  mpptCount: 2,
  maxOperatingCurrentPerMpptA: 26,
  maxShortCircuitCurrentPerMpptA: 40,
  etaMax: 0.982,
  etaEuro: 0.975,
  minPowerW: 15,
};

/** Prices: France, residential, late 2026 (sources in docs/MODEL_REFERENCE.md). All editable. */
export function defaultSelfUse(): SelfUseConfig {
  return {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    profile: 'household',
    annualKwh: 4000,
    heatingKwh: 0,
    // SOC thresholds: industry defaults. Efficiencies, life and fade: assumptions.
    battery: { capacityKwh: 0, powerKw: 2.5, minSoc: 0.2, maxSoc: 0.95, chargeEff: 0.95, dischargeEff: 0.95, lifeYears: 15, fadePerYear: 0.02 },
    economics: {
      currency: '€',
      pvCostPerKwp: 2000,
      batteryCostPerKwh: 800,
      grant: 0,
      runningCostPerKwp: 15,
      inverterCostPerKw: 200,
      inverterLifeYears: 12,
      tariff: 'flat',
      buyPrice: 0.2,
      offPeakPrice: 0.159,
      offPeakStart: 22,
      offPeakEnd: 6,
      buyPriceGrowth: 0.02,
      exportPrice: 0.011,
      exportPriceGrowth: 0.02,
      years: 20,
      discountRate: 0.03,
      inflation: 0.02,
      degradation: 0.005,
    },
  };
}

export function defaultProject(): Project {
  return {
    version: 1,
    name: 'Untitled project',
    site: { name: 'Paris', latDeg: 48.8566, lonDeg: 2.3522 },
    array: {
      tiltDeg: 30,
      azimuthDeg: 180,
      availableAreaM2: 80,
      mounting: 'freestanding',
      albedo: 0.2,
      transposition: 'perez',
      uc: MOUNTING_UC.freestanding,
      uv: 0,
      soilingMonthly: Array(12).fill(0.03),
      lidLoss: 0.02,
      mismatchLoss: 0.02,
      moduleQualityLoss: 0,
      dcWiringLossAtStc: 0.015,
      acWiringLoss: 0.01,
      availability: 0.99,
      iamModel: 'fresnelGlass',
      horizon: [],
      extraPlanes: [],
    },
    module: { ...DEFAULT_MODULE },
    inverter: { ...DEFAULT_INVERTER },
    layout: { modulesPerString: 14, totalStrings: 2, inverterCount: 1 },
    iscSafetyFactor: 1,
    overloadLossThresholdPct: 3,
    selfUse: defaultSelfUse(),
  };
}
