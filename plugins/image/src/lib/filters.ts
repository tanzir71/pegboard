// The filter stack: what each filter is, which controls it has, and how it changes pixels.
// Pixels are RGBA bytes, four per pixel, row by row. Alpha is left alone unless a filter is about shape (blur, pixelate).
import { createDitherPass, ditherColours, type DitherMethod } from './dither';
import { createHalftonePass } from './halftone';
import { EMPTY_PASS, rowsPass, runPass, type Pass } from './pass';
import { cellValue } from './random';
import { byteToLinear, hexToBytes, linearToByte, luma } from './raster';

export type FilterKind =
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'hue'
  | 'exposure'
  | 'temperature'
  | 'greyscale'
  | 'sepia'
  | 'invert'
  | 'threshold'
  | 'posterise'
  | 'pixelate'
  | 'blur'
  | 'sharpen'
  | 'duotone'
  | 'gradientmap'
  | 'dither'
  | 'halftone'
  | 'grain'
  | 'vignette'
  | 'shift'
  | 'scanlines';

export type ParamValue = number | string;

export interface RangeParam {
  type: 'range';
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  suffix?: string;
}

export interface ColourParam {
  type: 'colour';
  key: string;
  label: string;
  initial: string;
}

export interface ChoiceParam {
  type: 'choice';
  key: string;
  label: string;
  options: Array<{ value: string; label: string }>;
  initial: string;
}

export type ParamSpec = RangeParam | ColourParam | ChoiceParam;

export interface FilterSpec {
  kind: FilterKind;
  label: string;
  group: 'adjust' | 'effect';
  params: ParamSpec[];
}

const range = (key: string, label: string, min: number, max: number, initial: number, suffix = '', step = 1): RangeParam => ({ type: 'range', key, label, min, max, step, initial, suffix });
const colour = (key: string, label: string, initial: string): ColourParam => ({ type: 'colour', key, label, initial });
const choice = (key: string, label: string, options: Array<[string, string]>): ChoiceParam => ({ type: 'choice', key, label, initial: options[0][0], options: options.map(([value, text]) => ({ value, label: text })) });

