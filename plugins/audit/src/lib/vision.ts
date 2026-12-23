// Colour-vision simulation over raw pixels, plus the sizing and placing sums around it. No DOM and no Figma here.
// The matrices are the ones behind simulateVision in @ofp/shared: they are read out of it rather than copied,
// so this fast path can never drift from the single-colour version.
import { simulateVision, type RGB, type VisionType } from '@ofp/shared';

export interface VisionInfo {
  value: VisionType;
  /** Short label for the mode switch. */
  short: string;
  name: string;
  note: string;
}

export const VISION_TYPES: ReadonlyArray<VisionInfo> = [
  { value: 'protanopia', short: 'Protan', name: 'Protanopia', note: 'No working red cones. Reds turn dark, and red, orange and green drift together.' },
  { value: 'deuteranopia', short: 'Deutan', name: 'Deuteranopia', note: 'No working green cones. Red and green are hard to tell apart.' },
  { value: 'tritanopia', short: 'Tritan', name: 'Tritanopia', note: 'No working blue cones. Blue and green drift together, and so do yellow and pink.' },
  { value: 'achromatopsia', short: 'Mono', name: 'Achromatopsia', note: 'No colour vision at all. Only lightness is left.' },
];

export function visionInfo(type: VisionType): VisionInfo {
  return VISION_TYPES.find((v) => v.value === type) as VisionInfo;
}

// sRGB transfer functions (IEC 61966-2-1).
export const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const linearToSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

const matrices: Partial<Record<VisionType, number[]>> = {};

/**
 * The 3 x 3 linear-RGB matrix of a simulation, row by row.
 * simulateVision is linear between its gamma steps, so three probes around a mid grey give its columns exactly.
 * Mid grey keeps every probe inside 0 to 1, where simulateVision does not clamp.
 */
export function visionMatrix(type: VisionType): number[] {
  const cached = matrices[type];
  if (cached) return cached;
  const BASE = 0.4;
  const STEP = 0.2;
  const probe = (r: number, g: number, b: number): number[] => {
    const out = simulateVision({ r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(b) }, type);
    return [srgbToLinear(out.r), srgbToLinear(out.g), srgbToLinear(out.b)];
  };
  const base = probe(BASE, BASE, BASE);
  const cols = [probe(BASE + STEP, BASE, BASE), probe(BASE, BASE + STEP, BASE), probe(BASE, BASE, BASE + STEP)];
  const m: number[] = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) m.push((cols[col][row] - base[row]) / STEP);
  matrices[type] = m;
  return m;
}

const LUT_SIZE = 16384;
let toLinear: Float32Array | null = null;
let toSrgb: Uint8Array | null = null;

function tables(): { lin: Float32Array; enc: Uint8Array } {
  if (!toLinear || !toSrgb) {
    toLinear = new Float32Array(256);
    for (let i = 0; i < 256; i++) toLinear[i] = srgbToLinear(i / 255);
    toSrgb = new Uint8Array(LUT_SIZE + 1);
    for (let i = 0; i <= LUT_SIZE; i++) toSrgb[i] = Math.round(linearToSrgb(i / LUT_SIZE) * 255);
  }
  return { lin: toLinear, enc: toSrgb };
}

/**
 * Simulate pixels `from` (inclusive) to `to` (exclusive) of an RGBA buffer into `out`. Alpha is copied.
 * `src` and `out` may be the same buffer. Call it in slices to keep the UI thread free.
 */
export function simulatePixels(src: ArrayLike<number>, out: Uint8ClampedArray | Uint8Array, type: VisionType, from: number, to: number): void {
  const m = visionMatrix(type);
  const { lin, enc } = tables();
  const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8];
  const end = Math.min(to, Math.floor(src.length / 4)) * 4;
  for (let i = Math.max(0, from) * 4; i < end; i += 4) {
    const r = lin[src[i]];
    const g = lin[src[i + 1]];
    const b = lin[src[i + 2]];
    const nr = m0 * r + m1 * g + m2 * b;
    const ng = m3 * r + m4 * g + m5 * b;
    const nb = m6 * r + m7 * g + m8 * b;
    out[i] = enc[nr <= 0 ? 0 : nr >= 1 ? LUT_SIZE : (nr * LUT_SIZE + 0.5) | 0];
    out[i + 1] = enc[ng <= 0 ? 0 : ng >= 1 ? LUT_SIZE : (ng * LUT_SIZE + 0.5) | 0];
    out[i + 2] = enc[nb <= 0 ? 0 : nb >= 1 ? LUT_SIZE : (nb * LUT_SIZE + 0.5) | 0];
    out[i + 3] = src[i + 3];
  }
}

/** One colour through the same fast path, for tests and swatches. Channels 0 to 1. */
export function simulateColor(c: RGB, type: VisionType): RGB {
  const px = new Uint8ClampedArray([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), 255]);
  simulatePixels(px, px, type, 0, 1);
  return { r: px[0] / 255, g: px[1] / 255, b: px[2] / 255 };
}

/** Pixel ranges that cover `total` pixels in slices of at most `size`. */
export function slices(total: number, size: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const step = Math.max(1, Math.floor(size));
  for (let from = 0; from < total; from += step) out.push([from, Math.min(total, from + step)]);
  return out;
}

export const MAX_SIDE = 2048;

export interface ExportFit {
  scale: number;
  /** Pixel size of the exported image. Neither side passes the cap. */
  width: number;
  height: number;
}

/** The export size for a layer: `baseScale` when it fits, less when a side would pass `maxSide`. */
export function fitExport(width: number, height: number, maxSide = MAX_SIDE, baseScale = 2): ExportFit {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(baseScale, maxSide / w, maxSide / h);
  const pxW = Math.max(1, Math.min(maxSide, Math.floor(w * scale)));
  const pxH = Math.max(1, Math.min(maxSide, Math.round((h * pxW) / w)));
  return { scale: pxW / w, width: pxW, height: pxH };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Two rects collide when they overlap, or sit side by side with less than `gap` between them.
const collides = (a: Rect, b: Rect, gap: number) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where a strip of the given size can sit to the right of `origin` without covering anything.
 * Starts one gap right of the origin and hops past whatever is in the way.
 */
export function freeSpotRight(origin: Rect, size: { width: number; height: number }, obstacles: ReadonlyArray<Rect>, gap: number): { x: number; y: number } {
  const spot: Rect = { x: origin.x + origin.width + gap, y: origin.y, width: size.width, height: size.height };
  // Each hop moves strictly right past one obstacle, so the loop ends after at most one pass per obstacle.
  for (let guard = 0; guard <= obstacles.length; guard++) {
    let moved = false;
    for (const o of obstacles) {
      if (collides(spot, o, gap)) {
        spot.x = o.x + o.width + gap;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x: spot.x, y: spot.y };
}

/** A caption size that stays readable next to frames of very different sizes. */
export function captionSize(frameWidth: number): number {
  return Math.max(12, Math.min(32, Math.round(frameWidth / 40)));
}
