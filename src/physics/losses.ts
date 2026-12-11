/**
 * Array and AC losses.
 * Multiplicative DC-side factors (module quality, LID, mismatch) are applied
 * sequentially in simulate/run.ts so each loss telescopes in the energy balance.
 * DC wiring is resistive: loss = I²R with R fixed by the loss fraction at the
 * STC operating point (per string, hence the same fraction for the whole array).
 */

export interface DcWiring {
  /** Equivalent array resistance, ohm. */
  resistanceOhm: number;
}

export function dcWiringResistance(
  lossFractionAtStc: number,
  arrayVmpStcV: number,
  arrayImpStcA: number,
): DcWiring {
  if (arrayImpStcA <= 0 || arrayVmpStcV <= 0) return { resistanceOhm: 0 };
  // loss fraction at STC = R * ImpStc / VmpStc  =>  R = frac * VmpStc / ImpStc
  return { resistanceOhm: Math.max(0, lossFractionAtStc) * (arrayVmpStcV / arrayImpStcA) };
}

export function dcWiringLossW(wiring: DcWiring, currentA: number): number {
  return wiring.resistanceOhm * currentA * currentA;
}

/** Apply a loss fraction to a power; returns [remaining, loss]. */
export function applyFraction(powerW: number, lossFraction: number): [number, number] {
  const f = Math.min(0.999999, Math.max(0, lossFraction));
  const loss = powerW * f;
  return [powerW - loss, loss];
}
