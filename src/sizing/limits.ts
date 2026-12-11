/**
 * Sizing checks. Pure functions: the caller supplies per-module
 * voltages at the design temperatures (from the fitted module model).
 *   Voc(T)  uses the datasheet muVoc (%/K) for the cold check, per plan.
 *   Vmp(T)  values come from the fitted model at the relevant cell temp.
 */
import type { ExtraPlane, InverterDatasheet, Layout, ModuleDatasheet } from '../types';
import { moduleAreaM2, modulePnomWp } from '../types';
import { maxStringsPerInput } from '../physics/mppt';
import { cellTemperature } from '../physics/thermal';

export type CheckSeverity = 'blocking' | 'warning';

export interface SizingCheck {
  id: string;
  label: string;
  severity: CheckSeverity;
  pass: boolean;
  detail: string;
  value?: number;
  limit?: number;
}

export interface DesignTemps {
  /** Ambient design minimum for the Voc check (quality.lowestTempWithLightC). */
  tMinVocC: number;
  /** Hot cell temperature for the hot-voltage check (at ~1000 W/m²). */
  tCellHotC: number;
  /** Cold cell temperature for the cold operating-voltage warning. */
  tCellColdC: number;
}

export interface PerModuleAtDesign {
  vocAtTminV: number;
  vmpAtHotV: number;
  vmpAtColdV: number;
}

/** Voc at temperature T from the datasheet muVoc (%/K, negative). */
export function vocAtTemp(module: ModuleDatasheet, tempC: number): number {
  return module.vocV * (1 + (module.muVocPctPerK / 100) * (tempC - 25));
}

export function checkLayout(
  module: ModuleDatasheet,
  inverter: InverterDatasheet,
  layout: Layout,
  perModule: PerModuleAtDesign,
  opts: {
    availableAreaM2: number;
    iscSafetyFactor?: number;
    overloadLossPct?: number | null;
    overloadThresholdPct?: number;
    extraPlanes?: ExtraPlane[];
  },
): SizingCheck[] {
  const checks: SizingCheck[] = [];
  const iscFactor = opts.iscSafetyFactor ?? 1;
  const planes = [
    { modulesPerString: layout.modulesPerString, strings: layout.totalStrings, availableAreaM2: opts.availableAreaM2 },
    ...(opts.extraPlanes ?? []),
  ];
  const totalInputs = layout.inverterCount * inverter.mpptCount;
  const perInput = maxStringsPerInput(planes, totalInputs);
  if (planes.length > 1) {
    checks.push({
      id: 'mpptInputs',
      label: 'MPPT inputs (each orientation needs its own)',
      severity: 'blocking',
      pass: perInput !== null,
      detail: `${planes.filter((p) => p.strings > 0).length} orientations, ${totalInputs} inputs`,
    });
  }
  planes.forEach((plane, k) => {
    if (k > 0 && plane.strings <= 0) return;
    const before = checks.length;
    addPlaneChecks(checks, module, inverter, plane, perInput?.[k] ?? plane.strings, iscFactor, perModule);
    if (planes.length > 1) {
      for (const c of checks.slice(before)) {
        c.label = `Orientation ${k + 1}: ${c.label}`;
        if (k > 0) c.id = `${c.id}-${k + 1}`;
      }
    }
  });

  if (opts.overloadLossPct !== null && opts.overloadLossPct !== undefined) {
    const th = opts.overloadThresholdPct ?? 3;
    checks.push({
      id: 'overloadLoss',
      label: 'Overload (clipping) loss',
      severity: 'warning',
      pass: opts.overloadLossPct <= th,
      detail: `${opts.overloadLossPct.toFixed(2)}% of annual energy (threshold ${th}%) — hourly data underestimates clipping`,
      value: opts.overloadLossPct,
      limit: th,
    });
  }

  return checks;
}

