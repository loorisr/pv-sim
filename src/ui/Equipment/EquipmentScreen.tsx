import { useMemo } from 'react';
import { INVERTER_CATALOG, MODULE_CATALOG, catalogName, isMicroinverter } from '../../equipment/catalog';
import type { CatalogEntry } from '../../equipment/catalog';
import type { InverterDatasheet, ModuleDatasheet } from '../../types';
import { modulePnomWp } from '../../types';
import { calcparamsSingleDiode, diodeCurrentAtVoltage } from '../../physics/module';
import type { FitResult } from '../../physics/module';
import { ErrorBox, Notice, NumField, Section, SelectField, TextField, fmt } from '../fields';

function IvCurve({ fit, module }: { fit: FitResult | null; module: ModuleDatasheet }) {
  const curves = useMemo(() => {
    if (!fit) return null;
    const conditions = [
      { G: 1000, T: 25, label: '1000 W/m², 25 °C', color: '#2563eb' },
      { G: 200, T: 25, label: '200 W/m², 25 °C', color: '#d97706' },
      { G: 1000, T: 50, label: '1000 W/m², 50 °C', color: '#dc2626' },
    ];
    const W = 640;
    const H = 260;
    const padL = 44;
    const padB = 32;
    const padT = 12;
    const padR = 10;
    const vMax = module.vocV * 1.05;
    const iMax = module.iscA * 1.05;
    const x = (v: number) => padL + (v / vMax) * (W - padL - padR);
    const y = (i: number) => H - padB - (i / iMax) * (H - padT - padB);
    const paths = conditions.map((c) => {
      const p = calcparamsSingleDiode(fit.model, c.G, c.T);
      const pts: string[] = [];
      for (let k = 0; k <= 60; k++) {
        const v = (k / 60) * vMax;
        const i = Math.max(0, diodeCurrentAtVoltage(p, v));
        pts.push(`${k === 0 ? 'M' : 'L'}${x(v).toFixed(1)},${y(i).toFixed(1)}`);
      }
      return { ...c, path: pts.join(' ') };
    });
    return { W, H, padL, padB, padT, x, y, vMax, iMax, paths, conditions };
  }, [fit, module.vocV, module.iscA]);

  if (!curves) return <Notice>Fix the module datasheet to see I-V curves.</Notice>;
  const { W, H, padL, padB, padT, x, y, vMax, iMax, paths } = curves;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="ivsvg" role="img" aria-label="Module I-V curves">
        <line className="axis" x1={padL} y1={H - padB} x2={W - 10} y2={H - padB} />
        <line className="axis" x1={padL} y1={padT} x2={padL} y2={H - padB} />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <text x={x(vMax * f)} y={H - padB + 18} textAnchor="middle" fontSize="11">{Math.round(vMax * f)}</text>
            <text x={padL - 6} y={y(iMax * f) + 4} textAnchor="end" fontSize="11">{(iMax * f).toFixed(0)}</text>
          </g>
        ))}
        <text x={W / 2} y={H - 2} textAnchor="middle" fontSize="12">Voltage (V)</text>
        <text x={14} y={H / 2} textAnchor="middle" fontSize="12" transform={`rotate(-90 14 ${H / 2})`}>Current (A)</text>
        {paths.map((p) => (
          <path key={p.label} d={p.path} fill="none" stroke={p.color} strokeWidth="2" />
        ))}
      </svg>
      <div className="row wrap">
        {paths.map((p) => (
          <span key={p.label} className="legend"><span className="swatch" style={{ background: p.color }} />{p.label}</span>
        ))}
      </div>
    </div>
  );
}

function CatalogPicker<T extends { name: string }>(props: { label: string; catalog: CatalogEntry<T>[]; value: T; onPick: (item: T) => void }) {
  return (
    <SelectField
      label={props.label}
      value={catalogName(props.catalog, props.value)}
      onChange={(name) => {
        const entry = props.catalog.find((e) => e.item.name === name);
        if (entry) props.onPick({ ...entry.item });
      }}
      options={[{ value: '', label: 'Custom values' }, ...props.catalog.map((e) => ({ value: e.item.name, label: e.item.name, group: e.group }))]}
    />
  );
}

