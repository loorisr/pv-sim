/** Small SVG charts. Colours come from CSS roles (--c1, --c2); every chart has a hover tooltip. */
import { useState } from 'react';
import { fmt } from './fields';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Series {
  name: string;
  values: number[];
}

function niceStep(max: number): number {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

const colorOf = (i: number) => `var(--c${i + 1})`;

function Legend({ names, lines }: { names: string[]; lines?: boolean }) {
  if (names.length < 2) return null;
  return (
    <div className="legend-row">
      {names.map((n, i) => (
        <span key={n} className="legend">
          <span className={lines ? 'swatch line' : 'swatch'} style={{ background: colorOf(i) }} />
          {n}
        </span>
      ))}
    </div>
  );
}

const W = 760;
const H = 250;
const PAD = { l: 58, r: 10, t: 14, b: 26 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;

/** Monthly bars, grouped or stacked. */
export function MonthlyBars({ series, unit, digits = 0, label, stacked = false }: { series: Series[]; unit: string; digits?: number; label: string; stacked?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...(stacked ? MONTHS.map((_, i) => series.reduce((t, s) => t + (s.values[i] ?? 0), 0)) : series.flatMap((s) => s.values)), 1e-6);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const y = (v: number) => PAD.t + PH * (1 - v / top);
  const slot = PW / 12;
  const columns = stacked ? 1 : series.length;
  const bw = Math.min(stacked ? 34 : 24, (slot * 0.66) / columns - 2);
  const total = columns * bw + (columns - 1) * 2;
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <Legend names={series.map((s) => s.name)} />
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, k) => k * step).map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'axis' : 'gridline'} x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end">{v.toLocaleString('en-GB')}</text>
          </g>
        ))}
        {MONTHS.map((m, i) => {
          const x0 = PAD.l + slot * i + (slot - total) / 2;
          return (
            <g key={m} opacity={hover === null || hover === i ? 1 : 0.45}>
              {series.map((s, k) => {
                const v = s.values[i] ?? 0;
                const h = Math.max(0, y(0) - y(Math.max(0, v)));
                if (stacked) {
                  const below = series.slice(0, k).reduce((t, q) => t + Math.max(0, q.values[i] ?? 0), 0);
                  // 2 px of surface between segments.
                  return <rect key={s.name} fill={colorOf(k)} x={x0} y={y(below + Math.max(0, v))} width={bw} height={Math.max(0, h - (k > 0 ? 2 : 0))} rx={Math.min(2, h / 2)} />;
                }
                const x = x0 + k * (bw + 2);
                const r = Math.min(4, h, bw / 2);
                return (
                  <path
                    key={s.name}
                    fill={colorOf(k)}
                    d={`M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z`}
                  />
                );
              })}
              <text x={PAD.l + slot * (i + 0.5)} y={H - 8} textAnchor="middle"><tspan className="wide">{m}</tspan><tspan className="narrow">{m[0]}</tspan></text>
              <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={PH + PAD.b} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hover !== null ? (
        <div className={`tooltip${hover > 7 ? ' flip' : ''}`} style={{ left: `${((PAD.l + slot * (hover + 0.5)) / W) * 100}%` }}>
          <strong>{MONTHS[hover]}</strong>
          {series.map((s, k) => (
            <div key={s.name}>
              <span className="swatch" style={{ background: colorOf(k) }} /> {series.length > 1 ? `${s.name}: ` : ''}
              {fmt(s.values[hover] ?? 0, digits)} {unit}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Empirical CDFs of daily values, as step lines. */
export function CdfChart({ series, unit, label }: { series: Series[]; unit: string; label: string }) {
  const [hx, setHx] = useState<number | null>(null);
  const sorted = series.map((s) => [...s.values].sort((a, b) => a - b));
  const all = sorted.flat();
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const x = (v: number) => PAD.l + ((v - min) / span) * PW;
  const y = (p: number) => PAD.t + PH * (1 - p);
  const cdf = (xs: number[], v: number) => xs.filter((q) => q <= v).length / xs.length;
  const path = (xs: number[]) =>
    `M${x(min)},${y(0)}` + xs.map((v, i) => `H${x(v).toFixed(1)}V${y((i + 1) / xs.length).toFixed(1)}`).join('') + `H${x(max)}`;
  return (
    <div className="chart" onMouseLeave={() => setHx(null)}>
      <Legend names={series.map((s) => s.name)} lines />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHx(px >= PAD.l && px <= W - PAD.r ? min + ((px - PAD.l) / PW) * span : null);
        }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((p) => (
          <g key={p}>
            <line className={p === 0 ? 'axis' : 'gridline'} x1={PAD.l} x2={W - PAD.r} y1={y(p)} y2={y(p)} />
            <text x={PAD.l - 8} y={y(p) + 4} textAnchor="end">{p * 100}%</text>
            <text x={x(min + p * span)} y={H - 8} textAnchor={p === 0 ? 'start' : p === 1 ? 'end' : 'middle'}>
              {fmt(min + p * span, 1)}{p === 1 ? ` ${unit}` : ''}
            </text>
          </g>
        ))}
        {sorted.map((xs, i) => <path key={i} d={path(xs)} fill="none" stroke={colorOf(i)} strokeWidth="2" strokeLinejoin="round" />)}
        {hx !== null ? <line className="crosshair" x1={x(hx)} x2={x(hx)} y1={PAD.t} y2={PAD.t + PH} /> : null}
      </svg>
      {hx !== null ? (
        <div className={`tooltip${hx > min + span * 0.65 ? ' flip' : ''}`} style={{ left: `${(x(hx) / W) * 100}%` }}>
          <strong>≤ {fmt(hx, 1)} {unit}</strong>
          {series.map((s, i) => (
            <div key={s.name}>
              <span className="swatch" style={{ background: colorOf(i) }} /> {s.name}: {fmt(cdf(sorted[i]!, hx) * 100, 0)}% of days
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Lines over consecutive integers starting at 0 (years). */
export function LineChart({ series, unit, xLabel, label }: { series: Series[]; unit: string; xLabel: string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(...series.map((s) => s.values.length));
  const all = series.flatMap((s) => s.values);
  const hi = Math.max(...all, 0);
  const lo = Math.min(...all, 0);
  const step = niceStep(Math.max(hi - lo, 1e-6));
  const top = Math.ceil(hi / step) * step;
  const bottom = Math.floor(lo / step) * step;
  const y = (v: number) => PAD.t + (PH * (top - v)) / (top - bottom || 1);
  const x = (i: number) => PAD.l + (PW * i) / Math.max(1, n - 1);
  const every = Math.ceil(n / 11);
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <Legend names={series.map((s) => s.name)} lines />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((((e.clientX - r.left) / r.width) * W - PAD.l) / PW) * (n - 1));
          setHover(i >= 0 && i < n ? i : null);
        }}
      >
        {Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, k) => bottom + k * step).map((v) => (
          <g key={v}>
            <line className={Math.abs(v) < step / 2 ? 'axis' : 'gridline'} x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end">{step >= 1000 ? `${Math.round(v / 100) / 10}k` : Math.round(v).toLocaleString('en-GB')}</text>
          </g>
        ))}
        {Array.from({ length: n }, (_, i) => i).filter((i) => i % every === 0).map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{i}</text>
        ))}
        {series.map((s, k) => (
          <path key={s.name} d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')} fill="none" stroke={colorOf(k)} strokeWidth="2" strokeLinejoin="round" />
        ))}
        {hover !== null ? <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + PH} /> : null}
        {hover !== null ? series.map((s, k) => <circle key={s.name} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r="4" fill={colorOf(k)} stroke="var(--panel)" strokeWidth="2" />) : null}
      </svg>
      {hover !== null ? (
        <div className={`tooltip${hover > n * 0.65 ? ' flip' : ''}`} style={{ left: `${(x(hover) / W) * 100}%` }}>
          <strong>{xLabel} {hover}</strong>
          {series.map((s, k) => (
            <div key={s.name}>
              <span className="swatch" style={{ background: colorOf(k) }} /> {series.length > 1 ? `${s.name}: ` : ''}
              {fmt(s.values[hover] ?? 0, 0)} {unit}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
