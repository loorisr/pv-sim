import type { SelfUseConfig } from '../../types';
import type { SelfUseHook } from '../../app/useSelfUse';
import { selfConsumption, selfSufficiency } from '../../energy/dispatch';
import { firstYearGain } from '../../energy/economics';
import type { Profitability } from '../../energy/economics';
import { LineChart, MonthlyBars } from '../charts';
import { ErrorBox, Notice, Section, fmt, fmtInt } from '../fields';
import { BatteryPanel, ConsumptionPanel, CostsPanel } from './inputs';

const pct = (v: number, d = 0) => `${fmt(v * 100, d)}%`;
export const paybackText = (p: Profitability): string => (p.paybackYears === null ? `> ${p.years.length} years` : `${fmt(p.paybackYears, 1)} years`);

export function SelfUseScreen(props: {
  value: SelfUseConfig;
  onChange: (v: SelfUseConfig) => void;
  selfUse: SelfUseHook;
  hasTmy: boolean;
  running: boolean;
  stale: boolean;
  error: string | null;
  onRun: () => void;
}) {
  const { value, selfUse } = props;
  const r = selfUse.result;
  const loadKwh = selfUse.load ? selfUse.load.reduce((a, b) => a + b, 0) : null;
  return (
    <div className="screen no-print">
      <ConsumptionPanel value={value} onChange={props.onChange} loadKwh={loadKwh} />
      <BatteryPanel value={value} onChange={props.onChange} />
      <CostsPanel value={value} onChange={props.onChange} />
      <ErrorBox message={props.error} />
      {!r || props.stale ? (
        <Section title="Simulation">
          {!props.hasTmy ? <Notice>Build a TMY for this site first (Site screen).</Notice> : null}
          {props.stale ? <div className="warn">The system changed since the last simulation: the figures below are out of date.</div> : null}
          <button type="button" className="primary" disabled={!props.hasTmy || props.running} onClick={props.onRun}>
            {props.running ? 'Running simulation…' : 'Run simulation'}
          </button>
        </Section>
      ) : null}
      {r ? <Results value={value} p={r.project} batteries={r.batteries} /> : null}
    </div>
  );
}

