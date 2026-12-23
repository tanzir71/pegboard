// Noise tiles. Everything is built on a grid of random values that wraps around, so the left edge of a tile
// continues its right edge and the top continues the bottom.
import { BLUE_SIDE, blueNoise } from './blue-noise';
import { cellValue, toGaussian } from './random';
import { hexToBytes } from './raster';

export type NoiseKind = 'uniform' | 'gaussian' | 'even' | 'halftone' | 'clouds' | 'ridges' | 'lines';
export type NoiseDirection = 'x' | 'y' | 'both';
export type NoiseBlend = 'OVERLAY' | 'SOFT_LIGHT' | 'MULTIPLY' | 'SCREEN';
/** Which grey leaves the layer below unchanged: mid for overlay and soft light, white for multiply, black for screen. */
export type NoiseBase = 'mid' | 'light' | 'dark';

export interface NoiseOptions {
  kind: NoiseKind;
  /** Tile side in pixels: 128, 256 or 512. */
  size: number;
  /** 0 to 100: how far red, green and blue go their own way. 0 is grey, 100 a separate pattern for each. */
  colour: number;
  /** 0 to 100. How far the noise moves away from the neutral grey. */
  intensity: number;
  /** 1 to 16. Grain size in pixels; for clouds, the size of the largest shapes. */
  scale: number;
  /** -100 to 100. */
  contrast: number;
  /** 1 to 6 layers of detail. Clouds only. */
  octaves: number;
  /** 1 to 100: how much of the tile the marks cover. At 50 nothing is shifted; low values leave a few specks. Multiply and Screen only. */
  coverage: number;
  /** 1 to 64: how many times longer than wide each grain is. */
  stretch: number;
  /** 0 to 100: how far the shapes are pushed about, which turns rings into veins. Clouds and ridges only. */
  warp: number;
  /** Which way grains are stretched. "both" weaves the two together. */
  direction: NoiseDirection;
  /** "#RRGGBB" for coloured marks, or '' for plain ones. Multiply and Screen only. */
  tint: string;
  seed: number;
  base: NoiseBase;
}

/** Clouds and ridges are soft shapes built from several layers; the other kinds are grain. */
export const isCloudy = (kind: NoiseKind) => kind === 'clouds' || kind === 'ridges';

export const TILE_SIZES = [128, 256, 512];

export function baseForBlend(blend: NoiseBlend): NoiseBase {
  if (blend === 'MULTIPLY') return 'light';
  if (blend === 'SCREEN') return 'dark';
  return 'mid';
}

/** How much contrast stretches values around one half: 0 at -100, 1 at 0, steeper towards +100. */
export function contrastGain(contrast: number): number {
  const t = Math.min(99, Math.max(-100, contrast)) / 100;
  return Math.tan(((t + 1) * Math.PI) / 4);
}

/** A grid of random values from 0 to 1, square unless `rows` says otherwise. With `gaussian`, values crowd around one half. */
export function lattice(cells: number, channel: number, seed: number, gaussian: boolean, rows = cells): Float32Array {
  const out = new Float32Array(cells * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cells; x++) {
      const u = cellValue(x, y, channel, seed);
      if (!gaussian) {
        out[y * cells + x] = u;
      } else {
        const g = toGaussian(u, cellValue(x, y, channel + 101, seed));
        out[y * cells + x] = Math.min(1, Math.max(0, 0.5 + g * 0.2));
      }
    }
  }
  return out;
}

/**
 * Read a grid between its cells. `u` and `v` are in cells and wrap around, so u and u + cells give the same value.
 * `smooth` eases between cells (soft blobs); without it the blend is straight.
 */
export function sampleLattice(values: Float32Array, cells: number, u: number, v: number, smooth: boolean, rows = cells): number {
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  let fx = u - x0;
  let fy = v - y0;
  if (smooth) {
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
  }
  const xa = ((x0 % cells) + cells) % cells;
  const ya = ((y0 % rows) + rows) % rows;
  const xb = (xa + 1) % cells;
  const yb = (ya + 1) % rows;
  const top = values[ya * cells + xa] + (values[ya * cells + xb] - values[ya * cells + xa]) * fx;
  const bottom = values[yb * cells + xa] + (values[yb * cells + xb] - values[yb * cells + xa]) * fx;
  return top + (bottom - top) * fy;
}

