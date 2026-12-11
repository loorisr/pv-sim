/**
 * Equipment catalogue: values from the manufacturers' datasheets (references
 * beside each entry; PDFs saved under datasheets/, see datasheets/README.md).
 * Values no datasheet publishes are marked "estimate".
 */
import { DEFAULT_INVERTER, DEFAULT_MODULE } from '../defaults';
import type { BatteryConfig, ExtraPlane, InverterDatasheet, Layout, ModuleDatasheet } from '../types';

export interface CatalogEntry<T> {
  group: string;
  item: T;
}

type ModuleRow = Pick<ModuleDatasheet, 'name' | 'iscA' | 'vocV' | 'impA' | 'vmpV' | 'muIscPctPerK' | 'muPmppPctPerK' | 'muVocPctPerK' | 'cellsInSeries' | 'lengthM'>;

const mod = (group: string, row: ModuleRow): CatalogEntry<ModuleDatasheet> => ({
  group,
  item: { technology: 'crystalline', maxSystemVoltageV: 1500, widthM: 1.134, ...row },
});

const longi = { muIscPctPerK: 0.05, muPmppPctPerK: -0.26, muVocPctPerK: -0.2, cellsInSeries: 54, lengthM: 1.8 };
const aiko = { muIscPctPerK: 0.05, muPmppPctPerK: -0.26, muVocPctPerK: -0.22, cellsInSeries: 54 };
const ja = { muIscPctPerK: 0.045, muPmppPctPerK: -0.29, muVocPctPerK: -0.25, cellsInSeries: 54, lengthM: 1.762 };
// 144 half-cells: 72 in series.
const trina = { muIscPctPerK: 0.04, muPmppPctPerK: -0.29, muVocPctPerK: -0.24, cellsInSeries: 72, lengthM: 1.762 };
const jinko = { muIscPctPerK: 0.045, muPmppPctPerK: -0.29, muVocPctPerK: -0.25, cellsInSeries: 54, lengthM: 1.961 };

const BC = 'Back contact (2025–2026)';
const TOPCON = 'TOPCon bifacial (2024–2026)';
const FR = 'Marque française (DualSun)';
const FR_VOLTEC = 'Marque française (Voltec)';
const SHINGLE = 'Shingle haut rendement (SunPower)';

