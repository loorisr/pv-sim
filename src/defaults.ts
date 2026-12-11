import type { InverterDatasheet, ModuleDatasheet, Project } from './types';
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
      iamBeamB0: 0.05,
      iamDiffuse: 0.95,
      iamAlbedo: 0.9,
      horizon: [],
    },
    module: { ...DEFAULT_MODULE },
    inverter: { ...DEFAULT_INVERTER },
    layout: { modulesPerString: 14, totalStrings: 4, inverterCount: 1 },
    iscSafetyFactor: 1,
    overloadLossThresholdPct: 3,
  };
}

export const TEST_SITES = [
  { name: 'Paris, France', latDeg: 48.8566, lonDeg: 2.3522 },
  { name: 'Nairobi, Kenya', latDeg: -1.2921, lonDeg: 36.8219 },
  { name: 'Sydney, Australia', latDeg: -33.8688, lonDeg: 151.2093 },
  { name: 'Tromsø, Norway', latDeg: 69.6492, lonDeg: 18.9553 },
  { name: 'Suva, Fiji', latDeg: -18.1248, lonDeg: 178.4501 },
];
