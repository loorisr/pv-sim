import { useState } from 'react';
import type { Objective, OrientationHook, OrientationSearch } from '../../app/useOrientation';
import type { Freedom, OrientationResult } from '../../optimise/orientation';
import { ErrorBox, Notice, Section, SelectField, fmt, fmtInt } from '../fields';

const CELL = { w: 56, h: 30 };

/** Value of each tilt/azimuth pair, as a share of the best one. */
function OrientationMap({ result, current, unit }: { result: OrientationResult; current: { tiltDeg: number; azimuthDeg: number }; unit: (v: number) => string }) {
  const [hover, setHover] = useState<[number, number] | null>(null);
  const { tilts, azimuths, grid, best } = result;
  const left = 74;
  const top = 24;
  const W = left + azimuths.length * CELL.w + 4;
  const H = top + tilts.length * CELL.h + 4;
  const share = (v: number) => (best.value > 0 ? v / best.value : 0);
  const min = Math.min(...grid.flat().map(share));
  const depth = (v: number) => Math.max(0, Math.min(1, (share(v) - min) / Math.max(1e-9, 1 - min)));
  const nearest = (xs: number[], x: number, circular: boolean) => {
    const d = (a: number) => (circular ? Math.abs(((a - x + 540) % 360) - 180) : Math.abs(a - x));
    return xs.reduce((b, a, i) => (d(a) < d(xs[b]!) ? i : b), 0);
  };
  const mark: [number, number] = [nearest(tilts, current.tiltDeg, false), nearest(azimuths, current.azimuthDeg, true)];
  return (
    <div className="chart heat" onMouseLeave={() => setHover(null)}>
      <div className="tablewrap">
        <svg viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: W, minWidth: Math.min(W, 640) }} role="img" aria-label="Result of each tilt and azimuth, percent of the best">
          <text x={left - 8} y={15} textAnchor="end">Tilt \ Az.</text>
          {azimuths.map((a, j) => <text key={a} x={left + (j + 0.5) * CELL.w} y={15} textAnchor="middle">{a}°</text>)}
          {tilts.map((t, i) => (
            <g key={t}>
              <text x={left - 8} y={top + (i + 0.5) * CELL.h + 4} textAnchor="end">{t}°</text>
              {azimuths.map((a, j) => {
                const v = grid[i]![j]!;
                const k = depth(v);
                return (
                  <g key={a} onMouseEnter={() => setHover([i, j])}>
                    <rect
                      x={left + j * CELL.w + 1} y={top + i * CELL.h + 1} width={CELL.w - 2} height={CELL.h - 2} rx="3"
                      style={{ fill: `color-mix(in oklab, var(--c1) ${Math.round(8 + 92 * k)}%, var(--panel))` }}
                      className={mark[0] === i && mark[1] === j ? 'current' : undefined}
                    />
                    <text x={left + (j + 0.5) * CELL.w} y={top + (i + 0.5) * CELL.h + 4} textAnchor="middle" style={{ fill: k > 0.9 ? '#fff' : 'var(--ink)' }}>
                      {fmt(share(v) * 100, 0)}
                    </text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      </div>
      <p className="hint">
        {hover
          ? `Tilt ${tilts[hover[0]]}°, azimuth ${azimuths[hover[1]]}°: ${unit(grid[hover[0]]![hover[1]]!)} (${fmt(share(grid[hover[0]]![hover[1]]!) * 100, 1)}% of the best)`
          : 'Percent of the best. The outlined cell is the closest to the current orientation.'}
      </p>
    </div>
  );
}

export function OrientationPanel({ hook, canRun, currency }: { hook: OrientationHook; canRun: boolean; currency: string }) {
  const { search, setSearch, found, progress } = hook;
  const set = (patch: Partial<OrientationSearch>) => setSearch({ ...search, ...patch });
  const running = progress !== null;
  const r = found?.result;
  const unit = (v: number) => (found?.search.objective === 'saving' ? `${fmtInt(v)} ${currency}/year` : `${fmtInt(v)} kWh/year`);
  const gain = r && r.current.value > 0 ? (r.best.value / r.current.value - 1) * 100 : 0;
  const already = r && hook.currentAngles?.tiltDeg === r.best.tiltDeg && hook.currentAngles.azimuthDeg === r.best.azimuthDeg;
  return (
    <Section title="Best tilt and azimuth">
      <p className="hint">
        Simulates the whole system, as laid out on the Sizing screen, for many orientations, with its horizon and inverter limits.
        On a flat roof, a steep tilt also needs wider rows: shading between rows is not modelled.
      </p>
      <div className="grid3">
        {hook.planes > 1 ? (
          <SelectField label="Orientation to optimise" value={String(search.plane)} onChange={(v) => set({ plane: Number(v) })}
            options={Array.from({ length: hook.planes }, (_, k) => ({ value: String(k), label: `Orientation ${k + 1}` }))} />
        ) : null}
        <SelectField<Freedom> label="Vary" value={search.free} onChange={(free) => set({ free })}
          options={[{ value: 'both', label: 'Tilt and azimuth' }, { value: 'tilt', label: 'Tilt only' }, { value: 'azimuth', label: 'Azimuth only' }]} />
        <SelectField<Objective> label="Maximise" value={search.objective} onChange={(objective) => set({ objective })}
          options={[{ value: 'energy', label: 'Energy per year' }, { value: 'saving', label: 'Gain on the electricity bill' }]}
          hint={search.objective === 'saving' ? 'With the consumption, battery and prices of the Self-use screen.' : undefined} />
      </div>
      <ErrorBox message={hook.error} />
      {!canRun ? <Notice>Build a TMY for this site first (Site screen).</Notice> : null}
      <div className="row wrap">
        <button type="button" className="primary" disabled={running || !canRun} onClick={() => void hook.run()}>{running ? 'Searching…' : 'Find the best orientation'}</button>
        {running ? <><progress value={progress} max={1} /><button type="button" className="small" onClick={hook.cancel}>Cancel</button></> : null}
      </div>
      {hook.outdated && !running ? <div className="warn">Inputs changed since the last search. Run it again.</div> : null}
      {r && !running ? (
        <>
          <div className="tiles">
            <div className="tile hero"><span>Best orientation</span><strong>{r.best.tiltDeg}° / {r.best.azimuthDeg}°</strong><em>tilt / azimuth</em></div>
            <div className="tile"><span>Result</span><strong>{unit(r.best.value).split(' ')[0]}</strong><em>{unit(r.best.value).split(' ').slice(1).join(' ')}</em></div>
            <div className="tile"><span>Compared with {r.current.tiltDeg}° / {r.current.azimuthDeg}°</span><strong>+{fmt(gain, 1)}%</strong><em>{unit(r.current.value)} before</em></div>
          </div>
          <div className="row">
            <button type="button" disabled={already} onClick={hook.apply}>{already ? 'Applied' : 'Use this orientation'}</button>
          </div>
          <OrientationMap result={r} current={hook.currentAngles ?? r.current} unit={unit} />
        </>
      ) : null}
    </Section>
  );
}