export const MODULE_CATALOG: CatalogEntry<ModuleDatasheet>[] = [
  // LR7-54HVH 475-490M; bifacial LR7-54HVD 475-500M
  mod(BC, { name: 'LONGi Hi-MO X10 LR7-54HVH-490M (490 Wp)', iscA: 15.33, vocV: 40.52, impA: 14.63, vmpV: 33.51, ...longi }),
  mod(BC, { name: 'LONGi Hi-MO X10 LR7-54HVD-500M (500 Wp, bifacial)', iscA: 15.38, vocV: 40.97, impA: 14.73, vmpV: 33.95, ...longi }),
  // Neostar 2P V4.1 2025-10; Neostar 3P+54 (A-MCE54Dw)
  mod(BC, { name: 'Aiko Neostar 2P A480-MAH54Mw (480 Wp)', iscA: 14.38, vocV: 41.3, impA: 13.78, vmpV: 34.86, ...aiko, lengthM: 1.757 }),
  mod(BC, { name: 'Aiko Neostar 3P+54 A490-MCE54Dw (490 Wp)', iscA: 14.88, vocV: 41.1, impA: 14.13, vmpV: 34.7, ...aiko, lengthM: 1.762 }),
  // JAM54D40 435-460 LB Global 2024-09
  mod(TOPCON, { name: 'JA Solar JAM54D40-460/LB (460 Wp)', iscA: 14.64, vocV: 39.7, impA: 13.87, vmpV: 33.17, ...ja }),
  // DualSun Flash 500 TOPCon 2.0 DS500-108M10RTB-07 (fiche officielle DualSun V1.1 + myshop-solaire.fr) :
  // Isc 15.78 A, Voc 39.03 V, Imp 14.92 A, Vmp 33.50 V, -0.28 %/°C Pmax, -0.25 %/°C Voc, +0.045 %/°C Isc,
  // 108 demi-cellules TOPCon G12R (54 en série), 1960x1134x30 mm, bi-verre bifacial.
  // Vmp/Voc = 85.8 % : passe tout juste le garde-fou à 86 %.
  mod(TOPCON, { name: 'DualSun Flash 500 TOPCon 2.0 DS500-108M10RTB-07 (500 Wp, bifacial)', iscA: 15.78, vocV: 39.03, impA: 14.92, vmpV: 33.5, muIscPctPerK: 0.045, muPmppPctPerK: -0.28, muVocPctPerK: -0.25, cellsInSeries: 54, lengthM: 1.96 }),
  // AIKO-A545-MCE60Dw (monkitsolaire.fr, 545 Wp Back Contact bifacial biverre) :
  // Isc 14.88 A, Voc 45.70 V, Imp 14.16 A, Vmpp 38.50 V, -0.26 %/°C Pmax, -0.22 %/°C Voc, +0.05 %/°C Isc,
  // 120 demi-cellules (60 en série), 1954x1134x30 mm.
  mod(BC, { name: 'Aiko Neostar A545-MCE60Dw (545 Wp, bifacial biverre Back Contact)', iscA: 14.88, vocV: 45.7, impA: 14.16, vmpV: 38.5, muIscPctPerK: 0.05, muPmppPctPerK: -0.26, muVocPctPerK: -0.22, cellsInSeries: 60, lengthM: 1.954 }),
  // Amerisolar AS-7M120N-HC 500W Full Black (monkitsolaire.fr + civisol.fr) :
  // Isc 14.38 A, Voc 43.4 V, Imp 13.67 A, Vmp 36.6 V, -0.30 %/°C Pmax, -0.25 %/°C Voc, +0.045 %/°C Isc,
  // 120 demi-cellules N-type TOPCon (60 en série), 1908x1134x30 mm.
  mod(TOPCON, { name: 'Amerisolar AS-7M120N-HC 500W Full Black (500 Wp)', iscA: 14.38, vocV: 43.4, impA: 13.67, vmpV: 36.6, muIscPctPerK: 0.045, muPmppPctPerK: -0.3, muVocPctPerK: -0.25, cellsInSeries: 60, lengthM: 1.908 }),
  // Vertex S+ NEG9R.28 2026 A
  mod(TOPCON, { name: 'Trina Vertex S+ TSM-450NEG9R.28 (450 Wp)', iscA: 10.74, vocV: 52.9, impA: 10.09, vmpV: 44.6, ...trina }),
  // DualSun Flash DS415-108M10-02 Half-Cut White (fiche officielle dualsun.com + monkitsolaire.fr) :
  // Isc 14.13 A, Voc 37.45 V, Imp 13.29 A, Vmp 31.27 V, -0.33 %/°C Pmax, -0.246 %/°C Voc, +0.0448 %/°C Isc,
  // 108 demi-cellules PERC (54 en série), 1722x1134x30 mm, marque française.
  mod(FR, { name: 'DualSun Flash DS415-108M10-02 Half-Cut (415 Wp)', iscA: 14.13, vocV: 37.45, impA: 13.29, vmpV: 31.27, muIscPctPerK: 0.0448, muPmppPctPerK: -0.33, muVocPctPerK: -0.246, cellsInSeries: 54, lengthM: 1.722 }),
  // SunPower Performance 6 SPR-P6-410-BLK (fiche officielle Maxeon + monkitsolaire.fr) :
  // Isc 14.63 A, Voc 35.9 V, Imp 13.73 A, Vmp 29.9 V, -0.34 %/°C Pmax, -0.27 %/°C Voc, +0.04 %/°C Isc,
  // cellules shingle G12, 1808x1086 mm, tension système max 1000 V.
  {
    group: SHINGLE,
    item: {
      name: 'SunPower Performance 6 SPR-P6-410-BLK (410 Wp)',
      technology: 'crystalline',
      maxSystemVoltageV: 1000,
      widthM: 1.086,
      iscA: 14.63,
      vocV: 35.9,
      impA: 13.73,
      vmpV: 29.9,
      muIscPctPerK: 0.04,
      muPmppPctPerK: -0.34,
      muVocPctPerK: -0.27,
      cellsInSeries: 54,
      lengthM: 1.808,
    },
  },
  mod(TOPCON, { name: 'Trina Vertex S+ TSM-475NEG9R.28 (475 Wp)', iscA: 10.93, vocV: 55.0, impA: 10.24, vmpV: 46.4, ...trina }),
  // JKM495-525N-54HL4M-BDV-Z1-EU
  mod(TOPCON, { name: 'Jinko Tiger Neo JKM515N-54HL4M-BDV (515 Wp)', iscA: 15.78, vocV: 40.89, impA: 14.88, vmpV: 34.62, ...jinko }),
  // Voltec Tarka 110 VSMP 445W (fiche officielle voltec-solar.com, fabriqué en France) :
  // Isc 13.85 A, Voc 39.95 V, Imp 13.29 A, Vmp 33.50 V, -0.275 %/°C Pmax, -0.228 %/°C Voc, +0.047 %/°C Isc,
  // 110 demi-cellules N-type (55 en série), 1868x1070x35 mm.
  {
    group: FR_VOLTEC,
    item: {
      name: 'Voltec Tarka 110 VSMP 445W (445 Wp)',
      technology: 'crystalline',
      maxSystemVoltageV: 1500,
      widthM: 1.07,
      iscA: 13.85,
      vocV: 39.95,
      impA: 13.29,
      vmpV: 33.5,
      muIscPctPerK: 0.047,
      muPmppPctPerK: -0.275,
      muVocPctPerK: -0.228,
      cellsInSeries: 55,
      lengthM: 1.868,
    },
  },
  { group: 'Generic', item: DEFAULT_MODULE },
];

