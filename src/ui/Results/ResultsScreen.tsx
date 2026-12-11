import type { Project } from '../../types';
import type { SimulationResult } from '../../simulate/run';
import type { Layout } from '../../types';
import { ErrorBox, Notice, Section, fmt, fmtInt } from '../fields';

export interface RunDisplay {
  label: string;
  layout: Layout;
  result: SimulationResult;
}

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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

function LossDiagram({ run }: { run: RunDisplay }) {
  const s = run.result.summary;
  const rows: { label: string; value: number; kind: 'in' | 'loss' | 'out' }[] = [
    { label: 'Module output at effective irradiance, 25 °C', value: s.at25C, kind: 'in' },
    { label: 'Thermal loss', value: -s.thermal, kind: 'loss' },
    { label: 'Module quality loss', value: -s.moduleQuality, kind: 'loss' },
    { label: 'LID loss', value: -s.lid, kind: 'loss' },
    { label: 'Mismatch loss', value: -s.mismatch, kind: 'loss' },
    { label: 'DC wiring loss', value: -s.dcWiring, kind: 'loss' },
    { label: 'Inverter: minimum power', value: -s.invMinPower, kind: 'loss' },
    { label: 'Inverter: overload (clipping)', value: -s.invOverload, kind: 'loss' },
    { label: 'Inverter: minimum voltage', value: -s.invMinVoltage, kind: 'loss' },
    { label: 'Inverter: maximum voltage', value: -s.invMaxVoltage, kind: 'loss' },
    { label: 'Inverter: maximum current', value: -s.invMaxCurrent, kind: 'loss' },
    { label: 'Inverter: conversion loss', value: -s.invConversion, kind: 'loss' },
    { label: 'AC wiring loss', value: -s.acWiring, kind: 'loss' },
    { label: 'Availability loss', value: -s.availability, kind: 'loss' },
    { label: 'Grid energy injected', value: s.grid, kind: 'out' },
  ];
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <table className="table loss-table">
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td>
            <td className="num">{fmtInt(r.value)} kWh</td>
            <td className="barcell">
              <div className={`bar bar--${r.kind}`} style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MonthlyChart({ run }: { run: RunDisplay }) {
  const max = Math.max(...run.result.monthly.map((m) => m.gridKwh), 1);
  const names = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  return (
    <div className="monthchart" role="img" aria-label="Monthly grid energy">
      {run.result.monthly.map((m, i) => (
        <div key={m.month} className="monthcol" title={`${m.month}: ${fmt(m.gridKwh, 0)} kWh`}>
          <div className="monthbar" style={{ height: `${Math.max(2, (m.gridKwh / max) * 100)}%` }} />
          <span>{names[i]}</span>
        </div>
      ))}
    </div>
  );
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
}) {
  const { project, runs } = props;
  const onPrint = () => window.print();

  return (
    <div className="screen">
      <div className="no-print">
        <ErrorBox message={props.error} />
        <Section title="5 · Results">
          {!props.hasTmy ? <Notice>Build or upload a TMY first (Site screen).</Notice> : null}
          {!props.hasFit ? <Notice>Fix the module datasheet (Equipment screen) first.</Notice> : null}
          <div className="row wrap">
            <button type="button" className="primary" disabled={props.running || !props.hasTmy || !props.hasFit} onClick={props.onRun}>
              {props.running ? 'Running simulation…' : 'Run simulation'}
            </button>
            {runs.length > 0 ? (
              <>
                <button type="button" onClick={() => runs.forEach((r, i) => download(`pv-sim-hourly-${i + 1}.csv`, hourlyCsv(r.result)))}>
                  Export hourly CSV
                </button>
                <button type="button" onClick={() => runs.forEach((r, i) => download(`pv-sim-monthly-${i + 1}.csv`, monthlyCsv(r.result)))}>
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
          {runs.length === 0 ? <Notice>No results yet — press “Run simulation”.</Notice> : null}
        </Section>

        {runs.map((run) => (
          <Section key={run.label} title={`Results — ${run.label}`}>
            <dl className="kv">
              <dt>Layout</dt>
              <dd>{run.layout.modulesPerString} modules/string × {run.layout.totalStrings} strings × {run.layout.inverterCount} inverter(s) = {fmt(run.result.options.modulesTotal, 0)} modules, {fmt(run.result.kwp, 2)} kWp, {fmt(run.result.options.areaM2, 1)} m²</dd>
              <dt>Annual grid energy</dt><dd>{fmtInt(run.result.annualGridKwh)} kWh/year</dd>
              <dt>Specific yield</dt><dd>{fmt(run.result.specificYieldKwhPerKwp, 0)} kWh/kWp/year</dd>
              <dt>Performance ratio</dt><dd>{fmt(run.result.performanceRatio * 100, 1)}%</dd>
              <dt>POA irradiation</dt><dd>{fmt(run.result.poaAnnualKwhM2, 0)} kWh/m²/year (horizontal: {fmt(run.result.horizontalAnnualKwhM2, 0)})</dd>
              <dt>Overload (clipping) loss</dt><dd>{fmt(run.result.overloadPctOfGrid, 2)}% of grid energy — hourly steps underestimate this</dd>
            </dl>
            <h3>Monthly energy (kWh)</h3>
            <MonthlyChart run={run} />
            <h3>Loss diagram (kWh/year)</h3>
            <LossDiagram run={run} />
          </Section>
        ))}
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
        <p>Tilt {project.array.tiltDeg}°, azimuth {project.array.azimuthDeg}°, mounting {project.array.mounting} (Uc {project.array.uc} W/m²K), albedo {project.array.albedo}, transposition {project.array.transposition}.</p>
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
            <LossDiagram run={run} />
          </div>
        ))}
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
