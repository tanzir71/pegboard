// Picks the colours a trace will use. Median cut proposes a palette; a few rounds of averaging settle it.
// See-through pixels never vote: they get one fully transparent entry of their own.
import { hash32 } from './random';

export interface PaletteColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Alpha below this counts as see-through. */
export const ALPHA_CUTOFF = 128;
const MAX_SAMPLES = 40000;

/**
 * A copy in which every pixel is either fully opaque or fully see-through (and then black).
 * A tracer compares colours by plain distance, so half-transparent edge pixels would otherwise land on the wrong colour.
 */
export function hardenAlpha(data: Uint8ClampedArray): { data: Uint8ClampedArray; clear: number } {
  const out = new Uint8ClampedArray(data.length);
  let clear = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < ALPHA_CUTOFF) {
      clear++;
    } else {
      out[i] = data[i];
      out[i + 1] = data[i + 1];
      out[i + 2] = data[i + 2];
      out[i + 3] = 255;
    }
  }
  return { data: out, clear };
}

/** Opaque pixels packed as 0xRRGGBB, thinned out evenly when the image is large. */
export function sampleOpaque(data: Uint8ClampedArray): Uint32Array {
  const total = data.length >> 2;
  const stride = Math.max(1, Math.floor(total / MAX_SAMPLES));
  const picked: number[] = [];
  for (let p = 0; p < total; p += stride) {
    // A fixed step can line up with the image width and only ever see one column, so each step is jittered.
    const i = Math.min(total - 1, p + (stride > 1 ? hash32(p) % stride : 0)) * 4;
    if (data[i + 3] >= ALPHA_CUTOFF) picked.push((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  }
  return Uint32Array.from(picked);
}

interface Box {
  lo: number;
  hi: number;
  /** Bit shift of the channel with the widest spread: 16 red, 8 green, 0 blue. */
  shift: number;
  range: number;
}

function measure(px: Uint32Array, lo: number, hi: number): Box {
  let shift = 16;
  let range = -1;
  for (let s = 16; s >= 0; s -= 8) {
    let min = 255;
    let max = 0;
    for (let i = lo; i < hi; i++) {
      const v = (px[i] >> s) & 255;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (max - min > range) {
      range = max - min;
      shift = s;
    }
  }
  return { lo, hi, shift, range };
}

function mean(px: Uint32Array, lo: number, hi: number): PaletteColor {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = lo; i < hi; i++) {
    r += (px[i] >> 16) & 255;
    g += (px[i] >> 8) & 255;
    b += px[i] & 255;
  }
  const n = Math.max(1, hi - lo);
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n), a: 255 };
}

/** Split the colours into at most `count` boxes, always cutting the widest box at its median, and average each box. */
export function medianCut(samples: Uint32Array, count: number): PaletteColor[] {
  if (samples.length === 0 || count < 1) return [];
  const px = samples.slice();
  const boxes: Box[] = [measure(px, 0, px.length)];
  while (boxes.length < count) {
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i++) {
      const score = boxes[i].range * boxes[i].range * (boxes[i].hi - boxes[i].lo);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) break; // every box holds a single colour
    const box = boxes[best];
    const shift = box.shift;
    const part = px.subarray(box.lo, box.hi);
    part.sort((p, q) => ((p >> shift) & 255) - ((q >> shift) & 255));
    // Cut at the median, nudged to the nearest place where the value actually changes.
    const mid = part.length >> 1;
    const same = (i: number) => ((part[i] >> shift) & 255) === ((part[i - 1] >> shift) & 255);
    let up = Math.max(1, mid);
    while (up < part.length && same(up)) up++;
    let down = Math.max(1, mid);
    while (down > 0 && same(down)) down--;
    let cut: number;
    if (up >= part.length) cut = down;
    else if (down <= 0) cut = up;
    else cut = up - mid <= mid - down ? up : down;
    boxes.splice(best, 1, measure(px, box.lo, box.lo + cut), measure(px, box.lo + cut, box.hi));
  }
  return boxes.map((b) => mean(px, b.lo, b.hi));
}

/** Move each palette colour to the average of the samples closest to it. Colours that win no sample stay put. */
export function settle(samples: Uint32Array, palette: PaletteColor[], rounds = 2): PaletteColor[] {
  let current = palette.map((c) => ({ r: c.r, g: c.g, b: c.b, a: c.a }));
  for (let round = 0; round < rounds; round++) {
    const sums = current.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < samples.length; i++) {
      const r = (samples[i] >> 16) & 255;
      const g = (samples[i] >> 8) & 255;
      const b = samples[i] & 255;
      let nearest = 0;
      let distance = Infinity;
      for (let k = 0; k < current.length; k++) {
        const d = Math.abs(current[k].r - r) + Math.abs(current[k].g - g) + Math.abs(current[k].b - b);
        if (d < distance) {
          distance = d;
          nearest = k;
        }
      }
      const sum = sums[nearest];
      sum[0] += r;
      sum[1] += g;
      sum[2] += b;
      sum[3]++;
    }
    current = current.map((c, k) => (sums[k][3] === 0 ? c : { r: Math.round(sums[k][0] / sums[k][3]), g: Math.round(sums[k][1] / sums[k][3]), b: Math.round(sums[k][2] / sums[k][3]), a: 255 }));
  }
  return current;
}

export interface TracePalette {
  colors: PaletteColor[];
  /** Index of the fully transparent entry, or -1 when the image has no see-through pixels. */
  clearIndex: number;
}

/**
 * Up to `count` visible colours for an image, plus one transparent entry when the image has see-through pixels.
 * Fewer colours come back when the image does not hold that many.
 */
export function buildPalette(data: Uint8ClampedArray, count: number): TracePalette {
  const samples = sampleOpaque(data);
  const colors = settle(samples, medianCut(samples, Math.max(1, Math.round(count))));
  let clearIndex = -1;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < ALPHA_CUTOFF) {
      clearIndex = colors.length;
      colors.push({ r: 0, g: 0, b: 0, a: 0 });
      break;
    }
  }
  return { colors, clearIndex };
}
