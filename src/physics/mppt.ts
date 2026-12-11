/**
 * Assignment of strings to MPPT inputs. Planes never share an input; strings
 * of a plane are spread as evenly as possible over the inputs it gets.
 */
export interface PlaneStrings {
  strings: number;
  modulesPerString: number;
}

export interface MpptInput {
  plane: number;
  strings: number;
}

/** Inputs given to each plane, or null when there are fewer inputs than planes. */
export function inputsPerPlane(planes: PlaneStrings[], totalInputs: number): number[] | null {
  const share = planes.map((p) => (p.strings > 0 ? 1 : 0)) as number[];
  let left = totalInputs - share.reduce((a, b) => a + b, 0);
  if (left < 0) return null;
  for (; left > 0; left--) {
    let best = -1;
    let bestLoad = 1; // an input with a single string cannot be relieved further
    planes.forEach((p, k) => {
      const load = share[k]! > 0 ? p.strings / share[k]! : 0;
      if (load > bestLoad) {
        bestLoad = load;
        best = k;
      }
    });
    if (best < 0) break;
    share[best]!++;
  }
  return share;
}

/** Highest number of parallel strings on one input of each plane. */
export function maxStringsPerInput(planes: PlaneStrings[], totalInputs: number): number[] | null {
  const share = inputsPerPlane(planes, totalInputs);
  return share && planes.map((p, k) => (share[k]! > 0 ? Math.ceil(p.strings / share[k]!) : 0));
}

/** Inputs of every inverter, balancing the module count between inverters. */
export function allocateMppt(planes: PlaneStrings[], inverterCount: number, mpptCount: number): MpptInput[][] | null {
  const share = inputsPerPlane(planes, inverterCount * mpptCount);
  if (!share) return null;
  const inputs: MpptInput[] = planes.flatMap((p, plane) =>
    Array.from({ length: share[plane]! }, (_, i) => ({
      plane,
      strings: Math.floor(p.strings / share[plane]!) + (i < p.strings % share[plane]! ? 1 : 0),
    })),
  );
  const weight = (x: MpptInput) => x.strings * planes[x.plane]!.modulesPerString;
  inputs.sort((a, b) => weight(b) - weight(a));
  const inverters: MpptInput[][] = Array.from({ length: inverterCount }, () => []);
  const load = Array<number>(inverterCount).fill(0);
  for (const x of inputs) {
    let best = -1;
    for (let k = 0; k < inverterCount; k++) {
      if (inverters[k]!.length < mpptCount && (best < 0 || load[k]! < load[best]!)) best = k;
    }
    inverters[best]!.push(x);
    load[best]! += weight(x);
  }
  return inverters;
}