function Results({ value, p, batteries }: { value: SelfUseConfig; p: Profitability; batteries: { capacityKwh: number; result: Profitability }[] }) {
  const e = value.economics;
  const money = (v: number) => `${v < 0 ? '−' : ''}${fmtInt(Math.abs(v))} ${e.currency}`;
  const hasBattery = value.battery.capacityKwh > 0;
  const without = batteries[0]!.result;
  const best = batteries.reduce((a, b) => (b.result.npv > a.result.npv ? b : a));
  const m = p.flows.months;
  const extra = p.npv - without.npv;
  return (
    <>
      <Section title="Self-consumption">
        <div className="tiles">
          <div className="tile hero"><span>Self-consumption</span><strong>{pct(selfConsumption(p.flows))}</strong><em>of the production is used on site</em></div>
          <div className="tile"><span>Self-sufficiency</span><strong>{pct(selfSufficiency(p.flows))}</strong><em>of the consumption is solar</em></div>
          <div className="tile"><span>Exported</span><strong>{fmtInt(p.flows.exported)}</strong><em>kWh/year</em></div>
          <div className="tile"><span>Bought</span><strong>{fmtInt(p.flows.imported)}</strong><em>of {fmtInt(p.flows.load)} kWh/year</em></div>
        </div>
        <h3>Where the solar energy goes (kWh)</h3>
        <MonthlyBars stacked label="Use of the solar production by month" unit="kWh" series={[
          { name: 'Used at once', values: m.map((x) => x.direct) },
          ...(hasBattery ? [{ name: 'To the battery', values: m.map((x) => x.charged) }] : []),
          { name: 'Exported', values: m.map((x) => x.exported) },
        ]} />
        <p className="hint">
          Hourly averages hide short consumption peaks, so real self-consumption is a little lower.
          {hasBattery ? ` The battery makes about ${fmtInt(p.flows.discharged / Math.max(0.01, value.battery.capacityKwh * (value.battery.maxSoc - value.battery.minSoc)))} full cycles a year.` : ''}
        </p>
      </Section>

      <Section title="Profitability">
        <div className="tiles">
          <div className={`tile ${p.npv >= 0 ? 'hero' : ''}`}><span>Net present value</span><strong>{money(p.npv)}</strong><em>over {p.years.length} years</em></div>
          <div className="tile"><span>Payback</span><strong>{paybackText(p)}</strong><em>{p.paybackYears === null ? 'not paid back in the period' : 'without discounting'}</em></div>
          <div className="tile"><span>Rate of return</span><strong>{p.irr === null ? '–' : pct(p.irr, 1)}</strong><em>per year (IRR)</em></div>
          <div className="tile"><span>Gain in year 1</span><strong>{money(firstYearGain(p, e))}</strong><em>bill {money(p.billWithout)} without solar</em></div>
          <div className="tile"><span>Investment</span><strong>{money(p.investment)}</strong><em>solar energy costs {fmt(p.lcoe, 3)} {e.currency}/kWh (LCOE)</em></div>
        </div>
        {hasBattery ? (
          <div className={extra >= 0 ? 'notice' : 'warn'}>
            {extra >= 0
              ? `The battery adds ${money(extra)} to the net present value.`
              : `The battery costs more than it brings: without it, the net present value would be ${money(-extra)} higher.`}
          </div>
        ) : null}
        <h3>Cumulative balance ({e.currency})</h3>
        <p className="hint">Steps down are replacements. What equipment is still worth at the end of the period is not counted.</p>
        <LineChart label="Cumulative balance by year" unit={e.currency} xLabel="Year" series={[
          { name: hasBattery ? `With ${fmt(value.battery.capacityKwh, 1)} kWh battery` : 'Cumulative balance', values: [-p.investment, ...p.years.map((y) => y.cumulative)] },
          ...(hasBattery ? [{ name: 'Without battery', values: [-without.investment, ...without.years.map((y) => y.cumulative)] }] : []),
        ]} />
        <details>
          <summary>Year by year</summary>
          <div className="tablewrap">
            <table className="table">
              <thead><tr><th>Year</th><th className="num">Production kWh</th><th className="num">Bill saving</th><th className="num">Sales</th><th className="num">Running costs</th><th className="num">Replacements</th><th className="num">Balance</th><th className="num">Cumulative</th></tr></thead>
              <tbody>
                {p.years.map((y) => (
                  <tr key={y.year}>
                    <td>{y.year}</td><td className="num">{fmtInt(y.productionKwh)}</td><td className="num">{money(y.saving)}</td><td className="num">{money(y.sales)}</td>
                    <td className="num">{money(-y.runningCosts)}</td><td className="num">{y.replacements ? money(-y.replacements) : '–'}</td><td className="num">{money(y.net)}</td><td className="num">{money(y.cumulative)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Section>

      <Section title="Which battery size?">
        <div className="tablewrap">
          <table className="table">
            <thead><tr><th>Battery</th><th className="num">Self-consumption</th><th className="num">Self-sufficiency</th><th className="num">Gain in year 1</th><th className="num">Investment</th><th className="num">Net present value</th><th className="num">Payback</th></tr></thead>
            <tbody>
              {batteries.map((b) => (
                <tr key={b.capacityKwh}>
                  <td>{b.capacityKwh === 0 ? 'None' : `${fmt(b.capacityKwh, 1)} kWh`}{b === best ? <strong> (highest value)</strong> : null}</td>
                  <td className="num">{pct(selfConsumption(b.result.flows))}</td><td className="num">{pct(selfSufficiency(b.result.flows))}</td>
                  <td className="num">{money(firstYearGain(b.result, e))}</td><td className="num">{money(b.result.investment)}</td>
                  <td className="num">{money(b.result.npv)}</td><td className="num">{paybackText(b.result)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">Power grows with the capacity, in the proportion set above{hasBattery ? '' : ' (0.5 kW per kWh)'}.</p>
      </Section>
    </>
  );
}
