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

/** Run every piece at once. */
export function runPass(pass: Pass): void {
  pass.step(0, pass.units);
}