/** Where the datasheet gives no full-power voltage: the one at which the maximum current carries nominal power. */
const currentLimitedV = (pacNomW: number, etaMax: number, currentA: number): number => Math.ceil(pacNomW / etaMax / currentA);

const hoymiles = (name: string, inputs: number, vaPerInput: number, currentA: number, etaMax: number): InverterDatasheet => ({
  name,
  pacNomW: inputs * vaPerInput,
  maxDcVoltageV: 65,
  mpptMinV: 16,
  mpptMaxV: 60,
  fullPowerVoltageV: currentLimitedV(vaPerInput, etaMax, currentA),
  mpptCount: inputs,
  maxOperatingCurrentPerMpptA: currentA,
  maxShortCircuitCurrentPerMpptA: 25,
  etaMax,
  etaEuro: etaMax - 0.007, // estimate
  minPowerW: 2 * inputs, // estimate
});

/** Tracking goes down to the operating minimum (26 V); full power from the "peak power tracking" range (28-45 V). */
const apsystems = (name: string, inputs: number, pacNomW: number, currentA: number, iscA: number, etaMax: number, etaEuro: number): InverterDatasheet => ({
  name,
  pacNomW,
  maxDcVoltageV: 60,
  mpptMinV: 26,
  mpptMaxV: 60,
  fullPowerVoltageV: 28,
  mpptCount: inputs,
  maxOperatingCurrentPerMpptA: currentA,
  maxShortCircuitCurrentPerMpptA: iscA,
  etaMax,
  etaEuro,
  minPowerW: 2 * inputs, // estimate
});

/** Operating voltage range as MPPT window; the datasheet "MPP voltage" minimum is the full-power voltage.
 *  Isc limit: the highest module Isc Enphase allows. */
const enphase = (name: string, pacNomW: number, v: { max: number; opMin: number; opMax: number; full: number }, currentA: number, moduleIscA: number, etaMax: number, etaEuro: number): InverterDatasheet => ({
  name,
  pacNomW,
  maxDcVoltageV: v.max,
  mpptMinV: v.opMin,
  mpptMaxV: v.opMax,
  fullPowerVoltageV: v.full,
  mpptCount: 1,
  maxOperatingCurrentPerMpptA: currentA,
  maxShortCircuitCurrentPerMpptA: moduleIscA,
  etaMax,
  etaEuro,
  minPowerW: 2, // estimate
});

/** SUN2000-5/6/8/10/12K-MAP0, three-phase. */
const huawei = (kw: number, etaMax: number, etaEuro: number): InverterDatasheet => ({
  name: `Huawei SUN2000-${kw}K-MAP0 (${kw} kW, 3-phase)`,
  pacNomW: kw * 1000,
  maxDcVoltageV: 1100,
  mpptMinV: 160,
  mpptMaxV: 1000,
  fullPowerVoltageV: Math.max(160, currentLimitedV(kw * 1000, etaMax, 32)),
  mpptCount: 2,
  maxOperatingCurrentPerMpptA: 16,
  maxShortCircuitCurrentPerMpptA: 22,
  etaMax,
  etaEuro,
  minPowerW: 20, // estimate
});