function addPlaneChecks(
  checks: SizingCheck[],
  module: ModuleDatasheet,
  inverter: InverterDatasheet,
  plane: { modulesPerString: number; strings: number; availableAreaM2: number },
  stringsPerMppt: number,
  iscFactor: number,
  perModule: PerModuleAtDesign,
): void {
  const n = plane.modulesPerString;
  const vocCold = n * perModule.vocAtTminV;
  const vocLimit = Math.min(inverter.maxDcVoltageV, module.maxSystemVoltageV);
  checks.push({
    id: 'coldVoc',
    label: 'Cold voltage (Voc at design minimum)',
    severity: 'blocking',
    pass: vocCold <= vocLimit,
    detail: `${n} × ${perModule.vocAtTminV.toFixed(1)} V = ${vocCold.toFixed(1)} V ≤ ${vocLimit.toFixed(1)} V (min of inverter max ${inverter.maxDcVoltageV} V, module max ${module.maxSystemVoltageV} V)`,
    value: vocCold,
    limit: vocLimit,
  });

  const vmpHot = n * perModule.vmpAtHotV;
  checks.push({
    id: 'hotVoltage',
    label: 'Hot voltage (Vmp at hot cell temperature ≥ MPPT minimum)',
    severity: 'blocking',
    pass: vmpHot >= inverter.mpptMinV,
    detail: `${n} × ${perModule.vmpAtHotV.toFixed(1)} V = ${vmpHot.toFixed(1)} V ≥ ${inverter.mpptMinV} V`,
    value: vmpHot,
    limit: inverter.mpptMinV,
  });

  const vmpCold = n * perModule.vmpAtColdV;
  checks.push({
    id: 'coldOperating',
    label: 'Cold operating voltage (Vmp at the coldest hour ≤ MPPT maximum)',
    severity: 'warning',
    pass: vmpCold <= inverter.mpptMaxV,
    detail: `${n} × ${perModule.vmpAtColdV.toFixed(1)} V = ${vmpCold.toFixed(1)} V ≤ ${inverter.mpptMaxV} V`,
    value: vmpCold,
    limit: inverter.mpptMaxV,
  });

  const iscTotal = stringsPerMppt * module.iscA * iscFactor;
  checks.push({
    id: 'shortCircuitCurrent',
    label: 'Short-circuit current per MPPT',
    severity: 'blocking',
    pass: iscTotal <= inverter.maxShortCircuitCurrentPerMpptA,
    detail: `${stringsPerMppt} strings × ${module.iscA.toFixed(2)} A${iscFactor !== 1 ? ` × ${iscFactor}` : ''} = ${iscTotal.toFixed(2)} A ≤ ${inverter.maxShortCircuitCurrentPerMpptA} A`,
    value: iscTotal,
    limit: inverter.maxShortCircuitCurrentPerMpptA,
  });

  const impTotal = stringsPerMppt * module.impA;
  checks.push({
    id: 'operatingCurrent',
    label: 'Operating current per MPPT',
    severity: 'warning',
    pass: impTotal <= inverter.maxOperatingCurrentPerMpptA,
    detail: `${stringsPerMppt} strings × ${module.impA.toFixed(2)} A = ${impTotal.toFixed(2)} A ≤ ${inverter.maxOperatingCurrentPerMpptA} A`,
    value: impTotal,
    limit: inverter.maxOperatingCurrentPerMpptA,
  });

  const areaUsed = n * plane.strings * moduleAreaM2(module);
  checks.push({
    id: 'area',
    label: 'Area',
    severity: 'blocking',
    pass: areaUsed <= plane.availableAreaM2,
    detail: `${areaUsed.toFixed(1)} m² of ${plane.availableAreaM2.toFixed(1)} m² available`,
    value: areaUsed,
    limit: plane.availableAreaM2,
  });
}

export function passesBlocking(checks: SizingCheck[]): boolean {
  return checks.filter((c) => c.severity === 'blocking').every((c) => c.pass);
}

/**
 * Design temperatures from a TMY (for the Vmp-based checks).
 * Hot: hottest ambient hour with GHI > 800 W/m², cell temp at 1000 W/m² and
 * 1 m/s wind. Cold: cell at the coldest ambient with light, i.e. before the
 * sun has warmed it — the highest operating voltage.
 */
export function designTempsFromTmy(
  tmy: { ghi: number; tempC: number; windSpeed: number }[],
  opts: { uc: number; uv: number; moduleEffStc: number; tMinVocC?: number | null },
): DesignTemps {
  let hotAmbient = -Infinity;
  let coldAmbient = Infinity;
  for (const h of tmy) {
    if (h.ghi > 800) hotAmbient = Math.max(hotAmbient, h.tempC);
    if (h.ghi > 10) coldAmbient = Math.min(coldAmbient, h.tempC);
  }
  if (!Number.isFinite(hotAmbient)) hotAmbient = tmy.reduce((m, h) => Math.max(m, h.tempC), -Infinity);
  if (!Number.isFinite(coldAmbient)) coldAmbient = tmy.reduce((m, h) => Math.min(m, h.tempC), Infinity);
  const tMinVocC = opts.tMinVocC ?? coldAmbient;
  return {
    tMinVocC,
    tCellHotC: cellTemperature(hotAmbient, 1000, 1, { ...opts, moduleEff: opts.moduleEffStc }),
    tCellColdC: Math.min(coldAmbient, tMinVocC),
  };
}

function layoutModules(layout: Layout, extraPlanes: ExtraPlane[]): number {
  return layout.modulesPerString * layout.totalStrings + extraPlanes.reduce((t, p) => t + p.modulesPerString * p.strings, 0);
}

export function layoutKwp(module: ModuleDatasheet, layout: Layout, extraPlanes: ExtraPlane[] = []): number {
  return (modulePnomWp(module) * layoutModules(layout, extraPlanes)) / 1000;
}

export function layoutAreaM2(module: ModuleDatasheet, layout: Layout, extraPlanes: ExtraPlane[] = []): number {
  return layoutModules(layout, extraPlanes) * moduleAreaM2(module);
}