/** How many grid cells span the tile for the coarsest layer. Clouds keep at least two, or the tile would be one flat tone. */
export function baseCells(options: Pick<NoiseOptions, 'kind' | 'size' | 'scale'>): number {
  const scale = Math.min(16, Math.max(1, options.scale));
  const cloudy = isCloudy(options.kind);
  const cellPx = cloudy ? scale * 16 : scale;
  return Math.min(options.size, Math.max(cloudy ? 2 : 1, Math.round(options.size / cellPx)));
}

/** A size by size picture of a grid that is `cols` by `rows` cells. Whole numbers of cells are what lets a tile repeat. */
function spread(size: number, grid: Float32Array, cols: number, rows: number, smooth: boolean, put: (i: number, v: number) => void): void {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) put(y * size + x, sampleLattice(grid, cols, (x * cols) / size, (y * rows) / size, smooth, rows));
}

/** One channel of noise before contrast and intensity: size by size values from 0 to 1. */
export function noiseField(options: NoiseOptions, channel: number): Float32Array {
  const { size, kind } = options;
  const out = new Float32Array(size * size);
  const cells = baseCells(options);
  const stretch = Math.min(64, Math.max(1, options.stretch));
  const long = Math.max(1, Math.round(cells / stretch));

  if (kind === 'lines') {
    // Rows of 2, 4, 8 or 16 px: the periods that divide every tile size.
    const period = Math.pow(2, Math.min(4, Math.max(1, Math.round(Math.log2(Math.max(1, options.scale))))));
    for (let i = 0; i < out.length; i++) {
      const at = options.direction === 'y' ? i % size : Math.floor(i / size);
      out[i] = at % period < period / 2 ? 1 : 0;
    }
    return out;
  }

  if (kind === 'even') {
    // Specks that keep their distance. Grains of 1, 2, 4 or 8 px, at least 64 across, or the tile would not repeat.
    const cell = Math.min(size / BLUE_SIDE, Math.pow(2, Math.round(Math.log2(Math.max(1, options.scale)))));
    const map = blueNoise();
    const turn = (n: number) => Math.floor(cellValue(n, channel, 31, options.seed) * BLUE_SIDE);
    const [dx, dy] = [turn(1), turn(2)];
    for (let y = 0; y < size; y++) {
      const row = ((Math.floor(y / cell) + dy) % BLUE_SIDE) * BLUE_SIDE;
      for (let x = 0; x < size; x++) out[y * size + x] = map[row + ((Math.floor(x / cell) + dx) % BLUE_SIDE)];
    }
    return out;
  }

  if (kind === 'halftone') {
    // A printer's screen at 45 degrees over soft clouds: the darker the cloud, the larger the dot.
    const cloud = noiseField({ ...options, kind: 'clouds', scale: size / 64, stretch: 1, warp: 0 }, channel);
    const dots = Math.max(2, Math.round(size / (3 + 2 * Math.max(1, options.scale))));
    const step = (2 * Math.PI * dots) / size;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const screen = 0.5 + (Math.cos((x + y) * step) + Math.cos((x - y) * step)) / 4;
        out[y * size + x] = (cloud[y * size + x] + screen) / 2;
      }
    }
    return out;
  }

  if (!isCloudy(kind)) {
    const grain = (cols: number, rows: number, c: number): Float32Array => {
      const grid = lattice(cols, c, options.seed, kind === 'gaussian', rows);
      if (cols === size && rows === size) return grid;
      const field = new Float32Array(size * size);
      spread(size, grid, cols, rows, false, (i, v) => (field[i] = v));
      return field;
    };
    if (stretch === 1) return grain(cells, cells, channel);
    if (options.direction === 'x') return grain(long, cells, channel);
    if (options.direction === 'y') return grain(cells, long, channel);
    const across = grain(long, cells, channel);
    const down = grain(cells, long, channel + 50);
    // Averaging two fields flattens them; the square root of a half brings the strength back.
    for (let i = 0; i < out.length; i++) out[i] = 0.5 + (across[i] + down[i] - 1) * Math.SQRT1_2;
    return out;
  }

  let weight = 0;
  let amplitude = 1;
  const ridged = kind === 'ridges';
  const octaves = Math.min(6, Math.max(1, Math.round(options.octaves)));
  let cols = options.direction === 'x' ? long : cells;
  let rows = options.direction === 'y' ? long : cells;
  for (let octave = 0; octave < octaves && Math.max(cols, rows) <= size; octave++, cols *= 2, rows *= 2, amplitude *= 0.5) {
    const grid = lattice(cols, channel + octave * 7, options.seed, false, rows);
    // Ridges fold each layer over at its middle, which leaves thin bright crests.
    spread(size, grid, cols, rows, true, (i, v) => (out[i] += (ridged ? 1 - Math.abs(2 * v - 1) : v) * amplitude));
    weight += amplitude;
  }
  // Layered noise bunches up around the middle; stretch it so the clouds use the whole range. Ridges already do.
  for (let i = 0; i < out.length; i++) out[i] = ridged ? out[i] / weight : Math.min(1, Math.max(0, 0.5 + (out[i] / weight - 0.5) * 1.8));
  return options.warp > 0 ? warped(out, options, channel) : out;
}

