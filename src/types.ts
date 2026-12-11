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
 *  preceding-hour interval for irradiance (Open-Meteo convention, PLAN §3.2). */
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

export type TranspositionModel = 'perez' | 'hay' | 'isotropic';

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
  iamBeamB0: number;
  iamDiffuse: number;
  iamAlbedo: number;
  horizon: HorizonPoint[];
}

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
  technology: 'crystalline' | 'thinFilm';
  maxSystemVoltageV: number;
  widthM: number;
  lengthM: number;
  /** Optional manual overrides (PVsyst-style). Empty = fitted. */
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
  /** Total strings across all inverters. */
  totalStrings: number;
  inverterCount: number;
}

export interface SiteConfig {
  name: string;
  latDeg: number;
  lonDeg: number;
}

export interface Project {
  version: 1;
  name: string;
  site: SiteConfig;
  array: ArrayConfig;
  module: ModuleDatasheet;
  inverter: InverterDatasheet;
  layout: Layout;
  /** Isc safety factor for sizing checks (1.0 = off, per PLAN §5). */
  iscSafetyFactor: number;
  overloadLossThresholdPct: number;
}

export const moduleAreaM2 = (m: ModuleDatasheet): number => m.widthM * m.lengthM;
export const modulePnomWp = (m: ModuleDatasheet): number => m.vmpV * m.impA;
