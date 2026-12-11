import type { ArrayConfig, MountingType } from '../../types';
import { MOUNTING_UC } from '../../types';
import { ErrorBox, NumField, Section, SelectField } from '../fields';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pct = (v: number) => Math.round(v * 10000) / 100; // fraction -> % (2 dp)

export function ArrayScreen(props: {
  array: ArrayConfig;
  onChange: (a: ArrayConfig) => void;
  error: string | null;
}) {
  const a = props.array;
  const set = (patch: Partial<ArrayConfig>) => props.onChange({ ...a, ...patch });
  const setMounting = (mounting: MountingType) => set({ mounting, uc: MOUNTING_UC[mounting] });

  return (
    <div className="screen">
      <ErrorBox message={props.error} />
      <Section title="2 · Array">
        <div className="grid3">
          <NumField label="Tilt" suffix="° from horizontal" value={a.tiltDeg} onChange={(v) => set({ tiltDeg: v })} step={1} />
          <NumField label="Azimuth" suffix="° (180 = south-facing N hemisphere)" value={a.azimuthDeg} onChange={(v) => set({ azimuthDeg: v })} step={1} />
          <NumField label="Available area" suffix="m²" value={a.availableAreaM2} onChange={(v) => set({ availableAreaM2: v })} />
        </div>
        <div className="grid3">
          <SelectField<MountingType>
            label="Mounting"
            value={a.mounting}
            onChange={setMounting}
            options={[
              { value: 'freestanding', label: 'Free-standing (Uc 29)' },
              { value: 'partlyVentilated', label: 'Partly ventilated (Uc 20)' },
              { value: 'insulatedBack', label: 'Insulated back (Uc 15)' },
            ]}
          />
          <SelectField
            label="Diffuse transposition"
            value={a.transposition}
            onChange={(v) => set({ transposition: v })}
            options={[
              { value: 'perez', label: 'Perez (default)' },
              { value: 'hay', label: 'Hay–Davies' },
              { value: 'isotropic', label: 'Isotropic' },
            ]}
          />
          <NumField label="Ground albedo" value={a.albedo} onChange={(v) => set({ albedo: v })} step={0.01} hint="Default 0.2 (grass)" />
        </div>
      </Section>

      <Section title="Thermal model">
        <div className="grid2">
          <NumField label="Uc" suffix="W/m²K" value={a.uc} onChange={(v) => set({ uc: v })} hint="Heat-loss coefficient; set by mounting above, editable here." />
          <NumField label="Uv" suffix="W/m²K per m/s" value={a.uv} onChange={(v) => set({ uv: v })} hint="Wind sensitivity, default 0." />
        </div>
        <p className="hint">Cell temperature: Tc = Ta + 0.9·G·(1−eff) / (Uc + Uv·wind).</p>
      </Section>

      <Section title="Losses (all editable)">
        <div className="grid3">
          <NumField label="LID" suffix="%" value={pct(a.lidLoss)} onChange={(v) => set({ lidLoss: v / 100 })} step={0.1} />
          <NumField label="Mismatch" suffix="%" value={pct(a.mismatchLoss)} onChange={(v) => set({ mismatchLoss: v / 100 })} step={0.1} />
          <NumField label="Module quality" suffix="%" value={pct(a.moduleQualityLoss)} onChange={(v) => set({ moduleQualityLoss: v / 100 })} step={0.1} hint="Positive = loss vs nameplate." />
          <NumField label="DC wiring at STC" suffix="%" value={pct(a.dcWiringLossAtStc)} onChange={(v) => set({ dcWiringLossAtStc: v / 100 })} step={0.1} />
          <NumField label="AC wiring" suffix="%" value={pct(a.acWiringLoss)} onChange={(v) => set({ acWiringLoss: v / 100 })} step={0.1} />
          <NumField label="Availability factor" suffix="%" value={pct(a.availability)} onChange={(v) => set({ availability: v / 100 })} step={0.1} hint="Downtime / curtailment allowance." />
        </div>
        <div className="field">
          <span>Monthly soiling loss % (default 3% flat)</span>
          <div className="month-grid">
            {MONTHS.map((m, i) => (
              <label key={m} className="field inline">
                <span>{m}</span>
                <input
                  type="number"
                  step="0.1"
                  value={pct(a.soilingMonthly[i] ?? 0)}
                  onChange={(e) => {
                    const next = [...a.soilingMonthly];
                    next[i] = (e.target.valueAsNumber || 0) / 100;
                    set({ soilingMonthly: next });
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Optical model">
        <div className="grid3">
          <NumField label="Beam IAM b0 (ASHRAE)" value={a.iamBeamB0} onChange={(v) => set({ iamBeamB0: v })} step={0.005} hint="0.05 typical for PV glass." />
          <NumField label="Diffuse IAM factor" value={a.iamDiffuse} onChange={(v) => set({ iamDiffuse: v })} step={0.01} hint="Constant factor, default 0.95." />
          <NumField label="Albedo IAM factor" value={a.iamAlbedo} onChange={(v) => set({ iamAlbedo: v })} step={0.01} hint="Constant factor, default 0.90." />
        </div>
      </Section>
    </div>
  );
}
