// Lighten, darken, mix and fade, in the colour spaces token files name. The lch, hsl, p3 and srgb steps move a colour
// the same share of the way to white or black that token tools use, so an imported value matches the one they show.
import { hslToRgb, rgbToHsl, type RGB, type RGBA } from '@ofp/shared';
import { oklchToRgb, rgbToOklch } from './oklch';

export type ModifyType = 'lighten' | 'darken' | 'mix' | 'alpha';
export type ModifySpace = 'lch' | 'srgb' | 'p3' | 'hsl' | 'oklch' | 'oklab';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

type Triple = [number, number, number];
type Matrix = [Triple, Triple, Triple];
const times = (m: Matrix, v: Triple): Triple => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];

// Linear sRGB to XYZ under D50, the white point CIE Lab uses, and back.
const RGB_TO_XYZ50: Matrix = [
  [0.4360747, 0.3850649, 0.1430804],
  [0.2225045, 0.7168786, 0.0606169],
  [0.0139322, 0.0971045, 0.7141733],
];
const XYZ50_TO_RGB: Matrix = [
  [3.1338561, -1.6168667, -0.4906146],
  [-0.9787684, 1.9161415, 0.033454],
  [0.0719453, -0.2289914, 1.4052427],
];
const WHITE50: Triple = [0.9642202, 1, 0.8252104];

// Linear sRGB to linear Display P3 and back.
const RGB_TO_P3: Matrix = [
  [0.8224621, 0.177538, 0],
  [0.0331941, 0.9668058, 0],
  [0.0170827, 0.0723974, 0.9105199],
];
const P3_TO_RGB: Matrix = [
  [1.2249401, -0.2249404, 0],
  [-0.0420569, 1.0420571, 0],
  [-0.0196376, -0.0786361, 1.0982735],
];

export interface Lch {
  /** 0 to 100. */
  l: number;
  c: number;
  h: number;
}

/** CIE LCH. Not the same as OKLCH, which the Scales tool works in. */
export function rgbToLch(color: RGB): Lch {
  const xyz = times(RGB_TO_XYZ50, [toLinear(color.r), toLinear(color.g), toLinear(color.b)]);
  const f = (i: number) => {
    const t = xyz[i] / WHITE50[i];
    return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
  };
  const [x, y, z] = [f(0), f(1), f(2)];
  const a = 500 * (x - y);
  const b = 200 * (y - z);
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return { l: 116 * y - 16, c: Math.sqrt(a * a + b * b), h: h < 0 ? h + 360 : h };
}

function lchToLinear(color: Lch): Triple {
  const rad = (color.h * Math.PI) / 180;
  const y = (color.l + 16) / 116;
  const x = y + (color.c * Math.cos(rad)) / 500;
  const z = y - (color.c * Math.sin(rad)) / 200;
  const g = (t: number) => (t * t * t > 216 / 24389 ? t * t * t : (116 * t - 16) / (24389 / 27));
  return times(XYZ50_TO_RGB, [g(x) * WHITE50[0], g(y) * WHITE50[1], g(z) * WHITE50[2]]);
}

/** Back to sRGB. A colour outside it loses chroma until it fits. */
export function lchToRgb(color: Lch): RGB {
  const fits = (v: Triple) => v.every((n) => n >= -1e-4 && n <= 1 + 1e-4);
  let out = lchToLinear(color);
  if (!fits(out)) {
    let lo = 0;
    let hi = color.c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(lchToLinear({ l: color.l, c: mid, h: color.h }))) lo = mid;
      else hi = mid;
    }
    out = lchToLinear({ l: color.l, c: lo, h: color.h });
  }
  return { r: clamp01(toGamma(clamp01(out[0]))), g: clamp01(toGamma(clamp01(out[1]))), b: clamp01(toGamma(clamp01(out[2]))) };
}

/** The Display P3 channels of an sRGB colour, 0 to 1. */
const toP3 = (color: RGB): Triple => times(RGB_TO_P3, [toLinear(color.r), toLinear(color.g), toLinear(color.b)]).map((v) => toGamma(clamp01(v))) as Triple;

function fromP3(p3: Triple): RGB {
  const back = times(P3_TO_RGB, p3.map((v) => toLinear(clamp01(v))) as Triple);
  return { r: clamp01(toGamma(clamp01(back[0]))), g: clamp01(toGamma(clamp01(back[1]))), b: clamp01(toGamma(clamp01(back[2]))) };
}