/** Read a field at places pushed about by two soft clouds of their own. Everything wraps, so the tile still repeats. */
function warped(field: Float32Array, options: NoiseOptions, channel: number): Float32Array {
  const { size, seed } = options;
  const out = new Float32Array(size * size);
  const reach = (Math.min(100, options.warp) / 100) * size * WARP_REACH;
  const push = (from: number): Float32Array => {
    const sum = new Float32Array(size * size);
    [3, 6, 12].forEach((cells, i) => {
      const grid = lattice(cells, from + i, seed, false);
      spread(size, grid, cells, cells, true, (at, v) => (sum[at] += (v - 0.5) / (1 << i)));
    });
    return sum;
  };
  const dx = push(channel + 211);
  const dy = push(channel + 223);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      out[i] = sampleLattice(field, size, x + dx[i] * reach, y + dy[i] * reach, false);
    }
  }
  return out;
}

/** The furthest a full warp moves anything, as a share of the tile. */
const WARP_REACH = 0.6;

/** Fields for red, green and blue. In between grey and full colour, one shared pattern is mixed with one per channel. */
function channelFields(options: NoiseOptions): Float32Array[] {
  const share = Math.min(100, Math.max(0, options.colour)) / 100;
  if (share === 0) return [noiseField(options, 0)];
  const own = [0, 1, 2].map((c) => noiseField(options, c));
  if (share === 1) return own;
  const shared = noiseField(options, 3);
  // Mixing two patterns flattens them; dividing by this brings the strength back.
  const strength = Math.sqrt((1 - share) * (1 - share) + share * share);
  for (const field of own) for (let i = 0; i < field.length; i++) field[i] = 0.5 + ((shared[i] - 0.5) * (1 - share) + (field[i] - 0.5) * share) / strength;
  return own;
}

/** The value contrast pushes away from: the middle, or the value only `coverage` percent of the tile lies above. */
export function pivotFor(field: Float32Array, coverage: number): number {
  if (coverage === 50) return 0.5;
  const sorted = Float32Array.from(field).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * (1 - coverage / 100))))];
}

/** The finished tile as RGBA bytes, fully opaque. */
export function renderNoise(options: NoiseOptions): Uint8ClampedArray {
  const size = options.size;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  const gain = contrastGain(options.contrast);
  const strength = Math.min(100, Math.max(0, options.intensity)) / 100;
  const plain = options.base === 'mid';
  const mark = !plain && options.tint ? hexToBytes(options.tint).map((v) => v / 255) : options.base === 'light' ? [0, 0, 0] : [1, 1, 1];
  const fields = channelFields(options);
  fields.forEach((field, c) => {
    const pivot = plain ? 0.5 : pivotFor(field, options.coverage);
    const targets = fields.length > 1 ? [c] : [0, 1, 2];
    for (let i = 0; i < field.length; i++) {
      const u = Math.min(1, Math.max(0, 0.5 + (field[i] - pivot) * gain));
      for (const k of targets) {
        let v: number;
        if (options.base === 'light') v = 1 - u * strength * (1 - mark[k]);
        else if (options.base === 'dark') v = u * strength * mark[k];
        else v = 0.5 + (u - 0.5) * strength;
        data[i * 4 + k] = v * 255;
      }
    }
  });
  return data;
}

