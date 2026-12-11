/** P50 / P90 from simulating every source year. */
import { useState } from 'react';
import { pStats } from '../../simulate/variability';
import { NumField, Notice, Section, fmt, fmtInt } from '../fields';

export interface YearlyYields {
  status: 'running' | 'done' | 'unavailable';
  /** Years simulated so far while running. */
  progress: number;
  yields: { year: number; kwh: number }[];
}

export function VariabilityPanel({ p50Kwh, yearly, label }: { p50Kwh: number; yearly: YearlyYields; label: string }) {
  const [otherPct, setOtherPct] = useState(1.5);
  if (yearly.status === 'unavailable')
    return (
      <Section title="P50 / P90">
        <Notice>P50/P90 needs several years of weather. Fetch Open-Meteo weather or upload a multi-year PVGIS series on the Site screen.</Notice>
      </Section>
    );
  if (yearly.status === 'running')
    return (
      <Section title="P50 / P90">
        <Notice>Simulating each weather year… {yearly.progress} done</Notice>
      </Section>
    );
  const s = pStats(p50Kwh, yearly.yields.map((y) => y.kwh), Math.max(0, otherPct) / 100);
  const max = Math.max(...yearly.yields.map((y) => y.kwh), 1);
  const best = yearly.yields.reduce((a, b) => (b.kwh > a.kwh ? b : a));
  const worst = yearly.yields.reduce((a, b) => (b.kwh < a.kwh ? b : a));
  const first = yearly.yields[0]!.year;
  const last = yearly.yields[yearly.yields.length - 1]!.year;
  return (
    <Section title="P50 / P90">
      <p className="hint">
        {label}. Every year from {first} to {last} is simulated; the yearly energy is treated as a normal distribution centred on the
        typical-year result (P50). P90 is the energy exceeded nine years out of ten.
      </p>
      <div className="tiles">
        {(['P50', 'P75', 'P90', 'P95', 'P99'] as const).map((k) => (
          <div className={k === 'P90' ? 'tile hero' : 'tile'} key={k}>
            <span>{k}</span>
            <strong>{fmtInt(s[k])}</strong>
            <em>kWh/year</em>
          </div>
        ))}
      </div>
      <div className="grid2">
        <NumField label="Other uncertainties" suffix="% (1 sigma)" value={otherPct} min={0} step={0.1} onChange={setOtherPct} hint="Module model, inverter, soiling… Combined with the weather variability; 1.5 is an assumption." />
        <dl className="kv">
          <dt>Weather variability</dt><dd>{fmt(s.weatherSigma * 100, 2)}% (1 sigma, {yearly.yields.length} years)</dd>
          <dt>Total</dt><dd>{fmt(s.totalSigma * 100, 2)}%</dd>
          <dt>Mean of the years</dt><dd>{fmtInt(s.meanKwh)} kWh ({s.meanKwh >= p50Kwh ? '+' : '−'}{fmt(Math.abs(s.meanKwh / p50Kwh - 1) * 100, 1)}% vs P50)</dd>
        </dl>
      </div>
      <p className="hint">Best year {best.year}: {fmtInt(best.kwh)} kWh. Worst year {worst.year}: {fmtInt(worst.kwh)} kWh. Bias of the weather data itself is not included.</p>
      <details>
        <summary>Energy year by year</summary>
        <table className="table loss-table">
          <thead><tr><th>Year</th><th className="num">kWh</th><th className="num">vs P50</th><th aria-hidden="true" /></tr></thead>
          <tbody>
            {yearly.yields.map((y) => (
              <tr key={y.year}>
                <td>{y.year}</td>
                <td className="num">{fmtInt(y.kwh)}</td>
                <td className="num">{y.kwh >= p50Kwh ? '+' : '−'}{fmt(Math.abs(y.kwh / p50Kwh - 1) * 100, 1)}%</td>
                <td className="barcell" aria-hidden="true"><div className="bar bar--level" style={{ width: `${(y.kwh / max) * 100}%` }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Section>
  );
}
