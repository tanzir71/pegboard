// One place that decides what counts as a typed colour.
import { hexToRgb, rgbToHex } from '@ofp/shared';

/** "#RRGGBB" for any hex colour (3, 4, 6 or 8 digits, hash optional), or null. Alpha is dropped: paints here are opaque. */
export function normalHex(input: string): string | null {
  const rgb = hexToRgb(input);
  return rgb ? rgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b }) : null;
}

/** The typed colour when it is valid, else the fallback. */
export function hexOr(input: string, fallback: string): string {
  return normalHex(input) || fallback;
}