/** Everything the Noise panel remembers: the tile and how it is laid over a layer. */
export interface NoiseSettings {
  kind: NoiseKind;
  size: number;
  colour: number;
  intensity: number;
  scale: number;
  contrast: number;
  octaves: number;
  coverage: number;
  stretch: number;
  warp: number;
  direction: NoiseDirection;
  tint: string;
  seed: number;
  blend: NoiseBlend;
  /** 0 to 100. */
  opacity: number;
  /** A new rectangle over the layer, or one more fill on the layer itself. */
  mode: 'layer' | 'fill';
  /** 2 draws the tile at half size, for sharp grain in 2x exports. */
  density: 1 | 2;
}

export const DEFAULT_NOISE: NoiseSettings = { kind: 'gaussian', size: 512, colour: 0, intensity: 60, scale: 2, contrast: 0, octaves: 4, coverage: 50, stretch: 1, warp: 0, direction: 'x', tint: '', seed: 1, blend: 'OVERLAY', opacity: 45, mode: 'layer', density: 1 };

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanNoise(value: unknown): NoiseSettings {
  const base = DEFAULT_NOISE;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<NoiseSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(Math.min(hi, Math.max(lo, raw))) : fallback);
  const kinds: NoiseKind[] = ['uniform', 'gaussian', 'even', 'halftone', 'clouds', 'ridges', 'lines'];
  const blends: NoiseBlend[] = ['OVERLAY', 'SOFT_LIGHT', 'MULTIPLY', 'SCREEN'];
  return {
    kind: kinds.indexOf(v.kind as NoiseKind) === -1 ? base.kind : (v.kind as NoiseKind),
    size: TILE_SIZES.indexOf(v.size as number) === -1 ? base.size : (v.size as number),
    // Colour used to be on or off.
    colour: (v.colour as unknown) === true ? 100 : n(v.colour, 0, 100, base.colour),
    intensity: n(v.intensity, 0, 100, base.intensity),
    scale: n(v.scale, 1, 16, base.scale),
    contrast: n(v.contrast, -100, 100, base.contrast),
    octaves: n(v.octaves, 1, 6, base.octaves),
    coverage: n(v.coverage, 1, 100, base.coverage),
    stretch: n(v.stretch, 1, 64, base.stretch),
    warp: n(v.warp, 0, 100, base.warp),
    direction: v.direction === 'y' || v.direction === 'both' ? v.direction : 'x',
    tint: typeof v.tint === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.tint) ? v.tint.toUpperCase() : '',
    seed: n(v.seed, 0, 99999, base.seed),
    blend: blends.indexOf(v.blend as NoiseBlend) === -1 ? base.blend : (v.blend as NoiseBlend),
    opacity: n(v.opacity, 0, 100, base.opacity),
    mode: v.mode === 'fill' ? 'fill' : 'layer',
    density: v.density === 2 ? 2 : 1,
  };
}

/** The tile options for a set of panel settings: the neutral grey follows the blend mode. */
export function tileOptions(settings: NoiseSettings): NoiseOptions {
  return {
    kind: settings.kind,
    size: settings.size,
    colour: settings.colour,
    intensity: settings.intensity,
    scale: settings.scale,
    contrast: settings.contrast,
    octaves: settings.octaves,
    coverage: settings.coverage,
    stretch: settings.stretch,
    warp: settings.warp,
    direction: settings.direction,
    tint: settings.tint,
    seed: settings.seed,
    base: baseForBlend(settings.blend),
  };
}