/** Every filter, in the order the panel lists them. */
export const FILTER_SPECS: FilterSpec[] = [
  { kind: 'brightness', label: 'Brightness', group: 'adjust', params: [range('amount', 'Amount', -100, 100, 0)] },
  { kind: 'contrast', label: 'Contrast', group: 'adjust', params: [range('amount', 'Amount', -100, 100, 0)] },
  { kind: 'saturation', label: 'Saturation', group: 'adjust', params: [range('amount', 'Amount', -100, 100, 0)] },
  { kind: 'hue', label: 'Hue rotate', group: 'adjust', params: [range('degrees', 'Degrees', -180, 180, 0, '°')] },
  { kind: 'exposure', label: 'Exposure', group: 'adjust', params: [range('stops', 'Stops', -2, 2, 0, ' EV', 0.1)] },
  { kind: 'temperature', label: 'Temperature', group: 'adjust', params: [range('amount', 'Amount', -100, 100, 0)] },
  {
    kind: 'greyscale',
    label: 'Greyscale',
    group: 'effect',
    params: [
      range('amount', 'Amount', 0, 100, 100, '%'),
      choice('lens', 'Lens filter', [
        ['none', 'None'],
        ['red', 'Red, darkens sky'],
        ['yellow', 'Yellow'],
        ['green', 'Green, lifts leaves'],
        ['blue', 'Blue'],
      ]),
    ],
  },
  { kind: 'sepia', label: 'Sepia', group: 'effect', params: [range('amount', 'Amount', 0, 100, 100, '%')] },
  { kind: 'invert', label: 'Invert', group: 'effect', params: [] },
  { kind: 'threshold', label: 'Threshold', group: 'effect', params: [range('level', 'Level', 0, 100, 50, '%')] },
  { kind: 'posterise', label: 'Posterise', group: 'effect', params: [range('levels', 'Levels', 2, 16, 4)] },
  { kind: 'pixelate', label: 'Pixelate', group: 'effect', params: [range('size', 'Block', 2, 128, 8, ' px')] },
  { kind: 'blur', label: 'Box blur', group: 'effect', params: [range('radius', 'Radius', 1, 96, 4, ' px')] },
  { kind: 'sharpen', label: 'Sharpen', group: 'effect', params: [range('amount', 'Amount', 0, 200, 60, '%')] },
  { kind: 'duotone', label: 'Duotone', group: 'effect', params: [range('amount', 'Amount', 0, 100, 100, '%'), colour('dark', 'Shadows', '#2B1C27'), colour('light', 'Highlights', '#EBCE87')] },
  {
    kind: 'gradientmap',
    label: 'Gradient map',
    group: 'effect',
    params: [range('count', 'Colours', 3, 5, 3), colour('c1', 'Darkest', '#05051E'), colour('c2', 'Colour 2', '#D9306B'), colour('c3', 'Colour 3', '#FFF7C2'), colour('c4', 'Colour 4', '#FFFFFF'), colour('c5', 'Colour 5', '#FFFFFF')],
  },
  {
    kind: 'dither',
    label: 'Dither',
    group: 'effect',
    params: [
      choice('method', 'Method', [
        ['floyd', 'Floyd–Steinberg'],
        ['atkinson', 'Atkinson'],
        ['bayer4', 'Bayer 4 × 4'],
        ['bayer8', 'Bayer 8 × 8'],
      ]),
      choice('tones', 'Tones', [
        ['mono', 'Greys'],
        ['colour', 'Colour'],
      ]),
      range('levels', 'Levels per channel', 2, 8, 2),
      range('size', 'Dot', 1, 24, 2, ' px'),
    ],
  },
  {
    kind: 'halftone',
    label: 'Halftone',
    group: 'effect',
    params: [
      range('size', 'Grid', 3, 96, 8, ' px'),
      range('angle', 'Angle', 0, 90, 45, '°'),
      choice('shape', 'Shape', [
        ['dot', 'Dots'],
        ['line', 'Lines'],
      ]),
      choice('inks', 'Inks', [
        ['one', 'One ink'],
        ['cmyk', 'CMYK'],
      ]),
      colour('ink', 'Ink', '#12181F'),
      colour('paper', 'Paper', '#FFFFFF'),
    ],
  },
  { kind: 'grain', label: 'Grain', group: 'effect', params: [range('amount', 'Amount', 0, 100, 25, '%'), range('size', 'Size', 1, 16, 1, ' px')] },
  { kind: 'vignette', label: 'Vignette', group: 'effect', params: [range('amount', 'Amount', 0, 100, 40, '%'), range('start', 'Starts at', 0, 95, 55, '%')] },
  { kind: 'shift', label: 'Colour shift', group: 'effect', params: [range('distance', 'Distance', 0, 64, 8, ' px')] },
  { kind: 'scanlines', label: 'Scan lines', group: 'effect', params: [range('amount', 'Amount', 0, 100, 30, '%'), range('size', 'Spacing', 2, 48, 4, ' px')] },
];

export function specOf(kind: FilterKind): FilterSpec {
  for (const spec of FILTER_SPECS) if (spec.kind === kind) return spec;
  return FILTER_SPECS[0];
}

export interface Filter {
  id: number;
  kind: FilterKind;
  on: boolean;
  values: Record<string, ParamValue>;
}

export function createFilter(kind: FilterKind, id: number): Filter {
  const values: Record<string, ParamValue> = {};
  for (const p of specOf(kind).params) values[p.key] = p.initial;
  return { id, kind, on: true, values };
}

/** A numeric setting, held inside its allowed range. Falls back to the default when the stored value is unusable. */
export function numberOf(filter: Filter, key: string): number {
  for (const p of specOf(filter.kind).params) {
    if (p.key !== key || p.type !== 'range') continue;
    const raw = filter.values ? filter.values[key] : undefined;
    const n = typeof raw === 'number' && isFinite(raw) ? raw : p.initial;
    return Math.min(p.max, Math.max(p.min, n));
  }
  return 0;
}

/** A colour or choice setting. Falls back to the default when the stored value is not one the filter knows. */
export function textOf(filter: Filter, key: string): string {
  for (const p of specOf(filter.kind).params) {
    if (p.key !== key || p.type === 'range') continue;
    const raw = filter.values ? filter.values[key] : undefined;
    if (typeof raw !== 'string') return p.initial;
    if (p.type === 'choice') return p.options.some((o) => o.value === raw) ? raw : p.initial;
    return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : p.initial;
  }
  return '';
}

