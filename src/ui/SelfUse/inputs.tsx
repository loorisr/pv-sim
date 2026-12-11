/** Inputs of the self-use screen: consumption, battery, costs. */
import { useRef, useState } from 'react';
import type { BatteryConfig, EconomicsConfig, SelfUseConfig } from '../../types';
import { BATTERY_CATALOG } from '../../equipment/catalog';
import { parseLoadCsv } from '../../energy/load';
import { ErrorBox, NumField, Section, SelectField, TextField, fmtInt } from '../fields';

/** Fraction edited in percent. */
function PctField({ value, onChange, ...rest }: { label: string; value: number; onChange: (v: number) => void; hint?: string; suffix?: string; max?: number }) {
  return <NumField {...rest} suffix={rest.suffix ?? '%'} value={Math.round(value * 10000) / 100} onChange={(v) => onChange(Math.min(v, rest.max ?? Infinity) / 100)} step={0.1} />;
}

function PosField({ onChange, ...rest }: { label: string; value: number; onChange: (v: number) => void; hint?: string; suffix?: string; step?: number }) {
  return <NumField {...rest} min={0} onChange={(v) => onChange(Math.max(0, v))} />;
}

interface Props {
  value: SelfUseConfig;
  onChange: (v: SelfUseConfig) => void;
}

export function ConsumptionPanel({ value: u, onChange, loadKwh }: Props & { loadKwh: number | null }) {
  const set = (patch: Partial<SelfUseConfig>) => onChange({ ...u, ...patch });
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const importFile = async (file: File) => {
    setError(null);
    setNote(null);
    try {
      const parsed = parseLoadCsv(await file.text(), u.timeZone);
      set({ profile: 'file', loadUtcW: parsed.loadUtcW, loadFileName: file.name });
      setNote(parsed.notes.join(' '));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  const isFile = u.profile === 'file';
  return (
    <Section title="Consumption">
      <div className="grid3">
        <SelectField<SelfUseConfig['profile']> label="Profile" value={u.profile} onChange={(profile) => set({ profile })}
          options={[
            { value: 'household', label: 'Household (generic)' },
            { value: 'daytime', label: 'Office hours' },
            { value: 'flat', label: 'Constant' },
            ...(u.loadUtcW ? [{ value: 'file' as const, label: `Measured: ${u.loadFileName ?? 'file'}` }] : []),
          ]} />
        {isFile ? null : <PosField label="Consumption without heating" suffix="kWh/year" value={u.annualKwh} onChange={(v) => set({ annualKwh: v })} step={100} />}
        {isFile ? null : <PosField label="Electric heating" suffix="kWh/year" value={u.heatingKwh} onChange={(v) => set({ heatingKwh: v })} step={100} hint="Spread over the hours below 15 °C." />}
        <SelectField label="Time zone" value={u.timeZone} onChange={(timeZone) => set({ timeZone })} options={[...new Set([u.timeZone, ...zones])].map((z) => ({ value: z, label: z }))} />
      </div>
      <ErrorBox message={error} />
      <div className="row wrap">
        <button type="button" onClick={() => fileRef.current?.click()}>Import a measured load curve (CSV)…</button>
        {loadKwh !== null ? <span className="hint">Consumption used: {fmtInt(loadKwh)} kWh/year</span> : null}
        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importFile(f);
          e.target.value = '';
        }} />
      </div>
      <p className="hint">
        {note ?? 'A year of hourly or half-hourly values, such as the Enedis export; it stays in this browser. The generic profiles are rough: a measured curve gives a much better self-consumption estimate.'}
      </p>
    </Section>
  );
}

export function BatteryPanel({ value: u, onChange }: Props) {
  const b = u.battery;
  const set = (patch: Partial<BatteryConfig>) => onChange({ ...u, battery: { ...b, ...patch } });
  return (
    <Section title="Battery">
      <div className="grid3">
        <SelectField
          label="Battery preset (Mon Kit Solaire)"
          value=""
          onChange={(name) => {
            const entry = BATTERY_CATALOG.find((e) => e.item.name === name);
            if (entry) {
              const { name: _preset, ...preset } = entry.item;
              set({ ...preset });
            }
          }}
          options={[{ value: '', label: 'Custom values' }, ...BATTERY_CATALOG.map((e) => ({ value: e.item.name, label: e.item.name, group: e.group }))]}
        />
      </div>
      <div className="grid3">
        <PosField label="Capacity" suffix="kWh, 0 = none" value={b.capacityKwh} onChange={(v) => set({ capacityKwh: v })} step={0.5} />
        <PosField label="Charge / discharge power" suffix="kW" value={b.powerKw} onChange={(v) => set({ powerKw: v })} step={0.5} />
        <PosField label="Life" suffix="years" value={b.lifeYears} onChange={(v) => set({ lifeYears: v })} step={1} hint="Then replaced at the same price." />
      </div>
      <details>
        <summary>Charge limits and losses</summary>
        <div className="grid3">
          <PctField label="Lowest charge" value={b.minSoc} max={100} onChange={(v) => set({ minSoc: Math.max(0, v) })} />
          <PctField label="Highest charge" value={b.maxSoc} max={100} onChange={(v) => set({ maxSoc: Math.max(0, v) })} />
          <PctField label="Capacity loss per year" value={b.fadePerYear} max={100} onChange={(v) => set({ fadePerYear: Math.max(0, v) })} />
          <PctField label="Charging efficiency" value={b.chargeEff} max={100} onChange={(v) => set({ chargeEff: Math.max(0.01, v) })} />
          <PctField label="Discharging efficiency" value={b.dischargeEff} max={100} onChange={(v) => set({ dischargeEff: Math.max(0.01, v) })} />
        </div>
      </details>
      <p className="hint">Charges only from the solar surplus and supplies only the consumption, never the grid. Presets use the maximum power (dedicated socket); set 0.8 kW for a standard shared socket.</p>
    </Section>
  );
}