function shade(color: RGBA, amount: number, space: ModifySpace, up: boolean): RGBA {
  const t = clamp01(amount);
  const end = up ? 1 : 0;
  const move = (v: number, top = 1) => v + (end * top - v) * t;
  let rgb: RGB;
  if (space === 'hsl') {
    const hsl = rgbToHsl(color);
    rgb = hslToRgb(hsl.h, hsl.s, clamp01(move(hsl.l)));
  } else if (space === 'srgb') {
    rgb = { r: move(color.r), g: move(color.g), b: move(color.b) };
  } else if (space === 'p3') {
    rgb = fromP3(toP3(color).map((v) => move(v)) as Triple);
  } else if (space === 'oklch' || space === 'oklab') {
    const lch = rgbToOklch(color);
    rgb = oklchToRgb({ l: move(lch.l), c: lch.c * (1 - t), h: lch.h });
  } else {
    const lch = rgbToLch(color);
    rgb = lchToRgb({ l: move(lch.l, 100), c: lch.c * (1 - t), h: lch.h });
  }
  return { r: rgb.r, g: rgb.g, b: rgb.b, a: color.a };
}

/** Moves a colour this share of the way to white. 0.2 is a fifth of the way. */
export const lighten = (color: RGBA, amount: number, space: ModifySpace = 'lch'): RGBA => shade(color, amount, space, true);
/** Moves a colour this share of the way to black. */
export const darken = (color: RGBA, amount: number, space: ModifySpace = 'lch'): RGBA => shade(color, amount, space, false);
export const setAlpha = (color: RGBA, alpha: number): RGBA => ({ r: color.r, g: color.g, b: color.b, a: clamp01(alpha) });

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** The short way round the hue circle. */
const lerpHue = (a: number, b: number, t: number) => {
  let d = b - a;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return (((a + d * t) % 360) + 360) % 360;
};

/** `amount` is how much of the second colour goes in: 0 keeps the first, 1 gives the second. */
export function mix(a: RGBA, b: RGBA, amount: number, space: ModifySpace = 'lch'): RGBA {
  const t = clamp01(amount);
  const alpha = lerp(a.a, b.a, t);
  // A grey has no hue of its own, so it takes the other colour's instead of dragging the mix through red.
  const hues = (x: { c: number; h: number }, y: { c: number; h: number }, grey: number): [number, number] => [x.c < grey ? y.h : x.h, y.c < grey ? x.h : y.h];
  let rgb: RGB;
  if (space === 'hsl') {
    const x = rgbToHsl(a);
    const y = rgbToHsl(b);
    const [h1, h2] = hues({ c: x.s, h: x.h }, { c: y.s, h: y.h }, 1e-4);
    rgb = hslToRgb(lerpHue(h1, h2, t), lerp(x.s, y.s, t), lerp(x.l, y.l, t));
  } else if (space === 'p3') {
    const x = toP3(a);
    const y = toP3(b);
    rgb = fromP3([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)]);
  } else if (space === 'srgb') {
    rgb = { r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) };
  } else if (space === 'oklab' || space === 'oklch') {
    const x = rgbToOklch(a);
    const y = rgbToOklch(b);
    if (space === 'oklch') {
      const [h1, h2] = hues(x, y, 1e-3);
      rgb = oklchToRgb({ l: lerp(x.l, y.l, t), c: lerp(x.c, y.c, t), h: lerpHue(h1, h2, t) });
    } else {
      const rad = Math.PI / 180;
      const A = lerp(x.c * Math.cos(x.h * rad), y.c * Math.cos(y.h * rad), t);
      const B = lerp(x.c * Math.sin(x.h * rad), y.c * Math.sin(y.h * rad), t);
      rgb = oklchToRgb({ l: lerp(x.l, y.l, t), c: Math.sqrt(A * A + B * B), h: ((Math.atan2(B, A) / rad) % 360 + 360) % 360 });
    }
  } else {
    const x = rgbToLch(a);
    const y = rgbToLch(b);
    const [h1, h2] = hues(x, y, 0.05);
    rgb = lchToRgb({ l: lerp(x.l, y.l, t), c: lerp(x.c, y.c, t), h: lerpHue(h1, h2, t) });
  }
  return { r: clamp01(rgb.r), g: clamp01(rgb.g), b: clamp01(rgb.b), a: alpha };
}

export interface ColorShift {
  /** -100 to 100: how far towards black or white. */
  light: number;
  /** -100 takes all colour out, 100 doubles it. */
  saturate: number;
  /** Degrees round the hue circle. */
  hue: number;
  /** 0 to 100, or null to leave it alone. */
  alpha: number | null;
}

/** The adjustment Bulk edit makes, in OKLCH, so every hue moves by the same visible amount. */
export function shiftColor(color: RGBA, shift: ColorShift): RGBA {
  let rgb: RGB = color;
  if (shift.light !== 0 || shift.saturate !== 0 || shift.hue !== 0) {
    const lch = rgbToOklch(color);
    const t = Math.min(1, Math.abs(shift.light) / 100);
    const l = shift.light >= 0 ? lch.l + (1 - lch.l) * t : lch.l * (1 - t);
    rgb = oklchToRgb({ l, c: Math.max(0, lch.c * (1 + shift.saturate / 100)), h: (((lch.h + shift.hue) % 360) + 360) % 360 });
  }
  return { r: rgb.r, g: rgb.g, b: rgb.b, a: shift.alpha === null ? color.a : clamp01(shift.alpha / 100) };
}
