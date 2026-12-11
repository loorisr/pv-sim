import type { Project } from '../../types';
import type { SimulationResult } from '../../simulate/run';
import type { Layout } from '../../types';
import { ErrorBox, Notice, Section, fmt, fmtInt } from '../fields';
import { downloadText } from '../download';
import { MonthlyBars } from '../charts';
import type { SelfUseHook } from '../../app/useSelfUse';
import { selfConsumption, selfSufficiency } from '../../energy/dispatch';
import { paybackText } from '../SelfUse/SelfUseScreen';
import { LossDiagram } from './LossDiagram';
import { VariabilityPanel } from './VariabilityPanel';
import type { YearlyYields } from './VariabilityPanel';

export interface RunDisplay {
  label: string;
  layout: Layout;
  result: SimulationResult;
}

function hourlyCsv(r: SimulationResult): string {
  const head = 'hour_index,month,ghi_wm2,poa_wm2,effective_wm2,temp_c,cell_temp_c,dc_power_w,grid_power_w';
  const rows = r.hourly.map((h) =>
    [h.index, h.month, h.ghi.toFixed(1), h.poaWm2.toFixed(1), h.effectiveWm2.toFixed(1), h.tempC.toFixed(2), h.tcellC.toFixed(2), h.pdcW.toFixed(1), h.pacGridW.toFixed(1)].join(','),
  );
  return [head, ...rows].join('\n');
}

function monthlyCsv(r: SimulationResult): string {
  const head = 'month,grid_kwh,horizontal_irradiation_kwh_m2,poa_irradiation_kwh_m2,effective_irradiation_kwh_m2';
  const rows = r.monthly.map((m) =>
    [m.month, m.gridKwh.toFixed(1), m.horizontalIrradiationKwhM2.toFixed(2), m.poaIrradiationKwhM2.toFixed(2), m.effectiveIrradiationKwhM2.toFixed(2)].join(','),
  );
  return [head, ...rows].join('\n');
}

