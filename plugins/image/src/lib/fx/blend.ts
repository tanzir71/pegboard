// Laying the result of an effect over the picture it was made from, with a blend mode and an opacity.
// The names are Figma's own, so a stack reads the same as a layer.
import { rowsPass, type Pass } from '../pass';

export type BlendMode =
  | 'NORMAL'
  | 'DARKEN'
  | 'MULTIPLY'
  | 'LINEAR_BURN'
  | 'COLOR_BURN'
  | 'LIGHTEN'
  | 'SCREEN'
  | 'LINEAR_DODGE'
  | 'COLOR_DODGE'
  | 'OVERLAY'
  | 'SOFT_LIGHT'
  | 'HARD_LIGHT'
  | 'DIFFERENCE'
  | 'EXCLUSION'
  | 'HUE'
  | 'SATURATION'
  | 'COLOR'
  | 'LUMINOSITY';

export const BLEND_MODES: ReadonlyArray<{ value: BlendMode; label: string }> = [
  { value: 'NORMAL', label: 'Normal' },
  { value: 'DARKEN', label: 'Darken' },
  { value: 'MULTIPLY', label: 'Multiply' },
  { value: 'LINEAR_BURN', label: 'Plus darker' },
  { value: 'COLOR_BURN', label: 'Color burn' },
  { value: 'LIGHTEN', label: 'Lighten' },
  { value: 'SCREEN', label: 'Screen' },
  { value: 'LINEAR_DODGE', label: 'Plus lighter' },
  { value: 'COLOR_DODGE', label: 'Color dodge' },
  { value: 'OVERLAY', label: 'Overlay' },
  { value: 'SOFT_LIGHT', label: 'Soft light' },
  { value: 'HARD_LIGHT', label: 'Hard light' },
  { value: 'DIFFERENCE', label: 'Difference' },
  { value: 'EXCLUSION', label: 'Exclusion' },
  { value: 'HUE', label: 'Hue' },
  { value: 'SATURATION', label: 'Saturation' },
  { value: 'COLOR', label: 'Color' },
  { value: 'LUMINOSITY', label: 'Luminosity' },
];

export const isBlendMode = (value: unknown): value is BlendMode => BLEND_MODES.some((m) => m.value === value);

const multiply = (b: number, s: number) => b * s;
const screen = (b: number, s: number) => b + s - b * s;
const hardLight = (b: number, s: number) => (s <= 0.5 ? multiply(b, 2 * s) : screen(b, 2 * s - 1));

/** One channel of a blend, 0 to 1: `b` is the picture below, `s` what goes on top. The formulas of the W3C compositing standard. */
const CHANNEL: Partial<Record<BlendMode, (b: number, s: number) => number>> = {
  DARKEN: Math.min,
  MULTIPLY: multiply,
  LINEAR_BURN: (b, s) => b + s - 1,
  COLOR_BURN: (b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)),
  LIGHTEN: Math.max,
  SCREEN: screen,
  LINEAR_DODGE: (b, s) => b + s,
  COLOR_DODGE: (b, s) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))),
  OVERLAY: (b, s) => hardLight(s, b),
  SOFT_LIGHT: (b, s) => (s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b)),
  HARD_LIGHT: hardLight,
  DIFFERENCE: (b, s) => Math.abs(b - s),
  EXCLUSION: (b, s) => b + s - 2 * b * s,
};

const tables = new Map<BlendMode, Uint8ClampedArray>();

/** Every answer of a one-channel blend, worked out once: table[below * 256 + above]. */
function tableFor(mode: BlendMode): Uint8ClampedArray | null {
  const fn = CHANNEL[mode];
  if (!fn) return null;
  let out = tables.get(mode);
  if (!out) {
    out = new Uint8ClampedArray(65536);
    for (let b = 0; b < 256; b++) for (let s = 0; s < 256; s++) out[b * 256 + s] = fn(b / 255, s / 255) * 255;
    tables.set(mode, out);
  }
  return out;
}

const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
const result = new Float64Array(3);

/** Give a colour another brightness, pulling it towards grey only as far as it needs to stay inside 0 to 255. */
function withLum(r: number, g: number, b: number, wanted: number): void {
  const d = wanted - lum(r, g, b);
  r += d;
  g += d;
  b += d;
  const low = Math.min(r, g, b);
  const high = Math.max(r, g, b);
  let k = 1;
  if (low < 0) k = wanted / (wanted - low);
  else if (high > 255) k = (255 - wanted) / (high - wanted);
  result[0] = wanted + (r - wanted) * k;
  result[1] = wanted + (g - wanted) * k;
  result[2] = wanted + (b - wanted) * k;
}

/** Hue, saturation, colour and luminosity look at the whole colour, not at one channel. */
function wholeColour(mode: BlendMode, br: number, bg: number, bb: number, sr: number, sg: number, sb: number): void {
  if (mode === 'COLOR') return withLum(sr, sg, sb, lum(br, bg, bb));
  if (mode === 'LUMINOSITY') return withLum(br, bg, bb, lum(sr, sg, sb));
  // Hue takes the top colour at the saturation below; saturation takes the colour below at the saturation on top.
  const hue = mode === 'HUE';
  const [r, g, b] = hue ? [sr, sg, sb] : [br, bg, bb];
  const wanted = hue ? Math.max(br, bg, bb) - Math.min(br, bg, bb) : Math.max(sr, sg, sb) - Math.min(sr, sg, sb);
  const low = Math.min(r, g, b);
  const spread = Math.max(r, g, b) - low;
  const k = spread > 0 ? wanted / spread : 0;
  withLum((r - low) * k, (g - low) * k, (b - low) * k, lum(br, bg, bb));
}

/** Lay `data` over `below`, its own earlier self, and leave the outcome in `data`. `opacity` is 0 to 1. */
export function blendPass(below: Uint8ClampedArray, data: Uint8ClampedArray, width: number, height: number, mode: BlendMode, opacity: number): Pass {
  const table = tableFor(mode);
  return rowsPass(height, (y) => {
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (table) {
        r = table[below[i] * 256 + r];
        g = table[below[i + 1] * 256 + g];
        b = table[below[i + 2] * 256 + b];
      } else if (mode !== 'NORMAL') {
        wholeColour(mode, below[i], below[i + 1], below[i + 2], r, g, b);
        r = result[0];
        g = result[1];
        b = result[2];
      }
      const over = data[i + 3];
      const under = below[i + 3];
      if (over === under) {
        data[i] = below[i] + (r - below[i]) * opacity;
        data[i + 1] = below[i + 1] + (g - below[i + 1]) * opacity;
        data[i + 2] = below[i + 2] + (b - below[i + 2]) * opacity;
        continue;
      }
      // The effect changed the shape: mix the colours by how much of each is really there.
      const wa = over * opacity;
      const wb = under * (1 - opacity);
      const a = wa + wb;
      if (a > 0) {
        data[i] = (r * wa + below[i] * wb) / a;
        data[i + 1] = (g * wa + below[i + 1] * wb) / a;
        data[i + 2] = (b * wa + below[i + 2] * wb) / a;
      }
      data[i + 3] = a;
    }
  });
}
