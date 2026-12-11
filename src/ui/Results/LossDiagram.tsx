/** Loss diagram in program order: irradiation cascade, then energy; each loss as % of the preceding value. */
import type { LossSummary } from '../../simulate/run';
import { fmt, fmtInt } from '../fields';

interface Row {
  label: string;
  /** Signed change (losses negative). Undefined for a level row. */
  delta?: number;
  level: number;
  pct?: number;
}

function cascade(startLabel: string, start: number, steps: [string, number][], endLabel: string): Row[] {
  const rows: Row[] = [{ label: startLabel, level: start }];
  let level = start;
  for (const [label, delta] of steps) {
    const pct = level > 0 ? (delta / level) * 100 : 0;
    level += delta;
    if (Math.abs(pct) >= 0.005) rows.push({ label, delta, level, pct });
  }
  rows.push({ label: endLabel, level });
  return rows;
}

function Cascade({ rows, unit, digits }: { rows: Row[]; unit: string; digits: number }) {
  const max = Math.max(...rows.map((r) => Math.max(r.level, r.level - (r.delta ?? 0))), 1e-9);
  const num = (v: number) => (digits ? fmt(v, digits) : fmtInt(v));
  return (
    <table className="table loss-table">
      <thead>
        <tr><th>Step</th><th className="num">{unit}</th><th className="num">% of previous</th><th aria-hidden="true" /></tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const d = r.delta;
          const from = d === undefined ? 0 : Math.min(r.level, r.level - d);
          const width = d === undefined ? r.level : Math.abs(d);
          return (
            <tr key={i} className={d === undefined ? 'level' : ''}>
              <td>{r.label}</td>
              <td className="num">{d === undefined ? num(r.level) : `${d > 0 ? '+' : '−'}${num(Math.abs(d))}`}</td>
              <td className="num">{r.pct === undefined ? '' : `${r.pct > 0 ? '+' : '−'}${fmt(Math.abs(r.pct), 2)}%`}</td>
              <td className="barcell" aria-hidden="true">
                <div
                  className={`bar ${d === undefined ? 'bar--level' : d > 0 ? 'bar--gain' : 'bar--loss'}`}
                  style={{ marginLeft: `${(from / max) * 100}%`, width: `${(width / max) * 100}%` }}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function LossDiagram({ summary: s }: { summary: LossSummary }) {
  return (
    <>
      <Cascade
        unit="kWh/m²"
        digits={1}
        rows={cascade('Global horizontal irradiation', s.globHor, [
          ['Transposition to the array plane', s.globInc - s.globHor],
          ['Far shading (horizon)', -s.horizonLoss],
          ['Incidence angle (IAM)', -s.iamLoss],
          ['Soiling', -s.soilingLoss],
        ], 'Effective irradiation on the modules')}
      />
      <Cascade
        unit="kWh"
        digits={0}
        rows={cascade('Array nominal energy (STC efficiency)', s.nominal, [
          ['Irradiance level', s.at25C - s.nominal],
          ['Temperature', -s.thermal],
          ['Light-induced degradation (LID)', -s.lid],
          ['Module quality', -s.moduleQuality],
          ['Mismatch', -s.mismatch],
          ['DC wiring', -s.dcWiring],
          ['Inverter: voltage below MPPT window', -s.invMinVoltage],
          ['Inverter: voltage above MPPT window', -s.invMaxVoltage],
          ['Inverter: power threshold', -s.invMinPower],
          ['Inverter: overload (clipping)', -s.invOverload],
          ['Inverter: input current limit', -s.invMaxCurrent],
          ['Inverter: efficiency', -s.invConversion],
          ['AC wiring', -s.acWiring],
          ['Unavailability', -s.availability],
        ], 'Energy injected into the grid')}
      />
    </>
  );
}