export function ResultsScreen(props: {
  project: Project;
  runs: RunDisplay[];
  onRun: () => void;
  running: boolean;
  error: string | null;
  weatherOrigin: string | null;
  weatherWarnings: string[];
  hasTmy: boolean;
  hasFit: boolean;
  fitSummary: string | null;
  yearly: YearlyYields | null;
  selfUse: SelfUseHook;
  /** Inputs changed since the results were computed. */
  stale: boolean;
}) {
  const { project, runs } = props;
  const onPrint = () => window.print();
  const eco = props.selfUse.result?.project;
  const currency = project.selfUse.economics.currency;

  return (
    <div className="screen">
      <div className="no-print">
        <ErrorBox message={props.error} />
        <Section title="Simulation">
          {!props.hasTmy ? <Notice>Build or upload a TMY first (Site screen).</Notice> : null}
          {!props.hasFit ? <Notice>Fix the module datasheet (Equipment screen) first.</Notice> : null}
          <div className="row wrap">
            <button type="button" className="primary" disabled={props.running || !props.hasTmy || !props.hasFit} onClick={props.onRun}>
              {props.running ? 'Running simulation…' : 'Run simulation'}
            </button>
            {runs.length > 0 ? (
              <>
                <button type="button" onClick={() => runs.forEach((r, i) => downloadText(`pv-sim-hourly-${i + 1}.csv`, hourlyCsv(r.result)))}>
                  Export hourly CSV
                </button>
                <button type="button" onClick={() => runs.forEach((r, i) => downloadText(`pv-sim-monthly-${i + 1}.csv`, monthlyCsv(r.result)))}>
                  Export monthly CSV
                </button>
                <button type="button" onClick={onPrint}>Print report</button>
              </>
            ) : null}
          </div>
          <p className="hint">
            Runs the manual layout from the Sizing screen plus any layouts ticked for comparison there (max 3).
            Hourly steps underestimate inverter clipping: treat overload losses as lower bounds.
          </p>
          {props.stale ? <div className="warn">Inputs changed since this simulation. Run it again to update the results.</div> : null}
          {runs.length === 0 ? <Notice>No results yet — press “Run simulation”.</Notice> : null}
        </Section>

        {runs.length > 1 ? (
          <Section title="Comparison">
            <div className="tablewrap">
              <table className="table">
                <thead><tr><th>Layout</th><th className="num">kWp</th><th className="num">kWh/year</th><th className="num">kWh/kWp</th><th className="num">PR</th><th className="num">Clipping</th></tr></thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td className="num">{fmt(r.result.kwp, 2)}</td>
                      <td className="num">{fmtInt(r.result.annualGridKwh)}</td>
                      <td className="num">{fmtInt(r.result.specificYieldKwhPerKwp)}</td>
                      <td className="num">{fmt(r.result.performanceRatio * 100, 1)}%</td>
                      <td className="num">{fmt(r.result.overloadPctOfGrid, 2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        ) : null}

        {runs.map((run) => (
          <Section key={run.label} title={`Results — ${run.label}`}>
            <p className="hint">{run.layout.modulesPerString} modules/string × {run.layout.totalStrings} strings × {run.layout.inverterCount} inverter(s){(project.array.extraPlanes ?? []).some((p) => p.strings > 0) ? ' + other orientations' : ''} = {run.result.options.modulesTotal} modules, {fmt(run.result.options.areaM2, 1)} m²</p>
            <div className="tiles">
              <div className="tile hero"><span>Grid energy</span><strong>{fmtInt(run.result.annualGridKwh)}</strong><em>kWh/year</em></div>
              <div className="tile"><span>Installed power</span><strong>{fmt(run.result.kwp, 2)}</strong><em>kWp</em></div>
              <div className="tile"><span>Specific yield</span><strong>{fmtInt(run.result.specificYieldKwhPerKwp)}</strong><em>kWh/kWp/year</em></div>
              <div className="tile"><span>Performance ratio</span><strong>{fmt(run.result.performanceRatio * 100, 1)}%</strong><em>on {fmtInt(run.result.poaAnnualKwhM2)} kWh/m² in plane</em></div>
              <div className="tile"><span>Clipping</span><strong>{fmt(run.result.overloadPctOfGrid, 2)}%</strong><em>of grid energy, lower bound</em></div>
            </div>
            <h3>Monthly energy (kWh)</h3>
            <MonthlyBars label="Monthly energy injected into the grid" unit="kWh" series={[{ name: 'Grid energy', values: run.result.monthly.map((m) => m.gridKwh) }]} />
            <h3>Loss diagram, whole year</h3>
            <LossDiagram summary={run.result.summary} />
          </Section>
        ))}
        {props.yearly && runs[0] ? <VariabilityPanel p50Kwh={runs[0].result.annualGridKwh} yearly={props.yearly} label={runs[0].label} /> : null}
        <Notice>
          <strong>Pre-design estimate.</strong> These results are not bankable and not a substitute for detailed engineering
          (shading, soiling and availability can differ materially). Hourly data underestimates inverter clipping.
        </Notice>
      </div>

      <div className="print-area">
        <h1>pv-sim — pre-design PV report (not bankable)</h1>
        <p>Project: {project.name} · Generated {new Date().toLocaleString()}</p>
        <h2>Site and weather</h2>
        <p>{project.site.name} — {project.site.latDeg.toFixed(4)}°, {project.site.lonDeg.toFixed(4)}°</p>
        <p>Weather: {props.weatherOrigin ?? 'none'} {props.weatherWarnings.length ? `Warnings: ${props.weatherWarnings.join(' ')}` : ''}</p>
        <h2>Array</h2>
        <p>Tilt {project.array.tiltDeg}°, azimuth {project.array.azimuthDeg}°{(project.array.extraPlanes ?? []).map((p, k) => `; orientation ${k + 2}: tilt ${p.tiltDeg}°, azimuth ${p.azimuthDeg}°, ${p.strings} × ${p.modulesPerString} modules`).join('')}, mounting {project.array.mounting} (Uc {project.array.uc} W/m²K), albedo {project.array.albedo}, transposition {project.array.transposition}.</p>
        <h2>Equipment</h2>
        <p>Module: {project.module.name} ({project.module.widthM} × {project.module.lengthM} m, {project.module.cellsInSeries} cells in series). {props.fitSummary ?? ''}</p>
        <p>Inverter: {project.inverter.name}, {project.inverter.pacNomW} W AC, ηmax {project.inverter.etaMax}, ηEuro {project.inverter.etaEuro}.</p>
        <h2>Results</h2>
        {runs.map((run) => (
          <div key={run.label}>
            <h3>{run.label}</h3>
            <p>
              {run.layout.modulesPerString} × {run.layout.totalStrings} × {run.layout.inverterCount} · {fmt(run.result.kwp, 2)} kWp ·{' '}
              {fmtInt(run.result.annualGridKwh)} kWh/year · specific yield {fmt(run.result.specificYieldKwhPerKwp, 0)} kWh/kWp · PR {fmt(run.result.performanceRatio * 100, 1)}% · clipping {fmt(run.result.overloadPctOfGrid, 2)}% (hourly steps underestimate clipping).
            </p>
            <LossDiagram summary={run.result.summary} />
          </div>
        ))}
        {eco && !props.stale ? (
          <>
            <h2>Self-use and profitability (manual layout)</h2>
            <p>
              Consumption {fmtInt(eco.flows.load)} kWh/year, battery {project.selfUse.battery.capacityKwh > 0 ? `${fmt(project.selfUse.battery.capacityKwh, 1)} kWh` : 'none'}.
              Self-consumption {fmt(selfConsumption(eco.flows) * 100, 0)}%, self-sufficiency {fmt(selfSufficiency(eco.flows) * 100, 0)}%.
              Investment {fmtInt(eco.investment)} {currency}, net present value {fmtInt(eco.npv)} {currency} over {eco.years.length} years
              (discount rate {fmt(project.selfUse.economics.discountRate * 100, 1)}%), payback: {paybackText(eco).toLowerCase()}.
              Purchase price {project.selfUse.economics.buyPrice} {currency}/kWh, surplus sold at {project.selfUse.economics.exportPrice} {currency}/kWh.
            </p>
          </>
        ) : null}
        <p className="hint">
          Weather data: Open-Meteo / ERA5 (Copernicus), CC BY 4.0, modified (TMY built in the browser) — where PVGIS data were
          uploaded, PVGIS terms apply. pv-sim is licensed PolyForm Noncommercial 1.0.0: non-commercial use only. A paid weather
          API key does not permit commercial use of this app.
        </p>
        <p><strong>Pre-design estimate — not bankable.</strong> Hourly simulation; shading beyond a simple horizon profile, snow, and detailed losses are not modelled.</p>
      </div>
    </div>
  );
}
