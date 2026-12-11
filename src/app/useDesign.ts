/** What follows directly from the project and its weather: module fit, design voltages, checks, simulation inputs. */
import { useMemo } from 'react';
import type { ArrayConfig, Layout, Project } from '../types';
import { moduleAreaM2, modulePnomWp } from '../types';
import { fitModule, modelVmpAt } from '../physics/module';
import type { FitResult } from '../physics/module';
import { checkLayout, designTempsFromTmy, vocAtTemp } from '../sizing/limits';
import type { DesignTemps, PerModuleAtDesign } from '../sizing/limits';
import type { SimulationInput } from '../simulate/run';
import { fmt } from '../ui/fields';
import type { WeatherHook } from './useWeather';

export function useDesign(project: Project, { weather, siteMismatch }: WeatherHook) {
  const fit: { fit: FitResult | null; error: string | null } = useMemo(() => {
    try {
      return { fit: fitModule(project.module), error: null };
    } catch (e) {
      return { fit: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [project.module]);

  const design: { perModule: PerModuleAtDesign; info: string } = useMemo(() => {
    const moduleEffStc = modulePnomWp(project.module) / (1000 * moduleAreaM2(project.module));
    let temps: DesignTemps;
    let info: string;
    if (weather) {
      temps = designTempsFromTmy(weather.tmy, {
        uc: project.array.uc,
        uv: project.array.uv,
        moduleEffStc,
        tMinVocC: weather.quality?.lowestTempWithLightC ?? null,
      });
      info = `Design temperatures from TMY: Voc check at ${fmt(temps.tMinVocC, 1)} °C (coldest hour with light), hot cell ${fmt(temps.tCellHotC, 1)} °C (1000 W/m², 1 m/s wind), cold cell ${fmt(temps.tCellColdC, 1)} °C (not yet warmed by the sun).`;
    } else {
      temps = { tMinVocC: -10, tCellHotC: 70, tCellColdC: -10 };
      info = 'No TMY loaded — voltage checks use assumed design temperatures (Voc at −10 °C, hot cell 70 °C, cold cell −10 °C). Build a TMY on the Site screen for site-specific values.';
    }
    const perModule: PerModuleAtDesign = {
      vocAtTminV: vocAtTemp(project.module, temps.tMinVocC),
      vmpAtHotV: fit.fit ? modelVmpAt(fit.fit.model, temps.tCellHotC) : project.module.vmpV * (1 + (project.module.muPmppPctPerK / 100) * (temps.tCellHotC - 25)),
      vmpAtColdV: fit.fit ? modelVmpAt(fit.fit.model, temps.tCellColdC) : project.module.vmpV * (1 + (project.module.muPmppPctPerK / 100) * (temps.tCellColdC - 25)),
    };
    return { perModule, info };
  }, [weather, project.array.uc, project.array.uv, project.module, fit.fit]);

  const manualChecks = useMemo(
    () =>
      checkLayout(project.module, project.inverter, project.layout, design.perModule, {
        availableAreaM2: project.array.availableAreaM2,
        extraPlanes: project.array.extraPlanes ?? [],
        iscSafetyFactor: project.iscSafetyFactor,
        overloadLossPct: null,
      }),
    [project.module, project.inverter, project.layout, project.array.availableAreaM2, project.array.extraPlanes, project.iscSafetyFactor, design.perModule],
  );

  const simKey = JSON.stringify([project.site.latDeg, project.site.lonDeg, project.array, project.module, project.inverter, project.layout, weather?.builtAtIso]);

  const makeInput = (layout: Layout, array: ArrayConfig = project.array): SimulationInput | null => {
    if (!weather || !fit.fit || siteMismatch) return null;
    return {
      latDeg: project.site.latDeg,
      lonDeg: project.site.lonDeg,
      tmy: weather.tmy,
      timeShiftH: weather.timeShiftH,
      array,
      moduleModel: fit.fit.model,
      module: project.module,
      inverter: project.inverter,
      layout,
    };
  };

  const fitSummary = fit.fit
    ? `Fitted: Rs ${fmt(fit.fit.model.rsOhm, 3)} Ω, Rsh(STC) ${fmt(fit.fit.model.rShRefOhm, 0)} Ω, γ ${fmt(fit.fit.model.gammaRef, 3)}, relative efficiency at 200 W/m² ${fmt(fit.fit.relEffAt200 * 100, 2)}%.`
    : null;

  return { fit, design, manualChecks, simKey, makeInput, fitSummary };
}

export type DesignHook = ReturnType<typeof useDesign>;
