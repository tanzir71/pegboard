// A pass is one image operation cut into small pieces of work, so a long job can stop between pieces
// and let the panel redraw. Passes change the pixels they were given, in place.

export interface Pass {
  /** How many pieces there are. Pieces must be done in order, starting at 0. */
  units: number;
  /** Do pieces `from` (inclusive) to `to` (exclusive). */
  step(from: number, to: number): void;
}

export const EMPTY_PASS: Pass = { units: 0, step: () => undefined };

/** A pass that handles one image row per piece. */
export function rowsPass(height: number, row: (y: number) => void): Pass {
  return {
    units: height,
    step(from, to) {
      for (let y = from; y < to; y++) row(y);
    },
  };
}

/** A single piece of work, for the short jobs between the long ones. */
export function oncePass(work: () => void): Pass {
  return { units: 1, step: (from, to) => (from < to ? work() : undefined) };
}

/** Several passes as one, done one after the other. */
export function stages(...passes: Pass[]): Pass {
  const starts: number[] = [];
  let units = 0;
  for (const pass of passes) {
    starts.push(units);
    units += pass.units;
  }
  return {
    units,
    step(from, to) {
      for (let k = 0; k < passes.length; k++) {
        const a = Math.max(0, from - starts[k]);
        const b = Math.min(passes[k].units, to - starts[k]);
        if (a < b) passes[k].step(a, b);
      }
    },
  };
}

/** Run every piece at once. */
export function runPass(pass: Pass): void {
  pass.step(0, pass.units);
}

/** A pass that is made at the moment its turn comes, when the pixels it reads are ready. `units` has to be known up front. */
export function laterPass(units: number, make: () => Pass): Pass {
  let made: Pass | null = null;
  return { units, step: (from, to) => (made || (made = make())).step(from, to) };
}
