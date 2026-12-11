import type { Layout } from '../../types';
import type { SizingCheck } from '../../sizing/limits';
import type { SizingTargetKind } from '../../sizing/search';
import type { SimulationResult } from '../../simulate/run';
import { ErrorBox, Notice, NumField, Section, SelectField, fmt } from '../fields';

export interface SimulatedCandidate {
  key: string;
  layout: Layout;
  kwp: number;
  areaM2: number;
  targetDistance: number;
  checks: SizingCheck[];
  result: SimulationResult | null;
}

export type CandidateSort = 'target' | 'yield' | 'clipping';

export function candidateKey(l: Layout): string {
  return `${l.modulesPerString}-${l.totalStrings}-${l.inverterCount}`;
}

export function CheckList({ checks }: { checks: SizingCheck[] }) {
  return (
    <ul className="checks">
      {checks.map((c) => (
        <li key={c.id} className={c.pass ? 'ok' : c.severity === 'blocking' ? 'fail' : 'warnline'}>
          <span aria-hidden="true">{c.pass ? '✓' : c.severity === 'blocking' ? '✗' : '!'}</span> <strong>{c.label}:</strong> {c.detail}
          {!c.pass && c.severity === 'blocking' ? ' — blocking' : !c.pass ? ' — warning' : ''}
        </li>
      ))}
    </ul>
  );
}

export function SizingScreen(props: {
  layout: Layout;
  onLayout: (l: Layout) => void;
  manualChecks: SizingCheck[];
  designInfo: string | null;
  iscSafetyFactor: number;
  onIscSafetyFactor: (v: number) => void;
  overloadThresholdPct: number;
  onOverloadThresholdPct: (v: number) => void;
  targetKind: SizingTargetKind;
  onTargetKind: (k: SizingTargetKind) => void;
  targetValue: number;
  onTargetValue: (v: number) => void;
  onSearch: () => void;
  searching: boolean;
  searchMessage: string | null;
  candidates: SimulatedCandidate[];
  sortBy: CandidateSort;
  onSortBy: (s: CandidateSort) => void;
  compareKeys: string[];
  onToggleCompare: (key: string) => void;
  error: string | null;
  hasTmy: boolean;
  hasFit: boolean;
}) {
  const l = props.layout;
  const set = (patch: Partial<Layout>) => props.onLayout({ ...l, ...patch });

  return (
    <div className="screen">
      <ErrorBox message={props.error} />
      <Section title="4 · Layout and sizing checks">
        <div className="grid3">
          <NumField label="Modules per string" value={l.modulesPerString} onChange={(v) => set({ modulesPerString: Math.max(1, Math.round(v)) })} step={1} />
          <NumField label="Strings (total)" value={l.totalStrings} onChange={(v) => set({ totalStrings: Math.max(1, Math.round(v)) })} step={1} />
          <NumField label="Inverters" value={l.inverterCount} onChange={(v) => set({ inverterCount: Math.max(1, Math.round(v)) })} step={1} />
        </div>
        <div className="grid2">
          <NumField label="Isc safety factor" value={props.iscSafetyFactor} onChange={props.onIscSafetyFactor} step={0.05} hint="1.0 = off (default). Set per local rules, e.g. 1.25." />
          <NumField label="Overload-loss warning threshold" suffix="%" value={props.overloadThresholdPct} onChange={props.onOverloadThresholdPct} step={0.5} hint="Of annual grid energy; default 3%." />
        </div>
        {props.designInfo ? <p className="hint">{props.designInfo}</p> : <Notice>Build a TMY (Site screen) to get design temperatures for the voltage checks.</Notice>}
        <CheckList checks={props.manualChecks} />
      </Section>

      <Section title="Search layouts">
        <p className="hint">
          Enumerates every modules-per-string / strings / inverter-count combination passing the blocking checks, keeps the
          20 closest to the target, simulates each, and ranks them. Results appear here; tick up to 3 to compare in Results.
        </p>
        <div className="grid3">
          <SelectField<SizingTargetKind>
            label="Target"
            value={props.targetKind}
            onChange={props.onTargetKind}
            options={[
              { value: 'kwp', label: 'Installed power (kWp)' },
              { value: 'kwhPerYear', label: 'Annual energy (kWh/year)' },
              { value: 'areaM2', label: 'Used area (m²)' },
            ]}
          />
          <NumField label="Target value" value={props.targetValue} onChange={props.onTargetValue} />
          <SelectField<CandidateSort>
            label="Sort simulated candidates by"
            value={props.sortBy}
            onChange={props.onSortBy}
            options={[
              { value: 'target', label: 'Closest to target' },
              { value: 'yield', label: 'Highest specific yield' },
              { value: 'clipping', label: 'Lowest clipping' },
            ]}
          />
        </div>
        <div className="row wrap">
          <button type="button" className="primary" disabled={props.searching || !props.hasFit} onClick={props.onSearch}>
            {props.searching ? 'Searching…' : 'Search & simulate best 20'}
          </button>
          {!props.hasFit ? <span className="hint">Fix the module datasheet (Equipment screen) first.</span> : null}
          {!props.hasTmy ? <span className="hint">Without a TMY only kWp/area targets can be pre-ranked; energy simulation needs weather.</span> : null}
        </div>
        {props.searchMessage ? <Notice>{props.searchMessage}</Notice> : null}
        {props.candidates.length > 0 ? (
          <div className="tablewrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Compare (max 3)</th><th>Modules/string</th><th>Strings</th><th>Inverters</th><th>kWp</th><th>Area m²</th>
                  <th>kWh/year</th><th>Specific yield</th><th>Clipping %</th><th>Checks</th>
                </tr>
              </thead>
              <tbody>
                {props.candidates.map((c) => (
                  <tr key={c.key}>
                    <td>
                      <input
                        type="checkbox"
                        checked={props.compareKeys.includes(c.key)}
                        onChange={() => props.onToggleCompare(c.key)}
                        aria-label={`Compare layout ${c.key}`}
                      />
                    </td>
                    <td>{c.layout.modulesPerString}</td>
                    <td>{c.layout.totalStrings}</td>
                    <td>{c.layout.inverterCount}</td>
                    <td>{fmt(c.kwp, 2)}</td>
                    <td>{fmt(c.areaM2, 1)}</td>
                    <td>{c.result ? fmt(c.result.annualGridKwh, 0) : '—'}</td>
                    <td>{c.result ? fmt(c.result.specificYieldKwhPerKwp, 0) : '—'}</td>
                    <td>{c.result ? fmt(c.result.overloadPctOfGrid, 2) : '—'}</td>
                    <td>
                      <details>
                        <summary>{c.checks.filter((x) => x.pass).length}/{c.checks.length} pass</summary>
                        <CheckList checks={c.checks} />
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>
    </div>
  );
}
