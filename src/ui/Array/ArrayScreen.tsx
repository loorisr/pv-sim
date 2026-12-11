import type { ArrayConfig, ExtraPlane, MountingType } from '../../types';
import { MOUNTING_UC } from '../../types';
import type { OrientationHook } from '../../app/useOrientation';
import { OrientationPanel } from './OrientationPanel';
import { ErrorBox, NumField, Section, SelectField } from '../fields';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pct = (v: number) => Math.round(v * 10000) / 100; // fraction -> % (2 dp)

export function ArrayScreen(props: {
  array: ArrayConfig;
  onChange: (a: ArrayConfig) => void;
  error: string | null;
  orientation: OrientationHook;
  canOptimise: boolean;
  currency: string;
}) {
  const a = props.array;
  const set = (patch: Partial<ArrayConfig>) => props.onChange({ ...a, ...patch });
  const extra = a.extraPlanes ?? [];
  const setPlane = (k: number, patch: Partial<ExtraPlane>) => set({ extraPlanes: extra.map((p, i) => (i === k ? { ...p, ...patch } : p)) });
  const addPlane = () =>
    set({
      extraPlanes: [
        ...extra,
        // Opposite side of a roof by default.
        { tiltDeg: a.tiltDeg, azimuthDeg: (a.azimuthDeg + 180) % 360, availableAreaM2: a.availableAreaM2, modulesPerString: 8, strings: 1 },
      ],
    });
  const setMounting = (mounting: MountingType) => set({ mounting, uc: MOUNTING_UC[mounting] });

  return (
    <div className="screen">
      <ErrorBox message={props.error} />
      <Section title="Array">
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
          <NumField label="Ground albedo" value={a.albedo} onChange={(v) => set({ albedo: v })} step={0.01} hint="Usual value 0.2." />
        </div>
      </Section>

      <Section title="Other orientations">
        <p className="hint">
          For arrays on several roof sides. Each orientation uses its own MPPT inputs; strings are set on the Sizing screen.
          Modules, mounting, losses and horizon are shared.
        </p>
        {extra.map((p, k) => (
          <div className="plane" key={k}>
            <div className="plane-head">
              <strong>Orientation {k + 2}</strong>
              <button type="button" className="small" onClick={() => set({ extraPlanes: extra.filter((_, i) => i !== k) })}>Remove</button>
            </div>
            <div className="grid3">
              <NumField label="Tilt" suffix="° from horizontal" value={p.tiltDeg} onChange={(v) => setPlane(k, { tiltDeg: v })} step={1} />
              <NumField label="Azimuth" suffix="° (90 = east, 270 = west)" value={p.azimuthDeg} onChange={(v) => setPlane(k, { azimuthDeg: v })} step={1} />
              <NumField label="Available area" suffix="m²" value={p.availableAreaM2} onChange={(v) => setPlane(k, { availableAreaM2: v })} />
            </div>
          </div>
        ))}
        <button type="button" onClick={addPlane}>Add an orientation</button>
      </Section>

      <OrientationPanel hook={props.orientation} canRun={props.canOptimise} currency={props.currency} />

      <Section title="Thermal model">
        <div className="grid2">
          <NumField label="Uc" suffix="W/m²K" value={a.uc} onChange={(v) => set({ uc: v })} hint="Heat-loss coefficient; set by mounting above, editable here." />
          <NumField label="Uv" suffix="W/m²K per m/s" value={a.uv} onChange={(v) => set({ uv: v })} hint="Wind sensitivity, default 0." />
        </div>
        <p className="hint">Cell temperature: Tc = Ta + 0.9·G·(1−η) / (Uc + Uv·wind), with G the effective irradiance and η from the one-diode model. A common new-project default is Uc 20, Uv 0; with measured wind, Uc 25 and Uv 1.2 are usual for free-standing arrays.</p>
      </Section>

      <Section title="Losses (all editable)">
        <div className="grid3">
          <NumField label="LID" suffix="% (p-type crystalline)" value={pct(a.lidLoss)} onChange={(v) => set({ lidLoss: v / 100 })} step={0.1} />
          <NumField label="Mismatch" suffix="%" value={pct(a.mismatchLoss)} onChange={(v) => set({ mismatchLoss: v / 100 })} step={0.1} />
          <NumField label="Module quality" suffix="%" value={pct(a.moduleQualityLoss)} onChange={(v) => set({ moduleQualityLoss: v / 100 })} step={0.1} hint="Rule of thumb: a quarter of the tolerance range. ±3% → 1.5; 0/+3% → −0.75 (a gain)." />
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
          <SelectField
            label="Incidence angle (IAM)"
            value={a.iamModel}
            onChange={(v) => set({ iamModel: v })}
            options={[
              { value: 'fresnelGlass', label: 'Fresnel, normal glass (default)' },
              { value: 'fresnelAr', label: 'Fresnel, anti-reflective glass' },
            ]}
          />
        </div>
        <p className="hint">Diffuse and ground-reflected light use the same law, integrated over all visible directions.</p>
      </Section>
    </div>
  );
}
