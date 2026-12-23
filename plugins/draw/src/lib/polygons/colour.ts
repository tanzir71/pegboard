// Colour for polygon backgrounds: ramps mixed the way the eye sees them, and light falling on a tilted facet.
import { hexToRgb, rgbToHex } from '@ofp/shared';

/** Lightness and two hue axes of the OKLab space, where a step of the same size looks the same everywhere. */
export type Lab = [number, number, number];

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toScreen = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function labOfLinear(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function labOf(hex: string): Lab {
  const c = hexToRgb(hex) || { r: 0.5, g: 0.5, b: 0.5 };
  return labOfLinear(toLinear(c.r), toLinear(c.g), toLinear(c.b));
}

export function hexOf(lab: Lab): string {
  const l = (lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2]) ** 3;
  const m = (lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2]) ** 3;
  const s = (lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2]) ** 3;
  const fit = (v: number): number => toScreen(Math.min(1, Math.max(0, v)));
  return rgbToHex({
    r: fit(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: fit(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: fit(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  }).toUpperCase();
}

/** The colour at `t` (0 to 1) along evenly spaced stops. */
export function rampAt(stops: ReadonlyArray<Lab>, t: number): Lab {
  if (stops.length === 1) return stops[0];
  const at = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(at));
  const k = at - i;
  return [0, 1, 2].map((c) => stops[i][c] * (1 - k) + stops[i + 1][c] * k) as Lab;
}

/** Make a colour lighter or darker by a part of the whole range. Darker shades lose colour as they lose light. */
export function shaded(lab: Lab, by: number): Lab {
  const light = Math.min(1, Math.max(0, lab[0] + by));
  const keep = by < 0 ? light / Math.max(0.001, lab[0]) : 1 - by * 0.7;
  return [light, lab[1] * keep, lab[2] * keep];
}
