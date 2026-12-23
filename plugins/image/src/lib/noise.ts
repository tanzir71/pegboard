// Noise tiles. Everything is built on a grid of random values that wraps around, so the left edge of a tile
// continues its right edge and the top continues the bottom.
import { cellValue, toGaussian } from './random';

export type NoiseKind = 'uniform' | 'gaussian' | 'clouds';
export type NoiseBlend = 'OVERLAY' | 'SOFT_LIGHT' | 'MULTIPLY' | 'SCREEN';
/** Which grey leaves the layer below unchanged: mid for overlay and soft light, white for multiply, black for screen. */
export type NoiseBase = 'mid' | 'light' | 'dark';

export interface NoiseOptions {
  kind: NoiseKind;
  /** Tile side in pixels: 128, 256 or 512. */
  size: number;
  /** A separate pattern per channel. Otherwise greys. */
  colour: boolean;
  /** 0 to 100. How far the noise moves away from the neutral grey. */
  intensity: number;
  /** 1 to 16. Grain size in pixels; for clouds, the size of the largest shapes. */
  scale: number;
  /** -100 to 100. */
  contrast: number;
  /** 1 to 6 layers of detail. Clouds only. */
  octaves: number;
  seed: number;
  base: NoiseBase;
}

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

/** A cells by cells grid of random values from 0 to 1. With `gaussian`, values crowd around one half. */
export function lattice(cells: number, channel: number, seed: number, gaussian: boolean): Float32Array {
  const out = new Float32Array(cells * cells);
  for (let y = 0; y < cells; y++) {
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
export function sampleLattice(values: Float32Array, cells: number, u: number, v: number, smooth: boolean): number {
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  let fx = u - x0;
  let fy = v - y0;
  if (smooth) {
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
  }
  const xa = ((x0 % cells) + cells) % cells;
  const ya = ((y0 % cells) + cells) % cells;
  const xb = (xa + 1) % cells;
  const yb = (ya + 1) % cells;
  const top = values[ya * cells + xa] + (values[ya * cells + xb] - values[ya * cells + xa]) * fx;
  const bottom = values[yb * cells + xa] + (values[yb * cells + xb] - values[yb * cells + xa]) * fx;
  return top + (bottom - top) * fy;
}

/** How many grid cells span the tile for the coarsest layer. Clouds keep at least two, or the tile would be one flat tone. */
export function baseCells(options: Pick<NoiseOptions, 'kind' | 'size' | 'scale'>): number {
  const scale = Math.min(16, Math.max(1, options.scale));
  const cellPx = options.kind === 'clouds' ? scale * 16 : scale;
  return Math.min(options.size, Math.max(options.kind === 'clouds' ? 2 : 1, Math.round(options.size / cellPx)));
}

/** One channel of noise before contrast and intensity: size by size values from 0 to 1. */
export function noiseField(options: NoiseOptions, channel: number): Float32Array {
  const size = options.size;
  const out = new Float32Array(size * size);
  const cells = baseCells(options);

  if (options.kind !== 'clouds') {
    const grid = lattice(cells, channel, options.seed, options.kind === 'gaussian');
    if (cells === size) return grid;
    const step = cells / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] = sampleLattice(grid, cells, x * step, y * step, false);
    return out;
  }

  let weight = 0;
  let amplitude = 1;
  const octaves = Math.min(6, Math.max(1, Math.round(options.octaves)));
  for (let octave = 0, n = cells; octave < octaves && n <= size; octave++, n *= 2, amplitude *= 0.5) {
    const grid = lattice(n, channel + octave * 7, options.seed, false);
    const step = n / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] += sampleLattice(grid, n, x * step, y * step, true) * amplitude;
    weight += amplitude;
  }
  // Layered noise bunches up around the middle; stretch it so the clouds use the whole range.
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, 0.5 + (out[i] / weight - 0.5) * 1.8));
  return out;
}

/** The finished tile as RGBA bytes, fully opaque. */
export function renderNoise(options: NoiseOptions): Uint8ClampedArray {
  const size = options.size;
  const data = new Uint8ClampedArray(size * size * 4);
  const gain = contrastGain(options.contrast);
  const strength = Math.min(100, Math.max(0, options.intensity)) / 100;
  const channels = options.colour ? 3 : 1;
  for (let c = 0; c < channels; c++) {
    const field = noiseField(options, c);
    for (let i = 0; i < field.length; i++) {
      const u = Math.min(1, Math.max(0, 0.5 + (field[i] - 0.5) * gain));
      let v: number;
      if (options.base === 'light') v = 1 - u * strength;
      else if (options.base === 'dark') v = u * strength;
      else v = 0.5 + (u - 0.5) * strength;
      const byte = v * 255;
      if (options.colour) {
        data[i * 4 + c] = byte;
      } else {
        data[i * 4] = byte;
        data[i * 4 + 1] = byte;
        data[i * 4 + 2] = byte;
      }
    }
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return data;
}

/** Everything the Noise panel remembers: the tile and how it is laid over a layer. */
export interface NoiseSettings {
  kind: NoiseKind;
  size: number;
  colour: boolean;
  intensity: number;
  scale: number;
  contrast: number;
  octaves: number;
  seed: number;
  blend: NoiseBlend;
  /** 0 to 100. */
  opacity: number;
  /** A new rectangle over the layer, or one more fill on the layer itself. */
  mode: 'layer' | 'fill';
  /** 2 draws the tile at half size, for sharp grain in 2x exports. */
  density: 1 | 2;
}

export const DEFAULT_NOISE: NoiseSettings = { kind: 'gaussian', size: 256, colour: false, intensity: 60, scale: 1, contrast: 0, octaves: 4, seed: 1, blend: 'OVERLAY', opacity: 40, mode: 'layer', density: 1 };

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanNoise(value: unknown): NoiseSettings {
  const base = DEFAULT_NOISE;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<NoiseSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(Math.min(hi, Math.max(lo, raw))) : fallback);
  const kinds: NoiseKind[] = ['uniform', 'gaussian', 'clouds'];
  const blends: NoiseBlend[] = ['OVERLAY', 'SOFT_LIGHT', 'MULTIPLY', 'SCREEN'];
  return {
    kind: kinds.indexOf(v.kind as NoiseKind) === -1 ? base.kind : (v.kind as NoiseKind),
    size: TILE_SIZES.indexOf(v.size as number) === -1 ? base.size : (v.size as number),
    colour: v.colour === true,
    intensity: n(v.intensity, 0, 100, base.intensity),
    scale: n(v.scale, 1, 16, base.scale),
    contrast: n(v.contrast, -100, 100, base.contrast),
    octaves: n(v.octaves, 1, 6, base.octaves),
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
    seed: settings.seed,
    base: baseForBlend(settings.blend),
  };
}
