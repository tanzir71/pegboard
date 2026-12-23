import { describe, expect, it } from 'vitest';
import { pngSize, sniff } from './image';
import { crc32, decodePng, encodePng, hasAlphaChannel, isCompletePng, plainPng, pngColourType, recompressPng } from './png';

/** Deterministic noise, so tests do not depend on Math.random. */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A smooth gradient with a soft alpha edge: thousands of distinct colours. */
function gradient(width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = Math.round((x / (width - 1)) * 255);
      rgba[i + 1] = Math.round((y / (height - 1)) * 255);
      rgba[i + 2] = (x * 7 + y * 13) % 256;
      rgba[i + 3] = x < 4 ? 128 : 255;
    }
  }
  return rgba;
}

/** A gradient with grain on top, like a photo: row filters alone do not shrink it much. */
function photo(width: number, height: number): Uint8Array {
  const rand = noise(7);
  const rgba = gradient(width, height);
  for (let i = 0; i < rgba.length; i += 4) {
    for (let c = 0; c < 3; c++) rgba[i + c] = Math.max(0, Math.min(255, rgba[i + c] + Math.round((rand() - 0.5) * 40)));
    rgba[i + 3] = 255;
  }
  return rgba;
}

function random(width: number, height: number): Uint8Array {
  const rand = noise(99);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i++) rgba[i] = Math.floor(rand() * 256);
  return rgba;
}

const countColours = (rgba: Uint8Array): number => {
  const seen = new Set<number>();
  for (let i = 0; i < rgba.length; i += 4) seen.add(((rgba[i] << 24) | (rgba[i + 1] << 16) | (rgba[i + 2] << 8) | rgba[i + 3]) >>> 0);
  return seen.size;
};

describe('encodePng', () => {
  const source = gradient(48, 32);

  it('writes a lossless PNG that decodes to the same pixels', () => {
    const png = encodePng(source, 48, 32, 0);
    expect(sniff(png)).toBe('png');
    expect(isCompletePng(png)).toBe(true);
    expect(pngSize(png)).toEqual({ width: 48, height: 32 });
    const back = decodePng(png);
    expect(back.width).toBe(48);
    expect(back.height).toBe(32);
    expect(Array.from(back.rgba)).toEqual(Array.from(source));
  });

  it('quantises to a palette of at most the chosen size', () => {
    const png = encodePng(source, 48, 32, 64);
    expect(pngColourType(png)).toBe(3);
    const back = decodePng(png);
    expect(countColours(back.rgba)).toBeLessThanOrEqual(64);
    expect(countColours(source)).toBeGreaterThan(256);
  });

  it('makes a photo smaller with each step down in colours', () => {
    const image = photo(64, 64);
    const lossless = encodePng(image, 64, 64, 0);
    const c256 = encodePng(image, 64, 64, 256);
    const c64 = encodePng(image, 64, 64, 64);
    expect(isCompletePng(lossless)).toBe(true);
    expect(c256.length).toBeLessThan(lossless.length);
    expect(c64.length).toBeLessThan(c256.length);
    expect(countColours(decodePng(c256).rgba)).toBeLessThanOrEqual(256);
  });

  it('accepts canvas pixel arrays', () => {
    const clamped = new Uint8ClampedArray(source);
    expect(pngSize(encodePng(clamped, 48, 32, 0))).toEqual({ width: 48, height: 32 });
  });

  it('rejects data of the wrong length', () => {
    expect(() => encodePng(new Uint8Array(10), 48, 32, 0)).toThrow('Pixel data does not match the image size.');
  });
});

describe('pictures without an alpha channel', () => {
  it('keeps the colours and drops the channel', () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 8, 7, 255]);
    const png = plainPng(rgba, 2, 2, true);
    expect(hasAlphaChannel(png)).toBe(false);
    expect(hasAlphaChannel(plainPng(rgba, 2, 2))).toBe(true);
    expect(Array.from(decodePng(png).rgba)).toEqual(Array.from(rgba));
  });
});

describe('images UPNG would cut short', () => {
  it('writes a whole file for a tiny image with many colours', () => {
    const icon = gradient(8, 8);
    const png = encodePng(icon, 8, 8, 0);
    expect(isCompletePng(png)).toBe(true);
    expect(Array.from(decodePng(png).rgba)).toEqual(Array.from(icon));
  });

  it('writes a whole 16 px icon at every palette size', () => {
    const icon = gradient(16, 16);
    for (const colours of [0, 64, 128, 256]) {
      const png = encodePng(icon, 16, 16, colours);
      expect(isCompletePng(png)).toBe(true);
      expect(pngSize(png)).toEqual({ width: 16, height: 16 });
      const back = decodePng(png);
      if (colours === 0) expect(Array.from(back.rgba)).toEqual(Array.from(icon));
      else expect(countColours(back.rgba)).toBeLessThanOrEqual(colours);
    }
  });

  it('writes a whole file for pure noise, which does not compress', () => {
    const pixels = random(32, 32);
    const png = encodePng(pixels, 32, 32, 0);
    expect(isCompletePng(png)).toBe(true);
    expect(Array.from(decodePng(png).rgba)).toEqual(Array.from(pixels));
  });
});

describe('plainPng', () => {
  it('writes chunks UPNG can read back', () => {
    const pixels = gradient(5, 3);
    const png = plainPng(pixels, 5, 3);
    expect(isCompletePng(png)).toBe(true);
    expect(pngColourType(png)).toBe(6);
    expect(pngSize(png)).toEqual({ width: 5, height: 3 });
    expect(Array.from(decodePng(png).rgba)).toEqual(Array.from(pixels));
  });

  it('uses the standard CRC-32', () => {
    expect(crc32(new Uint8Array([0x49, 0x45, 0x4e, 0x44]))).toBe(0xae426082);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('spots a file that was cut short', () => {
    const png = plainPng(gradient(4, 4), 4, 4);
    expect(isCompletePng(png.subarray(0, png.length - 5))).toBe(false);
    expect(isCompletePng(new Uint8Array(4))).toBe(false);
  });
});

describe('recompressPng', () => {
  it('round-trips a PNG and reports its size', () => {
    const first = encodePng(gradient(20, 10), 20, 10, 0);
    const again = recompressPng(first, 0);
    expect(again.width).toBe(20);
    expect(again.height).toBe(10);
    expect(Array.from(decodePng(again.bytes).rgba)).toEqual(Array.from(gradient(20, 10)));
  });

  it('reads a PNG that sits inside a larger buffer', () => {
    const png = encodePng(gradient(8, 8), 8, 8, 0);
    const padded = new Uint8Array(png.length + 6);
    padded.set(png, 3);
    const view = padded.subarray(3, 3 + png.length);
    expect(recompressPng(view, 0).width).toBe(8);
  });

  it('explains when the bytes are not a PNG', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]))).toThrow('That file is not a PNG this tool can read.');
  });
});