export function EquipmentScreen(props: {
  module: ModuleDatasheet;
  onModule: (m: ModuleDatasheet) => void;
  inverter: InverterDatasheet;
  onInverter: (i: InverterDatasheet) => void;
  /** Inverter chosen in the catalogue: the layout follows. */
  onPickInverter: (i: InverterDatasheet) => void;
  fit: FitResult | null;
  fitError: string | null;
}) {
  const m = props.module;
  const inv = props.inverter;
  const setM = (patch: Partial<ModuleDatasheet>) => props.onModule({ ...m, ...patch });
  const setI = (patch: Partial<InverterDatasheet>) => props.onInverter({ ...inv, ...patch });
  const pnom = modulePnomWp(m);
  const ff = (m.vmpV * m.impA) / (m.vocV * m.iscA);

  return (
    <div className="screen">
      <Section title="Module (datasheet values)">
        <CatalogPicker label="Choose a model" catalog={MODULE_CATALOG} value={m} onPick={props.onModule} />
        <TextField label="Module name" value={m.name} onChange={(v) => setM({ name: v })} />
        <div className="grid3">
          <NumField label="Isc" suffix="A at STC" value={m.iscA} onChange={(v) => setM({ iscA: v })} step={0.01} />
          <NumField label="Voc" suffix="V at STC" value={m.vocV} onChange={(v) => setM({ vocV: v })} step={0.1} />
          <NumField label="Imp" suffix="A at STC" value={m.impA} onChange={(v) => setM({ impA: v })} step={0.01} />
          <NumField label="Vmp" suffix="V at STC" value={m.vmpV} onChange={(v) => setM({ vmpV: v })} step={0.1} />
          <NumField label="Cells electrically in series" value={m.cellsInSeries} onChange={(v) => setM({ cellsInSeries: Math.round(v) })} step={1} hint="Half-cut 144-cell modules usually have 72 in series." />
          <SelectField
            label="Technology"
            value={m.technology}
            onChange={(v) => setM({ technology: v })}
            options={[
              { value: 'crystalline', label: 'Crystalline silicon' },
              { value: 'cdte', label: 'CdTe' },
              { value: 'cis', label: 'CIS / CIGS' },
              { value: 'aSi', label: 'Amorphous silicon' },
              ...(m.technology === 'thinFilm' ? [{ value: 'thinFilm' as const, label: 'Thin film (generic)' }] : []),
            ]}
          />
        </div>
        <div className="grid3">
          <NumField label="μIsc" suffix="%/K" value={m.muIscPctPerK} onChange={(v) => setM({ muIscPctPerK: v })} step={0.01} hint="Typically +0.05%/K." />
          <NumField label="μPmpp" suffix="%/K" value={m.muPmppPctPerK} onChange={(v) => setM({ muPmppPctPerK: v })} step={0.01} hint="Negative, typically −0.34%/K." />
          <NumField label="μVoc" suffix="%/K" value={m.muVocPctPerK} onChange={(v) => setM({ muVocPctPerK: v })} step={0.01} hint="Negative; used for the cold-Voc check." />
          <NumField label="Max system voltage" suffix="V" value={m.maxSystemVoltageV} onChange={(v) => setM({ maxSystemVoltageV: v })} />
          <NumField label="Width" suffix="m" value={m.widthM} onChange={(v) => setM({ widthM: v })} step={0.001} />
          <NumField label="Length" suffix="m" value={m.lengthM} onChange={(v) => setM({ lengthM: v })} step={0.001} />
        </div>
        <dl className="kv">
          <dt>Nameplate Pmpp (Vmp·Imp)</dt><dd>{fmt(pnom, 0)} Wp</dd>
          <dt>Fill factor</dt><dd>{fmt(ff * 100, 1)}% {m.vocV > 0 && m.vmpV / m.vocV > 0.86 ? '— Vmp/Voc above 86%: cannot be fitted' : ''}</dd>
          <dt>Module area</dt><dd>{fmt(m.widthM * m.lengthM, 2)} m²</dd>
        </dl>
        <ErrorBox message={props.fitError} />
        {props.fit ? (
          <div>
            <dl className="kv">
              <dt>Fitted Rs / Rsh(STC)</dt>
              <dd>{fmt(props.fit.model.rsOhm, 3)} Ω / {fmt(props.fit.model.rShRefOhm, 0)} Ω</dd>
              <dt>Diode γ (at 25 °C)</dt><dd>{fmt(props.fit.model.gammaRef, 3)}</dd>
              <dt>STC deviations (Isc / Voc / Pmpp)</dt>
              <dd>
                {fmt(props.fit.stcDeviations.isc * 100, 3)}% / {fmt(props.fit.stcDeviations.voc * 100, 3)}% / {fmt(props.fit.stcDeviations.pmpp * 100, 3)}%
              </dd>
              <dt>Relative efficiency at 200 W/m²</dt><dd>{fmt(props.fit.relEffAt200 * 100, 2)}% (low-light design point ≈ −3%)</dd>
              <dt>Fitted Pmpp temp. slope</dt><dd>{fmt(props.fit.pmppTempSlope * 100, 3)}%/K</dd>
            </dl>
            {props.fit.warnings.map((w, i) => <div className="warn" key={i}>{w}</div>)}
          </div>
        ) : null}
        <details>
          <summary>Manual Rs / Rsh overrides (if the fit fails)</summary>
          <div className="grid2">
            <NumField label="Rs override" suffix="Ω (0 = fitted)" value={m.overrideRsOhm ?? 0} onChange={(v) => setM({ overrideRsOhm: v > 0 ? v : undefined })} step={0.01} />
            <NumField label="Rsh(STC) override" suffix="Ω (0 = fitted)" value={m.overrideRshRefOhm ?? 0} onChange={(v) => setM({ overrideRshRefOhm: v > 0 ? v : undefined })} step={1} />
          </div>
          <p className="hint">Set a positive value to use it; 0 clears the override.</p>
        </details>
        <IvCurve fit={props.fit} module={m} />
      </Section>

      <Section title="Inverter (datasheet values)">
        <CatalogPicker label="Choose a model" catalog={INVERTER_CATALOG} value={inv} onPick={props.onPickInverter} />
        {isMicroinverter(inv) ? <Notice>Microinverter: one module per MPPT input, {inv.mpptCount} per inverter. Choosing one from the list rewires the same modules accordingly (Sizing screen).</Notice> : null}
        <TextField label="Inverter name" value={inv.name} onChange={(v) => setI({ name: v })} />
        <div className="grid3">
          <NumField label="Nominal AC power" suffix="W per inverter" value={inv.pacNomW} onChange={(v) => setI({ pacNomW: v })} />
          <NumField label="Maximum DC voltage" suffix="V" value={inv.maxDcVoltageV} onChange={(v) => setI({ maxDcVoltageV: v })} />
          <NumField label="MPPT minimum" suffix="V" value={inv.mpptMinV} onChange={(v) => setI({ mpptMinV: v })} />
          <NumField label="MPPT maximum" suffix="V" value={inv.mpptMaxV} onChange={(v) => setI({ mpptMaxV: v })} />
          <NumField label="Full-power voltage" suffix="V" value={inv.fullPowerVoltageV} onChange={(v) => setI({ fullPowerVoltageV: v })} hint="Minimum voltage for full nominal power." />
          <NumField label="MPPT count" value={inv.mpptCount} onChange={(v) => setI({ mpptCount: Math.max(1, Math.round(v)) })} step={1} />
          <NumField label="Max operating current / MPPT" suffix="A" value={inv.maxOperatingCurrentPerMpptA} onChange={(v) => setI({ maxOperatingCurrentPerMpptA: v })} step={0.5} />
          <NumField label="Max short-circuit current / MPPT" suffix="A" value={inv.maxShortCircuitCurrentPerMpptA} onChange={(v) => setI({ maxShortCircuitCurrentPerMpptA: v })} step={0.5} />
          <NumField label="Start-up (minimum) power" suffix="W per inverter" value={inv.minPowerW} onChange={(v) => setI({ minPowerW: v })} />
          <NumField label="η maximum" value={inv.etaMax} onChange={(v) => setI({ etaMax: v })} step={0.001} hint="Fraction, e.g. 0.982." />
          <NumField label="η Euro" value={inv.etaEuro} onChange={(v) => setI({ etaEuro: v })} step={0.001} hint="Euro-weighted average from the datasheet, fraction." />
        </div>
        <p className="hint">
          Efficiency curve: a power threshold plus resistive losses, peaking at ηmax at 60% load and averaging to ηEuro with the Euro weights. Inverter losses are reported
          by cause (minimum power, overload, minimum/maximum voltage, maximum current). Hourly data underestimates clipping.
        </p>
      </Section>
    </div>
  );
}
