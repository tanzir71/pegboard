// Writes an animated GIF (GIF89a) from still pictures: each frame gets its own palette, and only the part that
// changed since the frame before is stored. Pictures must be opaque; put them on a background first.
import { reduceColours } from './png';

export interface GifOptions {
  width: number;
  height: number;
  /** How many times it plays. 0 is for ever. */
  plays: number;
  /** Mix neighbouring palette colours so gradients do not show bands. Makes the file larger. */
  dither: boolean;
}

export interface GifBuilder {
  /** Adds one picture of width by height, shown for `ms`. GIF counts time in steps of 10 ms. */
  add(rgba: Uint8Array | Uint8ClampedArray, ms: number): void;
  finish(): Uint8Array;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Collects bytes without copying the whole file on every write. */
class Sink {
  private parts: Uint8Array[] = [];
  private size = 0;
  push(bytes: ArrayLike<number>): void {
    const part = Uint8Array.from(bytes);
    this.parts.push(part);
    this.size += part.length;
  }
  short(...values: number[]): void {
    for (const v of values) this.push([v & 255, (v >> 8) & 255]);
  }
  all(): Uint8Array {
    const out = new Uint8Array(this.size);
    let at = 0;
    for (const part of this.parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}

/** The smallest box that holds every pixel that differs, or null when the pictures are equal. */
export function changedBox(before: Uint8Array | Uint8ClampedArray, after: Uint8Array | Uint8ClampedArray, width: number, height: number): Box | null {
  let left = width;
  let right = -1;
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (before[i] === after[i] && before[i + 1] === after[i + 1] && before[i + 2] === after[i + 2]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (top === -1) top = y;
      bottom = y;
    }
  }
  return right === -1 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function crop(rgba: Uint8Array | Uint8ClampedArray, width: number, box: Box): Uint8Array {
  const out = new Uint8Array(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * width + box.x) * 4;
    out.set(rgba.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return out;
}

/** Up to `limit` different colours of a picture, or null when it has more. */
function coloursOf(rgba: Uint8Array, limit: number): Map<number, number> | null {
  const found = new Map<number, number>();
  for (let i = 0; i < rgba.length; i += 4) {
    const c = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    if (found.has(c)) continue;
    if (found.size === limit) return null;
    found.set(c, found.size);
  }
  return found;
}

interface Indexed {
  /** 0xRRGGBB. */
  palette: number[];
  pixels: Uint8Array;
}

/** A picture as palette positions. Pictures with 256 colours or fewer keep every colour. */
export function toPalette(rgba: Uint8Array, width: number, dither: boolean): Indexed {
  const pixels = new Uint8Array(rgba.length / 4);
  const colour = (from: Uint8Array, i: number) => (from[i] << 16) | (from[i + 1] << 8) | from[i + 2];
  const exact = coloursOf(rgba, 256);
  if (exact) {
    for (let p = 0; p < pixels.length; p++) pixels[p] = exact.get(colour(rgba, p * 4)) as number;
    return { palette: Array.from(exact.keys()), pixels };
  }
  const reduced = reduceColours(rgba, 256);
  const known = coloursOf(reduced, 256) as Map<number, number>;
  const palette = Array.from(known.keys());
  if (!dither) {
    for (let p = 0; p < pixels.length; p++) pixels[p] = known.get(colour(reduced, p * 4)) as number;
    return { palette, pixels };
  }

  // Floyd-Steinberg: what a pixel is off by is handed to the neighbours that are still to come.
  const nearest = new Int16Array(1 << 15).fill(-1);
  const find = (r: number, g: number, b: number): number => {
    const slot = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (nearest[slot] !== -1) return nearest[slot];
    let best = 0;
    let least = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const dr = r - (palette[i] >> 16);
      const dg = g - ((palette[i] >> 8) & 255);
      const db = b - (palette[i] & 255);
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < least) {
        least = d;
        best = i;
      }
    }
    nearest[slot] = best;
    return best;
  };
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
  // Errors for this row and the next, with a spare pixel at both ends.
  let here = new Float32Array((width + 2) * 3);
  let below = new Float32Array((width + 2) * 3);
  for (let p = 0; p < pixels.length; p++) {
    const x = p % width;
    if (x === 0 && p > 0) {
      [here, below] = [below, here];
      below.fill(0);
    }
    const e = (x + 1) * 3;
    const want = [0, 1, 2].map((c) => clamp(rgba[p * 4 + c] + here[e + c]));
    const index = find(want[0], want[1], want[2]);
    pixels[p] = index;
    const got = [palette[index] >> 16, (palette[index] >> 8) & 255, palette[index] & 255];
    for (let c = 0; c < 3; c++) {
      const off = want[c] - got[c];
      here[e + 3 + c] += (off * 7) / 16;
      below[e - 3 + c] += (off * 3) / 16;
      below[e + c] += (off * 5) / 16;
      below[e + 3 + c] += off / 16;
    }
  }
  return { palette, pixels };
}

/** GIF's LZW: codes grow from `bits + 1` to 12 bits, then the table starts again. */
export function lzw(pixels: Uint8Array, bits: number): Uint8Array {
  const clear = 1 << bits;
  const table = new Int16Array(4096 * 256).fill(-1);
  const out: number[] = [];
  let next = clear + 2;
  let size = bits + 1;
  let held = 0;
  let count = 0;
  const write = (code: number) => {
    held |= code << count;
    count += size;
    while (count >= 8) {
      out.push(held & 255);
      held >>>= 8;
      count -= 8;
    }
  };
  write(clear);
  let run = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const slot = run * 256 + pixels[i];
    if (table[slot] !== -1) {
      run = table[slot];
      continue;
    }
    write(run);
    if (next === 4096) {
      write(clear);
      table.fill(-1);
      next = clear + 2;
      size = bits + 1;
    } else {
      if (next === 1 << size) size++;
      table[slot] = next++;
    }
    run = pixels[i];
  }
  write(run);
  // The reader adds an entry after this code as well, and may already expect wider ones.
  if (next === 1 << size && size < 12) size++;
  write(clear + 1);
  if (count > 0) out.push(held & 255);
  return Uint8Array.from(out);
}

export function startGif(options: GifOptions): GifBuilder {
  const { width, height } = options;
  if (!(width > 0 && height > 0 && width <= 65535 && height <= 65535)) throw new Error('A GIF side is 1 to 65535 px.');
  const sink = new Sink();
  sink.push([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  sink.short(width, height);
  // No shared palette: every frame brings its own.
  sink.push([0x70, 0, 0]);
  if (options.plays !== 1) {
    // The loop block counts repeats after the first play, and 0 means for ever.
    sink.push([0x21, 0xff, 11]);
    sink.push(Array.from('NETSCAPE2.0', (c) => c.charCodeAt(0)));
    sink.push([3, 1]);
    sink.short(options.plays === 0 ? 0 : options.plays - 1);
    sink.push([0]);
  }
  let before: Uint8Array | Uint8ClampedArray | null = null;
  /** The frame waiting to be written. It is held back because a frame equal to it only makes it stay longer. */
  let waiting: { box: Box; indexed: Indexed; ms: number } | null = null;
  let frames = 0;

  const flush = () => {
    if (!waiting) return;
    const { box, indexed, ms } = waiting;
    let bits = 1;
    while (1 << bits < indexed.palette.length) bits++;
    // Leave the picture in place for the next frame, which may only cover part of it.
    sink.push([0x21, 0xf9, 4, 1 << 2]);
    sink.short(Math.min(65535, Math.max(2, Math.round(ms / 10))));
    sink.push([0, 0, 0x2c]);
    sink.short(box.x, box.y, box.width, box.height);
    sink.push([0x80 | (bits - 1)]);
    const colours = new Uint8Array(3 << bits);
    indexed.palette.forEach((c, i) => colours.set([c >> 16, (c >> 8) & 255, c & 255], i * 3));
    sink.push(colours);
    const codeBits = Math.max(2, bits);
    sink.push([codeBits]);
    const data = lzw(indexed.pixels, codeBits);
    for (let at = 0; at < data.length; at += 255) {
      const part = data.subarray(at, at + 255);
      sink.push([part.length]);
      sink.push(part);
    }
    sink.push([0]);
    waiting = null;
  };

  return {
    add(rgba, ms) {
      if (rgba.length !== width * height * 4) throw new Error('Every picture in a GIF needs the same size.');
      const box: Box | null = before ? changedBox(before, rgba, width, height) : { x: 0, y: 0, width, height };
      if (!box) {
        if (waiting) waiting.ms += ms;
        return;
      }
      flush();
      waiting = { box, indexed: toPalette(crop(rgba, width, box), box.width, options.dither), ms };
      before = rgba.slice();
      frames++;
    },
    finish() {
      if (frames === 0) throw new Error('A GIF needs at least one picture.');
      flush();
      sink.push([0x3b]);
      return sink.all();
    },
  };
}
