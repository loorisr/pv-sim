/** Shared types. Weather values per hour; irradiance in W/m², temperatures in °C, wind in m/s. */

export interface HourlyWeather {
  ghi: number;
  dni: number;
  dhi: number;
  tempC: number;
  dewPointC: number;
  windSpeed: number;
}

/** One hour of source data. `endUtcMs` is the end instant (UTC) of the
 *  preceding-hour interval for irradiance (Open-Meteo convention). */
export interface SourceHour extends HourlyWeather {
  endUtcMs: number;
}

/** One hour of a TMY, in local standard time order (Jan 1 00:00 local = index 0). */
export type TmyHour = HourlyWeather;

export interface HorizonPoint {
  /** Azimuth degrees, East of North (0=N, 90=E, 180=S). */
  azimuthDeg: number;
  /** Horizon elevation degrees above horizontal. */
  elevationDeg: number;
}

export type MountingType = 'freestanding' | 'partlyVentilated' | 'insulatedBack';

export const MOUNTING_UC: Record<MountingType, number> = {
  freestanding: 29,
  partlyVentilated: 20,
  insulatedBack: 15,
};

export type IamModel = import('./physics/iam').IamModel;

export type TranspositionModel = 'perez' | 'hay' | 'isotropic';

/** An additional orientation, with its own strings (same module type). */
export interface ExtraPlane {
  tiltDeg: number;
  azimuthDeg: number;
  availableAreaM2: number;
  modulesPerString: number;
  strings: number;
}

export interface ArrayConfig {
  tiltDeg: number;
  /** Surface azimuth, degrees East of North (180 = south-facing in the northern hemisphere). */
  azimuthDeg: number;
  availableAreaM2: number;
  mounting: MountingType;
  albedo: number;
  transposition: TranspositionModel;
  uc: number;
  uv: number;
  /** Monthly soiling loss fraction, index 0 = January. Default 3% flat. */
  soilingMonthly: number[];
  lidLoss: number;
  mismatchLoss: number;
  moduleQualityLoss: number;
  /** DC wiring loss fraction at STC operating point. */
  dcWiringLossAtStc: number;
  acWiringLoss: number;
  /** Fixed availability factor (0..1), e.g. 0.99. */
  availability: number;
  /** Fresnel incidence model (normal or anti-reflective glass). */
  iamModel: IamModel;
  horizon: HorizonPoint[];
  /** Orientations besides the main one (tiltDeg/azimuthDeg, whose strings are in Layout). */
  extraPlanes?: ExtraPlane[];
}

/** 'thinFilm' is the generic value stored by older projects (treated as CdTe). */
export type ModuleTechnology = 'crystalline' | 'cdte' | 'cis' | 'aSi' | 'thinFilm';

export interface ModuleDatasheet {
  name: string;
  iscA: number;
  vocV: number;
  impA: number;
  vmpV: number;
  /** dIsc/dT as %/K (positive, e.g. 0.05). Converted internally to A/K. */
  muIscPctPerK: number;
  /** dPmpp/dT as %/K (negative, e.g. -0.34). */
  muPmppPctPerK: number;
  /** dVoc/dT as %/K (negative, e.g. -0.25). Used directly for the cold-Voc check. */
  muVocPctPerK: number;
  cellsInSeries: number;
  technology: ModuleTechnology;
  maxSystemVoltageV: number;
  widthM: number;
  lengthM: number;
  /** Optional manual overrides (classic style). Empty = fitted. */
  overrideRsOhm?: number;
  overrideRshRefOhm?: number;
}

export interface InverterDatasheet {
  name: string;
  /** Nominal AC output power per inverter, W. */
  pacNomW: number;
  maxDcVoltageV: number;
  mpptMinV: number;
  mpptMaxV: number;
  /** Minimum voltage at which full nominal power is available. */
  fullPowerVoltageV: number;
  mpptCount: number;
  /** Maximum operating current per MPPT, A. */
  maxOperatingCurrentPerMpptA: number;
  /** Maximum short-circuit current per MPPT, A. */
  maxShortCircuitCurrentPerMpptA: number;
  etaMax: number;
  etaEuro: number;
  /** DC power below which the inverter does not start, W per inverter. */
  minPowerW: number;
}

export interface Layout {
  modulesPerString: number;
  /** Strings of the main orientation, across all inverters. */
  totalStrings: number;
  inverterCount: number;
}

export interface SiteConfig {
  name: string;
  latDeg: number;
  lonDeg: number;
}

export interface BatteryConfig {
  /** Nominal capacity, kWh; 0 = no battery. */
  capacityKwh: number;
  /** Maximum charge and discharge power, kW. */
  powerKw: number;
  minSoc: number;
  maxSoc: number;
  chargeEff: number;
  dischargeEff: number;
  lifeYears: number;
  /** Capacity lost per year, fraction of nominal. */
  fadePerYear: number;
}

/** Prices include taxes; rates are fractions per year. */
export interface EconomicsConfig {
  currency: string;
  pvCostPerKwp: number;
  batteryCostPerKwh: number;
  grant: number;
  runningCostPerKwp: number;
  inverterCostPerKw: number;
  inverterLifeYears: number;
  tariff: 'flat' | 'peakOffPeak';
  /** Purchase price per kWh (peak price with 'peakOffPeak'). */
  buyPrice: number;
  offPeakPrice: number;
  /** Clock hours; the window may cross midnight. */
  offPeakStart: number;
  offPeakEnd: number;
  buyPriceGrowth: number;
  exportPrice: number;
  exportPriceGrowth: number;
  years: number;
  discountRate: number;
  inflation: number;
  degradation: number;
}

/** Consumption, battery and costs. */
export interface SelfUseConfig {
  /** IANA time zone of the consumption, e.g. Europe/Paris. */
  timeZone: string;
  profile: 'household' | 'daytime' | 'flat' | 'file';
  annualKwh: number;
  /** Electric heating, spread over the cold hours. */
  heatingKwh: number;
  /** Measured load: mean power of each UTC hour of a non-leap year, W. */
  loadUtcW?: number[];
  loadFileName?: string;
  battery: BatteryConfig;
  economics: EconomicsConfig;
}

export interface Project {
  version: 1;
  name: string;
  site: SiteConfig;
  array: ArrayConfig;
  module: ModuleDatasheet;
  inverter: InverterDatasheet;
  layout: Layout;
  /** Isc safety factor for sizing checks (1.0 = off). */
  iscSafetyFactor: number;
  overloadLossThresholdPct: number;
  tmyMethod?: import('./weather/tmy').TmyMethod;
  /** User weights for the 'custom' TMY method. */
  tmyWeights?: import('./weather/tmy').IndexWeights;
  selfUse: SelfUseConfig;
}

export const moduleAreaM2 = (m: ModuleDatasheet): number => m.widthM * m.lengthM;
export const modulePnomWp = (m: ModuleDatasheet): number => m.vmpV * m.impA;
