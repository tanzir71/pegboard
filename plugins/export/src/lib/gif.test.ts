import { describe, expect, it } from 'vitest';
import { changedBox, lzw, startGif, toPalette } from './gif';

/** Reads LZW back the way a GIF viewer does. */
function unlzw(data: Uint8Array, bits: number): number[] {
  const clear = 1 << bits;
  let size = bits + 1;
  let table: number[][] = [];
  const reset = () => {
    table = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : []));
    size = bits + 1;
  };
  reset();
  const out: number[] = [];
  let at = 0;
  let last: number[] | null = null;
  for (;;) {
    let code = 0;
    for (let i = 0; i < size; i++, at++) code |= ((data[at >> 3] >> (at & 7)) & 1) << i;
    if (code === clear) {
      reset();
      last = null;
      continue;
    }
    if (code === clear + 1) return out;
    const entry: number[] = code < table.length ? table[code] : (last as number[]).concat((last as number[])[0]);
    if (last && table.length < 4096) table.push(last.concat(entry[0]));
    if (table.length === 1 << size && size < 12) size++;
    for (const v of entry) out.push(v);
    last = entry;
  }
}

/** A solid picture with an optional spot. */
function picture(width: number, height: number, colour: number[], spot?: { x: number; y: number; colour: number[] }): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < out.length; i += 4) out.set([...colour, 255], i);
  if (spot) out.set([...spot.colour, 255], (spot.y * width + spot.x) * 4);
  return out;
}

const count = (bytes: Uint8Array, find: number[]) => {
  let n = 0;
  for (let i = 0; i <= bytes.length - find.length; i++) if (find.every((b, j) => bytes[i + j] === b)) n++;
  return n;
};

describe('lzw', () => {
  it('reads back as it was written, through full tables and every code width', () => {
    let seed = 1;
    const noise = (n: number, top: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 48271) % 2147483647) % top);
    for (const [pixels, bits] of [
      [Uint8Array.of(0), 2],
      [new Uint8Array(5000), 2],
      [noise(300, 4), 2],
      [noise(60000, 256), 8],
      [noise(20000, 16), 4],
    ] as const) {
      expect(unlzw(lzw(pixels, bits), bits)).toEqual(Array.from(pixels));
    }
    // The end can fall exactly where the codes get wider.
    for (let n = 1; n < 700; n++) {
      const pixels = noise(n, 256);
      expect(unlzw(lzw(pixels, 8), 8).length).toBe(n);
    }
  });
});

describe('toPalette', () => {
  it('keeps every colour of a picture with few of them', () => {
    const { palette, pixels } = toPalette(picture(4, 1, [10, 20, 30], { x: 2, y: 0, colour: [200, 0, 1] }), 4, true);
    expect(Array.from(pixels).map((p) => palette[p])).toEqual([0x0a141e, 0x0a141e, 0xc80001, 0x0a141e]);
  });

  it('holds a gradient to 256 colours, close to the original either way', () => {
    const width = 512;
    const rgba = new Uint8Array(width * 8 * 4);
    for (let p = 0; p < width * 8; p++) rgba.set([(p % width) >> 1, 255 - ((p % width) >> 2), (p >> 9) * 30, 255], p * 4);
    for (const dither of [false, true]) {
      const { palette, pixels } = toPalette(rgba, width, dither);
      expect(palette.length).toBeLessThanOrEqual(256);
      let off = 0;
      for (let p = 0; p < pixels.length; p++) off += Math.abs((palette[pixels[p]] >> 16) - rgba[p * 4]);
      expect(off / pixels.length).toBeLessThan(6);
    }
  });
});

describe('startGif', () => {
  it('stores only what changed after the first picture', () => {
    const a = picture(20, 10, [255, 255, 255]);
    const b = picture(20, 10, [255, 255, 255], { x: 7, y: 3, colour: [0, 0, 0] });
    expect(changedBox(a, a, 20, 10)).toBeNull();
    expect(changedBox(a, b, 20, 10)).toEqual({ x: 7, y: 3, width: 1, height: 1 });
    const gif = startGif({ width: 20, height: 10, plays: 0, dither: false });
    gif.add(a, 1500);
    gif.add(b, 1500);
    const bytes = gif.finish();
    expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a');
    expect(count(bytes, [0x2c, 7, 0, 3, 0, 1, 0, 1, 0])).toBe(1);
    expect(bytes[bytes.length - 1]).toBe(0x3b);
  });

  it('shows equal pictures in a row as one that stays longer', () => {
    const gif = startGif({ width: 4, height: 4, plays: 1, dither: false });
    gif.add(picture(4, 4, [1, 2, 3]), 1000);
    gif.add(picture(4, 4, [1, 2, 3]), 500);
    const bytes = gif.finish();
    expect(count(bytes, [0x21, 0xf9, 4, 4, 150, 0, 0, 0])).toBe(1);
    expect(count(bytes, [0x21, 0xff, 11])).toBe(0);
  });

  it('says what is wrong with odd sizes and with no pictures', () => {
    const gif = startGif({ width: 4, height: 4, plays: 0, dither: false });
    expect(() => gif.add(new Uint8Array(12), 100)).toThrow('same size');
    expect(() => gif.finish()).toThrow('at least one');
    expect(() => startGif({ width: 70000, height: 4, plays: 0, dither: false })).toThrow('65535');
  });
});
