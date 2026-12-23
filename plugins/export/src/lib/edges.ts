// What the edges of a design look like, so it can be carried on past them without a seam.
import { rgbToHex } from '@ofp/shared';

export type Side = 'top' | 'right' | 'bottom' | 'left';

/** The colour of each edge as hex, or null for an edge with more than one colour on it. */
export type Edges = Record<Side, string | null>;

export const NO_EDGES: Edges = { top: null, right: null, bottom: null, left: null };

/** Two colours this close, summed over the three channels of 0 to 255, count as one. */
const NEAR = 18;
/** This much of an edge has to be one colour. */
const FLAT = 0.97;

function edgeColor(pixels: Uint8ClampedArray, places: ReadonlyArray<number>): string | null {
  // The colour in the middle of the sorted ones is on the edge itself, and a few odd pixels do not move it.
  const seen = places.filter((i) => pixels[i + 3] > 250).map((i) => [pixels[i], pixels[i + 1], pixels[i + 2]]);
  if (seen.length < places.length * FLAT) return null;
  const middle = seen.slice().sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]))[Math.floor(seen.length / 2)];
  const same = seen.filter((c) => Math.abs(c[0] - middle[0]) + Math.abs(c[1] - middle[1]) + Math.abs(c[2] - middle[2]) <= NEAR).length;
  return same >= seen.length * FLAT ? rgbToHex({ r: middle[0] / 255, g: middle[1] / 255, b: middle[2] / 255 }) : null;
}

/** RGBA pixels in. The outermost row or column is skipped: a scaled picture blends it with nothing. */
export function edgesOf(pixels: Uint8ClampedArray, width: number, height: number): Edges {
  if (width < 4 || height < 4) return NO_EDGES;
  const row = (y: number) => Array.from({ length: width - 2 }, (_, x) => (y * width + x + 1) * 4);
  const column = (x: number) => Array.from({ length: height - 2 }, (_, y) => ((y + 1) * width + x) * 4);
  return {
    top: edgeColor(pixels, row(1)),
    right: edgeColor(pixels, column(width - 2)),
    bottom: edgeColor(pixels, row(height - 2)),
    left: edgeColor(pixels, column(1)),
  };
}
