// Generators for the Scales tool: an 11-step colour ramp in OKLCH, a modular type scale and a spacing scale.
import { contrastRatio, rgbToHex, type RGB } from '@ofp/shared';
import { oklchToRgb, rgbToOklch, type Oklch } from './oklch';

export const RAMP_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

export type RampCurve = 'even' | 'soft';

export interface RampOptions {
  /** OKLCH lightness of step 50, 0 to 1. */
  lightest: number;
  /** OKLCH lightness of step 950, 0 to 1. */
  darkest: number;
  /** "even" spaces lightness evenly by step number; "soft" eases in and out so the ends sit closer together. */
  curve: RampCurve;
  /** Put the base colour, untouched, on the step whose lightness is nearest to it. */
  anchor: boolean;
  /** How much chroma is gone at the two ends, 0 to 1. */
  taper: number;
}

export const DEFAULT_RAMP: RampOptions = { lightest: 0.97, darkest: 0.2, curve: 'even', anchor: true, taper: 0.7 };

export interface RampStep {
  step: number;
  color: RGB;
  hex: string;
  /** OKLCH lightness and chroma actually used, after the gamut fit. */
  l: number;
  c: number;
  /** WCAG contrast of this colour against white and against black. */
  onWhite: number;
  onBlack: number;
  /** True for the step that carries the base colour. */
  base: boolean;
}

const WHITE: RGB = { r: 1, g: 1, b: 1 };
const BLACK: RGB = { r: 0, g: 0, b: 0 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Where a step sits between the lightest (0) and darkest (1) end. 50 and 100 are close, as are 900 and 950. */
function position(step: number, curve: RampCurve): number {
  const t = (step - 50) / 900;
  if (curve === 'even') return t;
  const smooth = t * t * (3 - 2 * t);
  return (t + smooth) / 2;
}

export function colorRamp(base: RGB, options: RampOptions = DEFAULT_RAMP): RampStep[] {
  const lch = rgbToOklch(base);
  const lightest = clamp01(Math.max(options.lightest, options.darkest));
  const darkest = clamp01(Math.min(options.lightest, options.darkest));
  const taper = clamp01(options.taper);
  const t = RAMP_STEPS.map((s) => position(s, options.curve));
  const plain = t.map((p) => lightest + (darkest - lightest) * p);

  // The step whose lightness is nearest the base colour is where chroma peaks, and where the base goes when anchored.
  let k = 0;
  for (let i = 1; i < plain.length; i++) if (Math.abs(plain[i] - lch.l) < Math.abs(plain[k] - lch.l)) k = i;

  const lightness = plain.map((l, i) => {
    if (!options.anchor) return l;
    // Bend the curve through the base colour's own lightness and keep it running from light to dark.
    if (i === k) return lch.l;
    if (i < k) return lightest + (Math.min(lch.l, lightest) - lightest) * (t[k] === 0 ? 0 : t[i] / t[k]);
    return lch.l + (Math.min(darkest, lch.l) - lch.l) * (t[k] === 1 ? 0 : (t[i] - t[k]) / (1 - t[k]));
  });

  return RAMP_STEPS.map((step, i) => {
    const distance = i === k ? 0 : i < k ? (t[k] - t[i]) / t[k] : (t[i] - t[k]) / (1 - t[k]);
    const target: Oklch = { l: clamp01(lightness[i]), c: lch.c * (1 - taper * distance * distance), h: lch.h };
    const isBase = options.anchor && i === k;
    const color = isBase ? { r: base.r, g: base.g, b: base.b } : oklchToRgb(target);
    const fitted = rgbToOklch(color);
    return {
      step,
      color,
      hex: rgbToHex(color),
      l: fitted.l,
      c: fitted.c,
      onWhite: contrastRatio(color, WHITE),
      onBlack: contrastRatio(color, BLACK),
      base: isBase,
    };
  });
}

const HUES: Array<[number, string]> = [
  [10, 'pink'],
  [45, 'red'],
  [75, 'orange'],
  [110, 'yellow'],
  [135, 'lime'],
  [165, 'green'],
  [200, 'teal'],
  [230, 'cyan'],
  [270, 'blue'],
  [285, 'indigo'],
  [340, 'purple'],
  [360, 'pink'],
];

/** A plain name for a colour's hue, used as the default ramp name: "blue", "green", "grey". */
export function hueName(color: RGB): string {
  const lch = rgbToOklch(color);
  if (lch.c < 0.05) return 'grey';
  for (const [limit, name] of HUES) if (lch.h < limit) return name;
  return 'pink';
}

export interface ScaleStep {
  name: string;
  value: number;
}

export interface TypeScaleOptions {
  /** The body size in px. */
  base: number;
  ratio: number;
  /** How many sizes above and below the base. */
  up: number;
  down: number;
  /** Round to the nearest multiple of this many px. 0 keeps two decimals. */
  round: number;
}

export const TYPE_RATIOS = { 'minor-third': 1.2, 'major-third': 1.25, 'perfect-fourth': 1.333, golden: 1.618 };

/** The T-shirt name of a step: 0 is "base", then lg, xl, 2xl upward and sm, xs, 2xs downward. */
export function sizeName(offset: number): string {
  if (offset === 0) return 'base';
  const n = Math.abs(offset);
  const big = offset > 0;
  if (n === 1) return big ? 'lg' : 'sm';
  if (n === 2) return big ? 'xl' : 'xs';
  return `${n - 1}${big ? 'xl' : 'xs'}`;
}

function roundTo(value: number, step: number): number {
  if (step <= 0) return Math.round(value * 100) / 100;
  return Math.round(Math.round(value / step) * step * 100) / 100;
}

/** Sizes from smallest to largest: base × ratio^n. */
export function typeScale(options: TypeScaleOptions): ScaleStep[] {
  const out: ScaleStep[] = [];
  const down = Math.max(0, Math.floor(options.down));
  const up = Math.max(0, Math.floor(options.up));
  for (let offset = -down; offset <= up; offset++) {
    const raw = options.base * Math.pow(options.ratio, offset);
    out.push({ name: sizeName(offset), value: Math.max(1, roundTo(raw, options.round)) });
  }
  return out;
}

export interface SpacingOptions {
  /** The unit in px. */
  base: number;
  /** "linear" multiplies the unit by 1, 2, 3 and so on; "geometric" multiplies each step by the ratio. */
  series: 'linear' | 'geometric';
  steps: number;
  ratio: number;
}

/** Steps named 1 to n. Linear: step 4 of a 4 px unit is 16. Geometric: whole pixels that always grow. */
export function spacingScale(options: SpacingOptions): ScaleStep[] {
  const out: ScaleStep[] = [];
  const steps = Math.max(1, Math.floor(options.steps));
  let previous = 0;
  for (let i = 1; i <= steps; i++) {
    let value: number;
    if (options.series === 'linear') {
      value = Math.round(options.base * i * 100) / 100;
    } else {
      value = Math.round(options.base * Math.pow(options.ratio, i - 1));
      if (i > 1 && value <= previous) value = previous + 1;
      if (i === 1) value = Math.round(options.base * 100) / 100;
    }
    previous = value;
    out.push({ name: String(i), value });
  }
  return out;
}

/** Line height in percent. Large text needs less room between lines, so it eases from `base` down to 110%. */
export function lineHeightFor(size: number, base: number, baseSize: number, ease: boolean): number {
  if (!ease || size <= baseSize) return base;
  const floor = Math.min(base, 110);
  const eased = floor + (base - floor) * Math.pow(baseSize / size, 1.2);
  return Math.round(eased / 5) * 5;
}