/** SH3.0-6.0RS, single-phase hybrid. Full power: minimum of the "rated MPPT voltage range". */
const sungrow = (kw: number, fullPowerVoltageV: number, etaMax: number, etaEuro: number): InverterDatasheet => ({
  name: `Sungrow SH${kw}.0RS (${kw} kW, 1-phase hybrid)`,
  pacNomW: kw * 1000,
  maxDcVoltageV: 600,
  mpptMinV: 40,
  mpptMaxV: 560,
  fullPowerVoltageV,
  mpptCount: 2,
  maxOperatingCurrentPerMpptA: 16,
  maxShortCircuitCurrentPerMpptA: 20,
  etaMax,
  etaEuro,
  minPowerW: 15, // estimate
});

const MICRO1 = 'Microinverters, 1 module';
const MICRO2 = 'Microinverters, 2 modules';
const STRING = 'String inverters';
const IQ8 = { max: 60, opMin: 18, opMax: 49 };

export const INVERTER_CATALOG: CatalogEntry<InverterDatasheet>[] = [
  { group: MICRO1, item: enphase('Enphase IQ8AC (360 W)', 360, { ...IQ8, full: 28 }, 14, 20, 0.973, 0.966) },
  { group: MICRO1, item: enphase('Enphase IQ8HC (380 W)', 380, { ...IQ8, full: 29.5 }, 14, 20, 0.974, 0.968) },
  { group: MICRO1, item: enphase('Enphase IQ8X (380 W, high-voltage modules)', 380, { max: 79.5, opMin: 25, opMax: 79.5, full: 43 }, 10, 13, 0.975, 0.967) },
  // IQ8P-72-M-INT (fiche officielle Enphase) : 475 W / 480 VA, modules haute puissance,
  // MPPT 36-55 V (fonctionnement 16-65 V), 14 A max / 25 A Isc, module Isc 20 A, 97.34 % max / 97.0 % Euro.
  { group: MICRO1, item: enphase('Enphase IQ8P (475 W)', 475, { max: 65, opMin: 16, opMax: 65, full: 36 }, 14, 20, 0.973, 0.97) },
  { group: MICRO1, item: hoymiles('Hoymiles HMS-400-1T (400 W)', 1, 400, 14, 0.967) },
  { group: MICRO1, item: hoymiles('Hoymiles HMS-450-1T (450 W)', 1, 450, 15, 0.965) },
  { group: MICRO1, item: hoymiles('Hoymiles HMS-500-1T (500 W)', 1, 500, 16, 0.965) },
  { group: MICRO1, item: apsystems('APsystems EZ1-SPE (500 W, plug-in)', 1, 500, 18, 22.5, 0.967, 0.96) }, // Euro: estimate
  // TSUN TSOL-MX500 (monkitsolaire.fr + fiche technique TSUN Gen3) : 1 module, 500 VA,
  // MPPT 16-60 V, démarrage 22 V, 14 A max / 20 A Isc, 97 % max / 96.7 % CEC.
  {
    group: MICRO1,
    item: {
      name: 'TSUN TSOL-MX500 (500 W, 1 module)',
      pacNomW: 500,
      maxDcVoltageV: 60,
      mpptMinV: 16,
      mpptMaxV: 60,
      fullPowerVoltageV: 37,
      mpptCount: 1,
      maxOperatingCurrentPerMpptA: 14,
      maxShortCircuitCurrentPerMpptA: 20,
      etaMax: 0.97,
      etaEuro: 0.967,
      minPowerW: 2, // estimate
    },
  },
  { group: MICRO2, item: hoymiles('Hoymiles HMS-800-2T (800 W)', 2, 400, 14, 0.967) },
  { group: MICRO2, item: hoymiles('Hoymiles HMS-900-2T (900 W)', 2, 450, 15, 0.965) },
  { group: MICRO2, item: hoymiles('Hoymiles HMS-1000-2T (1000 W)', 2, 500, 16, 0.965) },
  { group: MICRO2, item: apsystems('APsystems DS3-L (730 W)', 2, 730, 18, 22.5, 0.97, 0.965) }, // Euro: CEC value
  { group: MICRO2, item: apsystems('APsystems DS3 (880 W)', 2, 880, 20, 25, 0.97, 0.965) }, // Euro: CEC value
  // DS3-H 960 VA (monkitsolaire.fr + fiche officielle APsystems) : 2 modules, 2 MPPT,
  // MPPT 28-45 V (fonctionnement 16-60 V), 20 A max / 25 A Isc par entrée, 97.3 % max / 96.5 % CEC.
  { group: MICRO2, item: apsystems('APsystems DS3-H (960 W)', 2, 960, 20, 25, 0.973, 0.965) },
  { group: MICRO2, item: apsystems('APsystems EZ1-M (800 W, plug-in)', 2, 799, 20, 25, 0.967, 0.96) }, // Euro: estimate
  // SOSSEN 1000 (monkitsolaire.fr) : 2 modules, 2 MPPT indépendants, 1000 VA (500 W/panneau),
  // DC 20-60 V, MPPT 20-55 V, démarrage 20 V, 20 A max / 25 A Isc, 97.3 % max. Euro: estimate.
  {
    group: MICRO2,
    item: {
      name: 'SOSSEN 1000 (1000 W, 2 modules)',
      pacNomW: 1000,
      maxDcVoltageV: 60,
      mpptMinV: 20,
      mpptMaxV: 55,
      fullPowerVoltageV: 26,
      mpptCount: 2,
      maxOperatingCurrentPerMpptA: 20,
      maxShortCircuitCurrentPerMpptA: 25,
      etaMax: 0.973,
      etaEuro: 0.966,
      minPowerW: 4, // estimate
    },
  },
  { group: STRING, item: sungrow(5, 235, 0.977, 0.973) },
  { group: STRING, item: sungrow(6, 285, 0.977, 0.973) },
  { group: STRING, item: huawei(5, 0.984, 0.975) },
  { group: STRING, item: huawei(6, 0.986, 0.977) },
  { group: STRING, item: huawei(8, 0.986, 0.98) },
  { group: STRING, item: huawei(10, 0.986, 0.981) },
  // SMA Sunny Boy 5.0 SB5.0-1AV-41 (fiche officielle SMA) : 2 MPPT, 600 V max,
  // MPPT 175-500 V, 15 A max / 20 A Isc par MPPT, 97.0 % max / 96.5 % Euro. Full-power: estimate.
  {
    group: STRING,
    item: {
      name: 'SMA Sunny Boy 5.0 (SB5.0-1AV-41, 5 kW, 1-phase)',
      pacNomW: 5000,
      maxDcVoltageV: 600,
      mpptMinV: 175,
      mpptMaxV: 500,
      fullPowerVoltageV: 344,
      mpptCount: 2,
      maxOperatingCurrentPerMpptA: 15,
      maxShortCircuitCurrentPerMpptA: 20,
      etaMax: 0.97,
      etaEuro: 0.965,
      minPowerW: 15, // estimate
    },
  },
  { group: 'Generic', item: DEFAULT_INVERTER },
];

