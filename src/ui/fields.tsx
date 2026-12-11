import { useState } from 'react';
import type { ReactNode } from 'react';

export function NumField(props: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  hint?: string;
  suffix?: string;
}) {
  // Local text while typing, so clearing the field or typing "-" does not snap to 0.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field">
      <span>
        {props.label}
        {props.suffix ? <em className="suffix"> {props.suffix}</em> : null}
      </span>
      <input
        type="number"
        value={draft ?? (Number.isFinite(props.value) ? props.value : '')}
        step={props.step ?? 'any'}
        min={props.min}
        onChange={(e) => {
          const v = e.target.valueAsNumber;
          setDraft(e.target.value);
          if (Number.isFinite(v)) props.onChange(v);
        }}
        onBlur={() => setDraft(null)}
      />
      {props.hint ? <small>{props.hint}</small> : null}
    </label>
  );
}

export function TextField(props: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input type="text" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
      {props.hint ? <small>{props.hint}</small> : null}
    </label>
  );
}

export function SelectField<T extends string>(props: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  /** Options of the same group must be contiguous. */
  options: { value: T; label: string; group?: string }[];
  hint?: string;
}) {
  const option = (o: { value: T; label: string }) => (
    <option key={o.value} value={o.value}>
      {o.label}
    </option>
  );
  const groups = [...new Set(props.options.map((o) => o.group))];
  return (
    <label className="field">
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {groups.map((g) => {
          const items = props.options.filter((o) => o.group === g).map(option);
          return g ? <optgroup key={g} label={g}>{items}</optgroup> : items;
        })}
      </select>
      {props.hint ? <small>{props.hint}</small> : null}
    </label>
  );
}

export function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h2>{props.title}</h2>
      {props.children}
    </section>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="error" role="alert">{message}</div>;
}

export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice">{children}</div>;
}

export const fmt = (v: number, digits = 1): string =>
  v.toLocaleString('en-GB', { maximumFractionDigits: digits, minimumFractionDigits: digits });

export const fmtInt = (v: number): string => Math.round(v).toLocaleString('en-GB');
