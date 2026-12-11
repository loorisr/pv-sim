/** TMY quality: months chosen, TMY vs long term, and the CDFs behind the selection (as displayed). */
import { useMemo, useState } from 'react';
import type { SourceHour } from '../../types';
import { groupDays } from '../../weather/tmy';
import type { DailyIndices } from '../../weather/tmy';
import { standardOffsetHours } from '../../weather/timeconv';
import { CdfChart, MONTHS, MonthlyBars } from '../charts';
import { Section, SelectField, fmt } from '../fields';
import type { WeatherState } from './SiteScreen';

const CDF_VARS: { value: keyof DailyIndices; label: string; unit: string; scale: number }[] = [
  { value: 'ghiTotal', label: 'Daily GHI', unit: 'kWh/m²', scale: 1 / 1000 },
  { value: 'dniTotal', label: 'Daily DNI', unit: 'kWh/m²', scale: 1 / 1000 },
  { value: 'tMean', label: 'Mean temperature', unit: '°C', scale: 1 },
  { value: 'tMax', label: 'Maximum temperature', unit: '°C', scale: 1 },
  { value: 'tMin', label: 'Minimum temperature', unit: '°C', scale: 1 },
  { value: 'dewMean', label: 'Mean dew point', unit: '°C', scale: 1 },
  { value: 'rhMean', label: 'Mean relative humidity', unit: '%', scale: 1 },
  { value: 'windMean', label: 'Mean wind speed', unit: 'm/s', scale: 1 },
];

function CdfPanel({ source, lonDeg, yearByMonth, yearsUsed }: { source: SourceHour[]; lonDeg: number; yearByMonth: number[]; yearsUsed: number[] }) {
  const [month, setMonth] = useState(1);
  const [key, setKey] = useState<keyof DailyIndices>('ghiTotal');
  const days = useMemo(
    () => groupDays(source, standardOffsetHours(lonDeg)).filter((d) => yearsUsed.includes(d.year)),
    [source, lonDeg, yearsUsed],
  );
  const v = CDF_VARS.find((x) => x.value === key)!;
  const year = yearByMonth[month - 1]!;
  const inMonth = days.filter((d) => d.month === month);
  if (inMonth.length === 0) return null;
  const values = (list: typeof days) => list.map((d) => d.indices[key] * v.scale);
  return (
    <>
      <div className="grid2">
        <SelectField label="Month" value={String(month)} onChange={(m) => setMonth(Number(m))} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: `${m} (${yearByMonth[i]} selected)` }))} />
        <SelectField label="Variable" value={key} onChange={setKey} options={CDF_VARS.map(({ value, label }) => ({ value, label }))} />
      </div>
      <CdfChart
        label={`Cumulative distribution of ${v.label}`}
        unit={v.unit}
        series={[
          { name: `Selected month (${MONTHS[month - 1]} ${year})`, values: values(inMonth.filter((d) => d.year === year)) },
          { name: `Long term (${yearsUsed[0]}–${yearsUsed[yearsUsed.length - 1]})`, values: values(inMonth) },
        ]}
      />
    </>
  );
}

export function TmyPanel({ weather, lonDeg }: { weather: WeatherState; lonDeg: number }) {
  const [view, setView] = useState<'ghi' | 'cdf'>('ghi');
  const q = weather.quality;
  if (!q) return null;
  const mo = q.monthly;
  const hasCdf = !!weather.source && weather.yearsUsed.length > 0;
  const pair = (t: number[], l: number[] | null) => [{ name: 'TMY', values: t }, ...(l ? [{ name: 'Long-term mean', values: l }] : [])];
  return (
    <Section title="Typical year">
      <p><strong>{weather.origin}</strong> <span className="hint">· built {new Date(weather.builtAtIso).toLocaleString()}</span></p>
      <div className="tiles">
        <div className="tile"><span>TMY annual GHI</span><strong>{fmt(q.tmyAnnualGhiKwhM2, 0)}</strong><em>kWh/m²</em></div>
        {q.ghiDeviation !== null ? (
          <div className="tile"><span>vs long term ({fmt(q.longTermAnnualGhiKwhM2 ?? 0, 0)})</span><strong>{q.ghiDeviation >= 0 ? '+' : '−'}{fmt(Math.abs(q.ghiDeviation) * 100, 1)}%</strong><em>target within ±2%</em></div>
        ) : null}
        {q.closureGap !== null ? <div className="tile"><span>Radiation closure gap</span><strong>{fmt(q.closureGap * 100, 2)}%</strong><em>target below 2%</em></div> : null}
        {q.lowestTempWithLightC !== null ? <div className="tile"><span>Coldest hour with light</span><strong>{fmt(q.lowestTempWithLightC, 1)} °C</strong><em>used for the cold-Voc check</em></div> : null}
      </div>
      {[...q.warnings, ...weather.warnings].map((w, i) => <div className="warn" key={i}>{w}</div>)}
      {hasCdf ? <div className="segmented" role="group" aria-label="Chart">
        <button type="button" aria-pressed={view === 'ghi'} onClick={() => setView('ghi')}>Irradiation</button>
        <button type="button" aria-pressed={view === 'cdf'} onClick={() => setView('cdf')}>Daily distribution</button>
      </div> : null}
      {view === 'ghi' ? (
        <MonthlyBars label="Monthly global horizontal irradiation" unit="kWh/m²" digits={1} series={pair(mo.tmyGhi, mo.longTermGhi)} />
      ) : view === 'cdf' && hasCdf ? (
        <CdfPanel source={weather.source!} lonDeg={lonDeg} yearByMonth={q.months.map((m) => m.year)} yearsUsed={weather.yearsUsed} />
      ) : null}
      <details>
        <summary>Month table</summary>
        <div className="tablewrap">
          <table className="table">
            <thead>
              <tr><th>Month</th><th>Year</th><th className="num">FS score</th><th>Screened out</th><th className="num">TMY GHI</th><th className="num">Long-term GHI</th><th className="num">TMY °C</th><th className="num">Long-term °C</th></tr>
            </thead>
            <tbody>
              {q.months.map((m, i) => (
                <tr key={m.month}>
                  <td>{MONTHS[i]}</td>
                  <td>{m.year}</td>
                  <td className="num">{m.weightedScore ? m.weightedScore.toFixed(4) : '—'}</td>
                  <td>{m.screenedOutYears.join(', ') || '—'}</td>
                  <td className="num">{fmt(mo.tmyGhi[i]!, 1)}</td>
                  <td className="num">{mo.longTermGhi ? fmt(mo.longTermGhi[i]!, 1) : '—'}</td>
                  <td className="num">{fmt(mo.tmyTemp[i]!, 1)}</td>
                  <td className="num">{mo.longTermTemp ? fmt(mo.longTermTemp[i]!, 1) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Section>
  );
}
