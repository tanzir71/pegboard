// sRGB <-> OKLCH, after Björn Ottosson's OKLab. Channels are 0 to 1; hue is in degrees.
import type { RGB } from '@ofp/shared';

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function rgbToOklch(color: RGB): Oklch {
  const r = toLinear(color.r);
  const g = toLinear(color.g);
  const b = toLinear(color.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.sqrt(A * A + B * B);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  // Greys have no meaningful hue; report 0 so output is stable.
  return { l: L, c, h: c < 1e-4 ? 0 : h };
}

function oklchToLinear(color: Oklch): [number, number, number] {
  const rad = (color.h * Math.PI) / 180;
  const A = color.c * Math.cos(rad);
  const B = color.c * Math.sin(rad);
  const l = Math.pow(color.l + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(color.l - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(color.l - 0.0894841775 * A - 1.291485548 * B, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function inGamut(color: Oklch): boolean {
  const [r, g, b] = oklchToLinear(color);
  const e = 1e-4;
  return r >= -e && r <= 1 + e && g >= -e && g <= 1 + e && b >= -e && b <= 1 + e;
}

/** Converts to sRGB. Colours outside the gamut keep their lightness and hue and lose chroma until they fit. */
export function oklchToRgb(color: Oklch): RGB {
  let fitted = color;
  if (!inGamut(color)) {
    let lo = 0;
    let hi = color.c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut({ l: color.l, c: mid, h: color.h })) lo = mid;
      else hi = mid;
    }
    fitted = { l: color.l, c: lo, h: color.h };
  }
  const [r, g, b] = oklchToLinear(fitted);
  return { r: clamp01(toGamma(clamp01(r))), g: clamp01(toGamma(clamp01(g))), b: clamp01(toGamma(clamp01(b))) };
}