/** Microinverter: one module per input, which its DC voltage limit imposes. */
export const isMicroinverter = (inv: InverterDatasheet): boolean => inv.maxDcVoltageV <= 100;

/** Battery preset: same fields as the simulation, plus a display name. */
export interface BatteryPreset extends BatteryConfig {
  name: string;
}

/**
 * Battery presets from monkitsolaire.fr (plug & play, AC-coupled).
 * Capacities, powers and warranties come from the product pages; SoC limits,
 * efficiencies, life and fade are marked "estimate" where no datasheet gives them.
 * Power is the maximum AC output: lower it to 0.8 kW if the battery stays on a
 * standard shared socket (Jackery/Marstek limit discharge to 800 W there).
 */
export const BATTERY_CATALOG: CatalogEntry<BatteryPreset>[] = [
  {
    group: 'Plug & play ≤ 3 kWh',
    item: {
      name: 'Jackery SolarVault 3 Pro 2.52 kWh (1.2 kW max)',
      capacityKwh: 2.52,
      powerKw: 1.2,
      minSoc: 0.1,
      maxSoc: 1,
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 6000 cycles at 90% DoD, 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  {
    group: 'Plug & play ≤ 3 kWh',
    item: {
      name: 'Anker SOLIX Solarbank 2 E1600 AC 1.6 kWh (1.0 kW)',
      capacityKwh: 1.6,
      powerKw: 1,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  {
    group: 'Domestique 5–6 kWh',
    item: {
      name: 'Marstek Venus E 3.0 5.12 kWh (2.5 kW max)',
      capacityKwh: 5.12,
      powerKw: 2.5,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 6000 cycles, 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  // Zendure SolarFlow 2400 AC (hub) + AB3000X 2.88 kWh LiFePO4 (monkitsolaire.fr) :
  // 800 W sur prise standard, 2400 W sur circuit dédié + secours 2400 W, IP65, -20 °C, garantie 10 ans.
  // Le hub seul (499 €) ne stocke rien : les presets incluent toujours au moins un module AB3000X.
  {
    group: 'Domestique 2–3 kWh (Zendure)',
    item: {
      name: 'Zendure SolarFlow 2400 AC + 1× AB3000X (2.88 kWh, 2.4 kW max)',
      capacityKwh: 2.88,
      powerKw: 2.4,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  {
    group: 'Domestique 5–6 kWh (Zendure)',
    item: {
      name: 'Zendure SolarFlow 2400 AC + 2× AB3000X (5.76 kWh, 2.4 kW max)',
      capacityKwh: 5.76,
      powerKw: 2.4,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  // Anker SOLIX Solarbank Max AC 7 kWh (monkitsolaire.fr) : LFP, 10 000 cycles, IP66,
  // 800 W sur prise standard, 3500 W sur circuit dédié + secours 3500 W, garantie 10 ans, extensible à 42 kWh.
  {
    group: 'Domestique 7 kWh et + (Anker)',
    item: {
      name: 'Anker SOLIX Solarbank Max AC 7 kWh (3.5 kW max)',
      capacityKwh: 7,
      powerKw: 3.5,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 10 000 cycles, 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  // Hoymiles HiBattery 4020 AC (fiche officielle Hoymiles) : LFP 4.02 kWh, ≥8000 cycles à 70 % SOH,
  // 800 W sur prise standard, 2500 W câblé + secours <20 ms, IP66, <20 dB, extensible à 16.08 kWh, garantie 10 ans.
  {
    group: 'Plug & play ~4 kWh (Hoymiles)',
    item: {
      name: 'Hoymiles HiBattery 4020 AC (4.02 kWh, 2.5 kW max)',
      capacityKwh: 4.02,
      powerKw: 2.5,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: ≥8000 cycles at 70% SOH, 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
  // EcoFlow STREAM AC 5000 (eu.ecoflow.com) : LFP 5.024 kWh, 10 000 cycles à 60 %,
  // 800 W sur prise standard, 2500 W max (3000 W avec batterie d'extension), IP65, extensible à 90 kWh.
  {
    group: 'Domestique 5–6 kWh',
    item: {
      name: 'EcoFlow STREAM AC 5000 (5.02 kWh, 2.5 kW max)',
      capacityKwh: 5.024,
      powerKw: 2.5,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 10 000 cycles at 60%
      fadePerYear: 0.02, // estimate
    },
  },
  // Zendure SolarFlow 4000 Mix Pro (fiche officielle Zendure) : LFP 8.038 kWh en une armoire à roulettes,
  // 800 W sur prise standard, 4000 W premium via installateur (5000 W avec onduleur AC extra), 10 ans de garantie.
  // Comme pour les autres presets, seul le côté stockage est modélisé.
  {
    group: 'Domestique 8 kWh et + (Zendure)',
    item: {
      name: 'Zendure SolarFlow 4000 Mix Pro (8.04 kWh, 4 kW max)',
      capacityKwh: 8.038,
      powerKw: 4,
      minSoc: 0.1, // estimate
      maxSoc: 1, // estimate
      chargeEff: 0.95, // estimate
      dischargeEff: 0.95, // estimate
      lifeYears: 15, // estimate: 10-year warranty
      fadePerYear: 0.02, // estimate
    },
  },
];

/** Name of the catalogue entry identical to `item`, or '' when its values were edited. */
export function catalogName<T extends { name: string }>(catalog: CatalogEntry<T>[], item: T): string {
  const same = (a: T, b: T) => (Object.keys({ ...a, ...b }) as (keyof T)[]).every((k) => a[k] === b[k]);
  return catalog.find((e) => same(e.item, item))?.item.name ?? '';
}

/** Same modules, one per input of as many microinverters as needed. */
export function microinverterLayout(inv: InverterDatasheet, layout: Layout, extraPlanes: ExtraPlane[]): { layout: Layout; extraPlanes: ExtraPlane[] } {
  const totalStrings = layout.modulesPerString * layout.totalStrings;
  const planes = extraPlanes.map((p) => ({ ...p, modulesPerString: 1, strings: p.modulesPerString * p.strings }));
  const modules = planes.reduce((t, p) => t + p.strings, totalStrings);
  return {
    layout: { modulesPerString: 1, totalStrings, inverterCount: Math.max(1, Math.ceil(modules / inv.mpptCount)) },
    extraPlanes: planes,
  };
}
