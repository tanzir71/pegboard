// Contrast measured off pixels, for text over photos, gradients and anything else that has no single colour.
// Two pictures of the same place go in: the layer alone, which says where the glyphs are, and the place as it looks.
// What comes out is how the glyphs compare with the pixels right beside them, weakest part first.
import { apca, contrastRatio, luminance, rgbToHex, type RGB } from '@ofp/shared';

export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** Pairs of glyph colour and the pixel beside it, six numbers a pair, 0 to 255. Evenly picked when there are many. */
export interface Measured {
  pairs: number[];
}

/** What the place does to the layer, so letters that cannot be seen there are not measured. */
export interface Place {
  /** Edges of clipping frames that run through the layer. A pixel counts when a·x + b·y + c is 0 or more for each. */
  cuts: ReadonlyArray<readonly [number, number, number]>;
  /** How see-through the frames around it make it, 0 to 1. Null when a blend mode or effect changes its colours. */
  fade: number | null;
}

/** The part of the outline that counts as the weakest: one stray pixel should not decide, a whole letter should. */
export const WEAKEST = 0.05;
const KEEP = 3000;
/** Rounding between two pictures, in steps of 255. */
const SLACK = 16;

const dark: RGB = { r: 0, g: 0, b: 0 };
const light: RGB = { r: 1, g: 1, b: 1 };

/** Null when there are no glyphs to see there or nothing beside them, or when the two pictures do not show the same place. */
export function measureOver(alone: Pixels, seen: Pixels, scale: number, place: Place = { cuts: [], fade: 1 }): Measured | null {
  const w = Math.min(alone.width, seen.width);
  const h = Math.min(alone.height, seen.height);
  if (w < 1 || h < 1 || Math.abs(alone.width - seen.width) > 2 || Math.abs(alone.height - seen.height) > 2) return null;
  const alpha = (x: number, y: number) => alone.data[(y * alone.width + x) * 4 + 3];
  let top = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) top = Math.max(top, alpha(x, y));
  if (top < 8) return null;
  // Edge pixels are part glyph, part background. Only the solid middle has the glyph's own colour.
  const solid = top * 0.9;
  const inside = (x: number, y: number) => place.cuts.every(([a, b, c]) => a * (x + 0.5) + b * (y + 0.5) + c >= 0);
  // A letter under another layer does not have its own colour there. What it lets through can shift it only so far.
  const covered = (x: number, y: number) => {
    if (place.fade === null) return false;
    const i = (y * alone.width + x) * 4;
    const j = (y * seen.width + x) * 4;
    const a = (alone.data[i + 3] / 255) * place.fade;
    for (let k = 0; k < 3; k++) {
      const least = alone.data[i + k] * a;
      if (seen.data[j + k] < least - SLACK || seen.data[j + k] > least + 255 * (1 - a) + SLACK) return true;
    }
    return false;
  };
  const glyph = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha(x, y) >= solid && inside(x, y) && !covered(x, y)) glyph[y * w + x] = 1;

  // Running sums of "a glyph is here", so "is one near" is four lookups per pixel.
  const sums = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      if (glyph[y * w + x]) row++;
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const reach = Math.max(2, Math.round(scale * 2));
  const near = (x: number, y: number) => {
    const x0 = Math.max(0, x - reach);
    const y0 = Math.max(0, y - reach);
    const x1 = Math.min(w, x + reach + 1);
    const y1 = Math.min(h, y + reach + 1);
    return sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0] > 0;
  };

  // The glyph colour is averaged per block, so a gradient or faded text is compared with what is next to it.
  const block = Math.max(16, Math.round(scale * 16));
  const across = Math.ceil(w / block);
  const blocks = new Float64Array(across * Math.ceil(h / block) * 4);
  const all = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!glyph[y * w + x]) continue;
      const from = (y * seen.width + x) * 4;
      const to = (Math.floor(y / block) * across + Math.floor(x / block)) * 4;
      for (let k = 0; k < 3; k++) {
        blocks[to + k] += seen.data[from + k];
        all[k] += seen.data[from + k];
      }
      blocks[to + 3]++;
      all[3]++;
    }
  }

  const beside: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha(x, y) <= 2 && near(x, y) && inside(x, y)) beside.push(y * w + x);
  if (beside.length === 0) return null;
  const pairs: number[] = [];
  const step = Math.max(1, beside.length / KEEP);
  for (let i = 0; i < beside.length; i += step) {
    const at = beside[Math.floor(i)];
    const x = at % w;
    const y = Math.floor(at / w);
    const cell = (Math.floor(y / block) * across + Math.floor(x / block)) * 4;
    const has = blocks[cell + 3] >= 4;
    for (let k = 0; k < 3; k++) pairs.push(has ? blocks[cell + k] / blocks[cell + 3] : all[k] / all[3]);
    const from = (y * seen.width + x) * 4;
    pairs.push(seen.data[from], seen.data[from + 1], seen.data[from + 2]);
  }
  return { pairs };
}

