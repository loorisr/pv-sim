/**
 * Layout search: enumerate every modules-per-string / strings /
 * inverter-count combination passing the blocking checks, filter by target
 * (kWp, kWh/year or area), and rank the best 20 for simulation.
 * kWh/year targets are converted with a caller-supplied specific-yield
 * estimate (kWh/kWp/year from a reference simulation).
 */
import type { ExtraPlane, InverterDatasheet, Layout, ModuleDatasheet } from '../types';
import { isMicroinverter } from '../equipment/catalog';
import { checkLayout, layoutAreaM2, layoutKwp, passesBlocking } from './limits';
import type { PerModuleAtDesign } from './limits';

export type SizingTargetKind = 'kwp' | 'kwhPerYear' | 'areaM2';

export interface SizingTarget {
  kind: SizingTargetKind;
  value: number;
}

export interface CandidateLayout {
  layout: Layout;
  kwp: number;
  areaM2: number;
  /** Pre-simulation distance to target (0 = exact). Units follow the target kind. */
  targetDistance: number;
}

export interface SearchOptions {
  availableAreaM2: number;
  /** Other orientations, kept as they are: the search varies the main one and the inverters. */
  extraPlanes?: ExtraPlane[];
  iscSafetyFactor?: number;
  /** Cap on inverter count considered. */
  maxInverters?: number;
  /** kWh/kWp/year estimate for kWh targets. */
  estimatedSpecificYieldKwhPerKwp?: number;
  /** How many candidates to return for simulation (plan: best 20). */
  limit?: number;
}

export function targetDistance(
  module: ModuleDatasheet,
  layout: Layout,
  target: SizingTarget,
  opts: SearchOptions,
): number {
  if (target.kind === 'kwp') return Math.abs(layoutKwp(module, layout, opts.extraPlanes) - target.value);
  if (target.kind === 'areaM2') return Math.abs(layoutAreaM2(module, layout, opts.extraPlanes) - target.value);
  const sy = opts.estimatedSpecificYieldKwhPerKwp;
  if (!sy || sy <= 0) throw new Error('A specific-yield estimate (kWh/kWp/year) is required to search by annual energy. Run a reference simulation first.');
  return Math.abs(layoutKwp(module, layout, opts.extraPlanes) * sy - target.value);
}

export function searchLayouts(
  module: ModuleDatasheet,
  inverter: InverterDatasheet,
  perModule: PerModuleAtDesign,
  target: SizingTarget,
  opts: SearchOptions,
): CandidateLayout[] {
  const maxModulesByArea = Math.floor(opts.availableAreaM2 / (module.widthM * module.lengthM));
  if (maxModulesByArea < 1) return [];

  // Modules-per-string bounds from the blocking voltage checks.
  const vocLimit = Math.min(inverter.maxDcVoltageV, module.maxSystemVoltageV);
  const nMaxByVoc = Math.floor(vocLimit / perModule.vocAtTminV);
  const nMinByHot = Math.ceil(inverter.mpptMinV / perModule.vmpAtHotV);
  const nMax = Math.min(nMaxByVoc, maxModulesByArea);
  const nMin = Math.max(1, nMinByHot);
  if (nMax < nMin) return [];

  const pdcPerModule = module.vmpV * module.impA;
  const extraModules = (opts.extraPlanes ?? []).reduce((t, p) => t + p.modulesPerString * p.strings, 0);
  const micro = isMicroinverter(inverter);
  const extraStrings = (opts.extraPlanes ?? []).reduce((t, p) => t + p.strings, 0);
  const maxInvertersDefault = Math.max(1, Math.min(micro ? Infinity : 20, Math.ceil(((maxModulesByArea + extraModules) * pdcPerModule) / (0.4 * inverter.pacNomW))));
  const maxInverters = opts.maxInverters ?? maxInvertersDefault;
  const limit = opts.limit ?? 20;

  const candidates: CandidateLayout[] = [];
  for (let n = nMin; n <= nMax; n++) {
    const maxStringsByArea = Math.floor(maxModulesByArea / n);
    for (let strings = 1; strings <= maxStringsByArea; strings++) {
      // Microinverters: as many as the modules need, no more.
      const invMicro = Math.ceil((strings + extraStrings) / inverter.mpptCount);
      for (let inv = micro ? invMicro : 1; inv <= (micro ? Math.min(invMicro, maxInverters) : maxInverters); inv++) {
        // Skip inverter counts that leave an MPPT empty when strings could
        // be served by fewer inverters is *not* assumed: every combination
        // is checked on its merits, but absurd oversizing is pruned:
        const pdcKwp = (pdcPerModule * (n * strings + extraModules)) / 1000;
        const pacKwp = (inverter.pacNomW * inv) / 1000;
        if (pacKwp < 0.25 * pdcKwp) continue; // hopeless clipping; blocking checks below still gate
        if (pacKwp > 4 * pdcKwp && inv > 1) continue;
        const layout: Layout = { modulesPerString: n, totalStrings: strings, inverterCount: inv };
        const checks = checkLayout(module, inverter, layout, perModule, {
          availableAreaM2: opts.availableAreaM2,
          ...(opts.extraPlanes ? { extraPlanes: opts.extraPlanes } : {}),
          ...(opts.iscSafetyFactor !== undefined ? { iscSafetyFactor: opts.iscSafetyFactor } : {}),
        });
        if (!passesBlocking(checks)) continue;
        candidates.push({
          layout,
          kwp: layoutKwp(module, layout, opts.extraPlanes),
          areaM2: layoutAreaM2(module, layout, opts.extraPlanes),
          targetDistance: targetDistance(module, layout, target, opts),
        });
      }
    }
  }
  candidates.sort((a, b) => a.targetDistance - b.targetDistance || Math.abs(a.kwp - b.kwp));
  return candidates.slice(0, limit);
}