/** The settings that matter right now: a gradient map hides the colours it does not use, a CMYK halftone its single ink. */
export function paramsOf(filter: Filter): ParamSpec[] {
  const { params } = specOf(filter.kind);
  if (filter.kind === 'gradientmap') return params.slice(0, 1 + numberOf(filter, 'count'));
  if (filter.kind === 'halftone' && textOf(filter, 'inks') === 'cmyk') return params.filter((p) => p.key !== 'ink');
  return params;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** The short readout shown beside a filter's name. */
export function summarise(filter: Filter): string {
  const n = (key: string) => numberOf(filter, key);
  switch (filter.kind) {
    case 'brightness':
    case 'contrast':
    case 'saturation':
    case 'temperature':
      return signed(n('amount'));
    case 'hue':
      return `${signed(n('degrees'))}°`;
    case 'exposure':
      return `${signed(Math.round(n('stops') * 10) / 10)} EV`;
    case 'greyscale':
    case 'sepia':
    case 'sharpen':
    case 'duotone':
    case 'grain':
    case 'vignette':
    case 'scanlines':
      return `${n('amount')}%`;
    case 'invert':
      return '';
    case 'threshold':
      return `${n('level')}%`;
    case 'posterise':
      return `${n('levels')} levels`;
    case 'pixelate':
      return `${n('size')} px`;
    case 'blur':
      return `${n('radius')} px`;
    case 'gradientmap':
      return `${n('count')} colours`;
    case 'shift':
      return `${n('distance')} px`;
    case 'dither': {
      const mono = textOf(filter, 'tones') === 'mono';
      return `${ditherColours(mono, n('levels'))} ${mono ? 'greys' : 'colours'}`;
    }
    case 'halftone':
      return `${n('size')} px · ${n('angle')}°`;
  }
}

/** Move the filter at `index` up (-1) or down (+1). Returns a new list; out-of-range moves return the list unchanged. */
export function moveFilter(list: Filter[], index: number, delta: number): Filter[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return list;
  const next = list.slice();
  const moved = next[index];
  next[index] = next[target];
  next[target] = moved;
  return next;
}

/** Stored stacks are checked before use: unknown kinds are dropped, ids are made unique. */
export function cleanStack(value: unknown): Filter[] {
  if (!Array.isArray(value)) return [];
  const out: Filter[] = [];
  for (const item of value as Array<Partial<Filter> | null>) {
    if (!item || !FILTER_SPECS.some((s) => s.kind === item.kind)) continue;
    const base = createFilter(item.kind as FilterKind, out.length + 1);
    const values: Record<string, ParamValue> = {};
    const stored: Filter = { id: base.id, kind: base.kind, on: item.on !== false, values: (item.values || {}) as Record<string, ParamValue> };
    for (const p of specOf(base.kind).params) values[p.key] = p.type === 'range' ? numberOf(stored, p.key) : textOf(stored, p.key);
    out.push({ id: base.id, kind: base.kind, on: stored.on, values });
  }
  return out;
}

// ---------- Pixel maths ----------

function table(fn: (value: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) out[i] = fn(i);
  return out;
}

function tablesPass(data: Uint8ClampedArray, width: number, height: number, red: Uint8ClampedArray, green: Uint8ClampedArray, blue: Uint8ClampedArray): Pass {
  return rowsPass(height, (y) => {
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      data[i] = red[data[i]];
      data[i + 1] = green[data[i + 1]];
      data[i + 2] = blue[data[i + 2]];
    }
  });
}

/** Multiply each pixel's [r, g, b] by a 3 by 3 matrix given row by row. */
function matrixPass(data: Uint8ClampedArray, width: number, height: number, m: number[]): Pass {
  return rowsPass(height, (y) => {
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      data[i] = m[0] * r + m[1] * g + m[2] * b;
      data[i + 1] = m[3] * r + m[4] * g + m[5] * b;
      data[i + 2] = m[6] * r + m[7] * g + m[8] * b;
    }
  });
}

const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;
const IDENTITY3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const GREY3 = [LR, LG, LB, LR, LG, LB, LR, LG, LB];
/** What a coloured filter in front of the lens lets through to black and white film. */
const LENSES: Record<string, number[]> = { none: [LR, LG, LB], red: [0.9, 0.1, 0], yellow: [0.4, 0.55, 0.05], green: [0.15, 0.75, 0.1], blue: [0, 0.2, 0.8] };
const SEPIA3 = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

const mix3 = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);