const rgbAt = (list: ReadonlyArray<number>, i: number): RGB => ({ r: list[i] / 255, g: list[i + 1] / 255, b: list[i + 2] / 255 });
const mix = (a: RGB, b: RGB, t: number): RGB => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t });

/** The ratio the weakest part reaches, with the text or the background swapped for something else. */
function weakest(m: Measured, change: (fg: RGB, bg: RGB) => [RGB, RGB]): number {
  const ratios: number[] = [];
  for (let i = 0; i < m.pairs.length; i += 6) {
    const [fg, bg] = change(rgbAt(m.pairs, i), rgbAt(m.pairs, i + 3));
    ratios.push(contrastRatio(fg, bg));
  }
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor((ratios.length - 1) * WEAKEST)];
}

export interface MeasuredReading {
  /** At the weakest 5% of the outline. This is what the layer is judged by. */
  low: number;
  /** Half of the outline is better than this. */
  mid: number;
  /** The two colours at the weakest part. */
  fg: string;
  bg: string;
  lc: number;
}

export function readMeasured(m: Measured): MeasuredReading {
  const order: Array<[number, number]> = [];
  for (let i = 0; i < m.pairs.length; i += 6) order.push([contrastRatio(rgbAt(m.pairs, i), rgbAt(m.pairs, i + 3)), i]);
  order.sort((a, b) => a[0] - b[0]);
  const [low, at] = order[Math.floor((order.length - 1) * WEAKEST)];
  const fg = rgbAt(m.pairs, at);
  const bg = rgbAt(m.pairs, at + 3);
  return { low, mid: order[Math.floor((order.length - 1) / 2)][0], fg: rgbToHex(fg), bg: rgbToHex(bg), lc: apca(fg, bg) };
}

/** How much of the outline stays under a ratio, 0 to 1. */
export function shareUnder(m: Measured, need: number): number {
  let under = 0;
  for (let i = 0; i < m.pairs.length; i += 6) if (contrastRatio(rgbAt(m.pairs, i), rgbAt(m.pairs, i + 3)) < need) under++;
  return under / (m.pairs.length / 6);
}

export interface Advice {
  /** A plain layer between the text and what is behind it that makes the text pass, or null when none can. */
  veil: { colour: 'black' | 'white'; opacity: number } | null;
  /** What plain white or black text would reach, whichever is better. */
  text: { colour: 'black' | 'white'; ratio: number };
}

/** Two things that help text over a picture: a see-through layer behind it, or plain white or black text. Worked out on the pixels. */
export function adviseOver(m: Measured, need: number): Advice {
  let lum = 0;
  for (let i = 0; i < m.pairs.length; i += 6) lum += luminance(rgbAt(m.pairs, i));
  const isLight = lum / (m.pairs.length / 6) > 0.18;
  let veil: Advice['veil'] = null;
  for (let p = 5; p <= 100 && !veil; p += 5) if (weakest(m, (fg, bg) => [fg, mix(bg, isLight ? dark : light, p / 100)]) >= need) veil = { colour: isLight ? 'black' : 'white', opacity: p };
  const white = weakest(m, (_fg, bg) => [light, bg]);
  const black = weakest(m, (_fg, bg) => [dark, bg]);
  return { veil, text: white >= black ? { colour: 'white', ratio: white } : { colour: 'black', ratio: black } };
}

/** A frame that cuts off what runs over its edge: its place on the page and its size. */
export interface Clipper {
  transform: Transform;
  width: number;
  height: number;
}

/** The edges of clipping frames that run through a box, for the pixels of a picture of that box. */
export function cutsThrough(box: { x: number; y: number; width: number; height: number }, clippers: ReadonlyArray<Clipper>, scale: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const { transform, width, height } of clippers) {
    const [[a, c, e], [b, d, f]] = transform;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-9) continue;
    // Page to frame: u runs along the frame's width, v along its height.
    const u = [d / det, -c / det, (c * (f - box.y) - d * (e - box.x)) / det];
    const v = [-b / det, a / det, (b * (e - box.x) - a * (f - box.y)) / det];
    for (const [p, q, r] of [u, [-u[0], -u[1], width - u[2]], v, [-v[0], -v[1], height - v[2]]]) {
      const lowest = Math.min(0, p * box.width) + Math.min(0, q * box.height) + r;
      if (lowest < -0.5) out.push([p / scale, q / scale, r]);
    }
  }
  return out;
}
