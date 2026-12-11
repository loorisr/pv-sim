/** Best tilt and azimuth: a coarse grid (kept for display), then a pattern search down to 1°. */
export type Freedom = 'both' | 'tilt' | 'azimuth';

export interface OrientationPoint {
  tiltDeg: number;
  azimuthDeg: number;
  value: number;
}

export interface OrientationResult {
  current: OrientationPoint;
  best: OrientationPoint;
  /** Grid rows/columns, for the map; value lookup through `grid`. */
  tilts: number[];
  azimuths: number[];
  /** value[tilt index][azimuth index] */
  grid: number[][];
}

const wrap = (az: number) => ((az % 360) + 360) % 360;
const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

export function orientationGrid(latDeg: number, start: { tiltDeg: number; azimuthDeg: number }, free: Freedom): { tilts: number[]; azimuths: number[] } {
  const facing = latDeg >= 0 ? 180 : 0;
  // Near the equator the sun passes on both sides: look all around.
  const span = Math.abs(latDeg) < 25 ? range(-180, 160, 20) : range(-120, 120, 20);
  return {
    tilts: free === 'azimuth' ? [start.tiltDeg] : range(0, 90, free === 'tilt' ? 5 : 10),
    azimuths: free === 'tilt' ? [start.azimuthDeg] : span.map((d) => wrap(facing + d)),
  };
}

export async function optimiseOrientation(opts: {
  latDeg: number;
  start: { tiltDeg: number; azimuthDeg: number };
  free: Freedom;
  evaluate: (tiltDeg: number, azimuthDeg: number) => Promise<number>;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<OrientationResult> {
  const { start, free } = opts;
  const { tilts, azimuths } = orientationGrid(opts.latDeg, start, free);
  const memo = new Map<string, number>();
  let done = 0;
  const flat = tilts.includes(0) ? azimuths.length - 1 : 0; // azimuth is irrelevant when flat
  const expected = tilts.length * azimuths.length - flat + 13;
  const at = async (tiltDeg: number, azimuthDeg: number): Promise<OrientationPoint> => {
    const az = wrap(azimuthDeg);
    const key = tiltDeg === 0 ? 'flat' : `${tiltDeg}/${az}`;
    let value = memo.get(key);
    if (value === undefined) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      value = await opts.evaluate(tiltDeg, az);
      memo.set(key, value);
      opts.onProgress?.(++done, Math.max(done, expected));
    }
    return { tiltDeg, azimuthDeg: az, value };
  };

  const current = await at(start.tiltDeg, start.azimuthDeg);
  let best = current;
  const grid: number[][] = [];
  for (const t of tilts) {
    const row: number[] = [];
    for (const a of azimuths) {
      const p = await at(t, a);
      row.push(p.value);
      if (p.value > best.value) best = p;
    }
    grid.push(row);
  }
  for (const step of [5, 2, 1]) {
    for (let moved = true; moved; ) {
      moved = false;
      const moves: [number, number][] = [];
      if (free !== 'azimuth') moves.push([step, 0], [-step, 0]);
      if (free !== 'tilt') moves.push([0, step], [0, -step]);
      for (const [dt, da] of moves) {
        const t = best.tiltDeg + dt;
        if (t < 0 || t > 90) continue;
        const p = await at(t, best.azimuthDeg + da);
        if (p.value > best.value) {
          best = p;
          moved = true;
          break;
        }
      }
    }
  }
  return { current, best, tilts, azimuths, grid };
}