/** Contrast as a slope around mid grey: 0 at -100, 1 at 0, steeper without limit towards +100. */
export function contrastSlope(amount: number): number {
  const t = Math.min(100, Math.max(-100, amount)) / 100;
  return Math.min(1e6, Math.tan(((t + 1) * Math.PI) / 4));
}

/** Rotate hue around the grey axis, keeping luma. The matrix from the CSS filter effects specification. */
export function hueMatrix(degrees: number): number[] {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213,
    0.715 - c * 0.715 - s * 0.715,
    0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143,
    0.715 + c * 0.285 + s * 0.14,
    0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787,
    0.715 - c * 0.715 + s * 0.715,
    0.072 + c * 0.928 + s * 0.072,
  ];
}

function thresholdPass(data: Uint8ClampedArray, width: number, height: number, level: number): Pass {
  return rowsPass(height, (y) => {
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      const v = luma(data[i], data[i + 1], data[i + 2]) >= level ? 255 : 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
  });
}

/** Swap each brightness for a colour from a ramp of evenly spaced colours, then mix that with the picture. */
function rampPass(data: Uint8ClampedArray, width: number, height: number, ramp: number[][], amount: number): Pass {
  const last = ramp.length - 1;
  const tables = [0, 1, 2].map((c) =>
    table((l) => {
      const at = (l / 255) * last;
      const k = Math.min(last - 1, Math.floor(at));
      return ramp[k][c] + (ramp[k + 1][c] - ramp[k][c]) * (at - k);
    }),
  );
  return rowsPass(height, (y) => {
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      const l = Math.round(luma(data[i], data[i + 1], data[i + 2]));
      for (let c = 0; c < 3; c++) data[i + c] += (tables[c][l] - data[i + c]) * amount;
    }
  });
}

/** Film grain: strongest in the middle tones, faint in pure black and white. The same image always gets the same grain. */
function grainPass(data: Uint8ClampedArray, width: number, height: number, amount: number, size: number): Pass {
  return rowsPass(height, (y) => {
    const cy = Math.floor(y / size);
    let cx = -1;
    let speck = 0;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      const column = Math.floor(x / size);
      if (column !== cx) {
        cx = column;
        // The sum of two even draws crowds around zero, close enough to a bell curve and much cheaper.
        speck = (cellValue(cx, cy, 0, 11) + cellValue(cx, cy, 1, 11) - 1) * 150 * amount;
      }
      const l = luma(data[i], data[i + 1], data[i + 2]) / 255;
      const v = speck * (0.35 + 2.6 * l * (1 - l));
      data[i] += v;
      data[i + 1] += v;
      data[i + 2] += v;
    }
  });
}

/** Darken towards the corners. `start` is where it begins: 0 the centre, 1 the corner. */
function vignettePass(data: Uint8ClampedArray, width: number, height: number, amount: number, start: number): Pass {
  return rowsPass(height, (y) => {
    const dy = ((y + 0.5) / height) * 2 - 1;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      const dx = ((x + 0.5) / width) * 2 - 1;
      const t = Math.min(1, Math.max(0, (Math.sqrt((dx * dx + dy * dy) / 2) - start) / (1 - start)));
      const keep = 1 - amount * t * t * (3 - 2 * t);
      data[i] *= keep;
      data[i + 1] *= keep;
      data[i + 2] *= keep;
    }
  });
}

/** Slide red to the right and blue to the left, like a badly tuned screen. */
function shiftPass(data: Uint8ClampedArray, width: number, height: number, distance: number): Pass {
  const line = new Uint8ClampedArray(width * 4);
  return rowsPass(height, (y) => {
    const start = y * width * 4;
    line.set(data.subarray(start, start + width * 4));
    for (let x = 0; x < width; x++) {
      data[start + x * 4] = line[Math.max(0, x - distance) * 4];
      data[start + x * 4 + 2] = line[Math.min(width - 1, x + distance) * 4 + 2];
    }
  });
}

function scanlinesPass(data: Uint8ClampedArray, width: number, height: number, spacing: number, amount: number): Pass {
  return rowsPass(height, (y) => {
    if (y % spacing < spacing / 2) return;
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      data[i] *= 1 - amount;
      data[i + 1] *= 1 - amount;
      data[i + 2] *= 1 - amount;
    }
  });
}