export function CostsPanel({ value: u, onChange }: Props) {
  const e = u.economics;
  const set = (patch: Partial<EconomicsConfig>) => onChange({ ...u, economics: { ...e, ...patch } });
  const c = e.currency;
  const hour = (v: number) => Math.max(0, Math.min(23, Math.round(v)));
  return (
    <Section title="Costs and prices">
      <div className="grid3">
        <PosField label="Solar installation" suffix={`${c}/kWp, taxes included`} value={e.pvCostPerKwp} onChange={(v) => set({ pvCostPerKwp: v })} step={50} />
        <PosField label="Battery" suffix={`${c}/kWh, installed`} value={e.batteryCostPerKwh} onChange={(v) => set({ batteryCostPerKwh: v })} step={50} />
        <PosField label="Grant" suffix={c} value={e.grant} onChange={(v) => set({ grant: v })} step={100} />
        <SelectField<EconomicsConfig['tariff']> label="Purchase tariff" value={e.tariff} onChange={(tariff) => set({ tariff })}
          options={[{ value: 'flat', label: 'Single price' }, { value: 'peakOffPeak', label: 'Peak / off-peak' }]} />
        <PosField label={e.tariff === 'flat' ? 'Purchase price' : 'Peak price'} suffix={`${c}/kWh`} value={e.buyPrice} onChange={(v) => set({ buyPrice: v })} step={0.01} />
        <PosField label="Sale price of the surplus" suffix={`${c}/kWh`} value={e.exportPrice} onChange={(v) => set({ exportPrice: v })} step={0.001} />
        {e.tariff === 'peakOffPeak' ? (
          <>
            <PosField label="Off-peak price" suffix={`${c}/kWh`} value={e.offPeakPrice} onChange={(v) => set({ offPeakPrice: v })} step={0.01} />
            <NumField label="Off-peak from" suffix="hour (0–23)" value={e.offPeakStart} onChange={(v) => set({ offPeakStart: hour(v) })} step={1} />
            <NumField label="Off-peak until" suffix="hour (0–23)" value={e.offPeakEnd} onChange={(v) => set({ offPeakEnd: hour(v) })} step={1} />
          </>
        ) : null}
      </div>
      <details>
        <summary>Running costs, growth and discount rates</summary>
        <div className="grid3">
          <NumField label="Period analysed" suffix="years" value={e.years} min={1} onChange={(v) => set({ years: Math.max(1, Math.min(50, Math.round(v))) })} step={1} />
          <PctField label="Discount rate" value={e.discountRate} onChange={(v) => set({ discountRate: Math.max(-0.5, v) })} />
          <PctField label="Purchase price growth" suffix="%/year" value={e.buyPriceGrowth} onChange={(v) => set({ buyPriceGrowth: v })} />
          <PctField label="Sale price growth" suffix="%/year" value={e.exportPriceGrowth} onChange={(v) => set({ exportPriceGrowth: v })} />
          <PosField label="Running costs" suffix={`${c}/kWp/year`} value={e.runningCostPerKwp} onChange={(v) => set({ runningCostPerKwp: v })} step={1} />
          <PctField label="Inflation of the costs" suffix="%/year" value={e.inflation} onChange={(v) => set({ inflation: v })} />
          <PosField label="Inverter replacement" suffix={`${c}/kW`} value={e.inverterCostPerKw} onChange={(v) => set({ inverterCostPerKw: v })} step={10} />
          <PosField label="Inverter life" suffix="years, 0 = never replaced" value={e.inverterLifeYears} onChange={(v) => set({ inverterLifeYears: v })} step={1} />
          <PctField label="Module ageing" suffix="%/year" value={e.degradation} onChange={(v) => set({ degradation: Math.max(0, v) })} />
          <TextField label="Currency" value={e.currency} onChange={(v) => set({ currency: v })} />
        </div>
      </details>
      <p className="hint">
        Defaults are for a French home at the end of 2026: surplus bought at 0.011 {c}/kWh, no grant. Installation prices vary widely:
        enter your own quotes. No loan and no income tax.
      </p>
    </Section>
  );
}