/** Replace each block of pixels with its average colour. Transparent pixels do not tint the average. */
function pixelatePass(data: Uint8ClampedArray, width: number, height: number, block: number): Pass {
  return {
    units: Math.ceil(height / block),
    step(from, to) {
      for (let by = from; by < to; by++) {
        const y0 = by * block;
        const y1 = Math.min(height, y0 + block);
        for (let x0 = 0; x0 < width; x0 += block) {
          const x1 = Math.min(width, x0 + block);
          let r = 0;
          let g = 0;
          let b = 0;
          let a = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
              const alpha = data[i + 3];
              r += data[i] * alpha;
              g += data[i + 1] * alpha;
              b += data[i + 2] * alpha;
              a += alpha;
            }
          }
          const count = (y1 - y0) * (x1 - x0);
          const outR = a > 0 ? r / a : 0;
          const outG = a > 0 ? g / a : 0;
          const outB = a > 0 ? b / a : 0;
          const outA = a / count;
          for (let y = y0; y < y1; y++) {
            for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
              data[i] = outR;
              data[i + 1] = outG;
              data[i + 2] = outB;
              data[i + 3] = outA;
            }
          }
        }
      }
    },
  };
}

/** Box blur: every row, then every column, averaged over 2 × radius + 1 pixels. Edges repeat the outermost pixel. */
function blurPass(data: Uint8ClampedArray, width: number, height: number, radius: number): Pass {
  const line = new Float32Array(Math.max(width, height) * 4);
  const span = radius * 2 + 1;
  const blurLine = (start: number, stride: number, count: number) => {
    for (let i = 0, p = start; i < count; i++, p += stride) {
      const alpha = data[p + 3];
      line[i * 4] = data[p] * alpha;
      line[i * 4 + 1] = data[p + 1] * alpha;
      line[i * 4 + 2] = data[p + 2] * alpha;
      line[i * 4 + 3] = alpha;
    }
    const last = count - 1;
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = (k < 0 ? 0 : k > last ? last : k) * 4;
      r += line[j];
      g += line[j + 1];
      b += line[j + 2];
      a += line[j + 3];
    }
    for (let i = 0, p = start; i < count; i++, p += stride) {
      if (a > 0) {
        data[p] = r / a;
        data[p + 1] = g / a;
        data[p + 2] = b / a;
      }
      data[p + 3] = a / span;
      const add = Math.min(last, i + radius + 1) * 4;
      const drop = Math.max(0, i - radius) * 4;
      r += line[add] - line[drop];
      g += line[add + 1] - line[drop + 1];
      b += line[add + 2] - line[drop + 2];
      a += line[add + 3] - line[drop + 3];
    }
  };
  return {
    units: height + width,
    step(from, to) {
      for (let u = from; u < to; u++) {
        if (u < height) blurLine(u * width * 4, 4, width);
        else blurLine((u - height) * 4, width * 4, height);
      }
    },
  };
}

/** Sharpen with the 3 by 3 kernel [0 -a 0; -a 1+4a -a; 0 -a 0]. Keeps untouched copies of the two rows it still needs. */
function sharpenPass(data: Uint8ClampedArray, width: number, height: number, amount: number): Pass {
  const rowBytes = width * 4;
  let above = new Uint8ClampedArray(rowBytes);
  let current = new Uint8ClampedArray(rowBytes);
  return rowsPass(height, (y) => {
    const start = y * rowBytes;
    current.set(data.subarray(start, start + rowBytes));
    if (y === 0) above.set(current);
    const hasBelow = y + 1 < height;
    for (let x = 0; x < width; x++) {
      const i = x * 4;
      const left = (x > 0 ? x - 1 : x) * 4;
      const right = (x < width - 1 ? x + 1 : x) * 4;
      for (let c = 0; c < 3; c++) {
        const below = hasBelow ? data[start + rowBytes + i + c] : current[i + c];
        data[start + i + c] = current[i + c] * (1 + 4 * amount) - amount * (current[left + c] + current[right + c] + above[i + c] + below);
      }
    }
    const swap = above;
    above = current;
    current = swap;
  });
}

/**
 * The work one filter does on an image, ready to run in pieces. The pass writes into `data`.
 * `scale` is the size of `data` relative to the full image (below 1 for a shrunken preview); sizes given in pixels
 * shrink with it so the preview looks like the full-size result.
 */
export function createPass(data: Uint8ClampedArray, width: number, height: number, filter: Filter, scale = 1): Pass {
  const n = (key: string) => numberOf(filter, key);
  switch (filter.kind) {
    case 'brightness': {
      const shift = n('amount') * 2.55;
      const t = table((v) => v + shift);
      return tablesPass(data, width, height, t, t, t);
    }
    case 'contrast': {
      const slope = contrastSlope(n('amount'));
      const t = table((v) => (v - 127.5) * slope + 127.5);
      return tablesPass(data, width, height, t, t, t);
    }
    case 'saturation':
      return matrixPass(data, width, height, mix3(GREY3, IDENTITY3, 1 + n('amount') / 100));
    case 'hue':
      return matrixPass(data, width, height, hueMatrix(n('degrees')));
    case 'exposure': {
      const gain = Math.pow(2, n('stops'));
      const t = table((v) => linearToByte(byteToLinear(v) * gain));
      return tablesPass(data, width, height, t, t, t);
    }
    case 'temperature': {
      const t = n('amount') / 100;
      return tablesPass(data, width, height, table((v) => v * (1 + 0.25 * t)), table((v) => v), table((v) => v * (1 - 0.25 * t)));
    }
    case 'greyscale': {
      const lens = LENSES[textOf(filter, 'lens')];
      return matrixPass(data, width, height, mix3(IDENTITY3, [...lens, ...lens, ...lens], n('amount') / 100));
    }
    case 'sepia':
      return matrixPass(data, width, height, mix3(IDENTITY3, SEPIA3, n('amount') / 100));
    case 'invert': {
      const t = table((v) => 255 - v);
      return tablesPass(data, width, height, t, t, t);
    }
    case 'threshold':
      return thresholdPass(data, width, height, n('level') * 2.55);
    case 'posterise': {
      const steps = n('levels') - 1;
      const t = table((v) => Math.round((v / 255) * steps) * (255 / steps));
      return tablesPass(data, width, height, t, t, t);
    }
    case 'pixelate': {
      const block = Math.round(n('size') * scale);
      return block < 2 ? EMPTY_PASS : pixelatePass(data, width, height, block);
    }
    case 'blur': {
      const radius = Math.round(n('radius') * scale);
      return radius < 1 ? EMPTY_PASS : blurPass(data, width, height, radius);
    }
    case 'sharpen':
      return sharpenPass(data, width, height, n('amount') / 100);
    case 'duotone':
      return rampPass(data, width, height, [hexToBytes(textOf(filter, 'dark')), hexToBytes(textOf(filter, 'light'))], n('amount') / 100);
    case 'gradientmap':
      return rampPass(data, width, height, ['c1', 'c2', 'c3', 'c4', 'c5'].slice(0, n('count')).map((key) => hexToBytes(textOf(filter, key))), 1);
    case 'dither':
      return createDitherPass(data, width, height, {
        method: textOf(filter, 'method') as DitherMethod,
        mono: textOf(filter, 'tones') === 'mono',
        levels: n('levels'),
        cell: Math.max(1, Math.round(n('size') * scale)),
      });
    case 'halftone':
      return createHalftonePass(data, width, height, {
        cell: Math.max(2, n('size') * scale),
        angle: n('angle'),
        shape: textOf(filter, 'shape') as 'dot' | 'line',
        inks: textOf(filter, 'inks') as 'one' | 'cmyk',
        ink: hexToBytes(textOf(filter, 'ink')),
        paper: hexToBytes(textOf(filter, 'paper')),
      });
    case 'grain':
      return grainPass(data, width, height, n('amount') / 100, Math.max(1, Math.round(n('size') * scale)));
    case 'vignette':
      return vignettePass(data, width, height, n('amount') / 100, n('start') / 100);
    case 'shift': {
      const distance = Math.round(n('distance') * scale);
      return distance < 1 ? EMPTY_PASS : shiftPass(data, width, height, distance);
    }
    case 'scanlines':
      return scanlinesPass(data, width, height, Math.max(2, Math.round(n('size') * scale)), n('amount') / 100);
  }
}

/** One filter applied to a copy of the pixels. The input is not changed. */
export function applyFilter(data: Uint8ClampedArray, width: number, height: number, filter: Filter, scale = 1): Uint8ClampedArray {
  const out = data.slice();
  runPass(createPass(out, width, height, filter, scale));
  return out;
}

/** Every switched-on filter of a stack, top to bottom, applied to a copy of the pixels. */
export function applyStack(data: Uint8ClampedArray, width: number, height: number, stack: Filter[], scale = 1): Uint8ClampedArray {
  const out = data.slice();
  for (const filter of stack) if (filter.on) runPass(createPass(out, width, height, filter, scale));
  return out;
}
