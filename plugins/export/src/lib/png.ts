// PNG re-encoding with UPNG: decode to exact RGBA, then write a smaller file, with a reduced palette when asked.
// No canvas is involved, so "lossless" really keeps every pixel, including half-transparent ones.
import { zlibSync } from 'fflate';
import * as upngModule from 'upng-js';

// The package is CommonJS. Bundlers hand it over as the namespace, Node's ESM loader as `default`.
const UPNG: typeof upngModule = (upngModule as unknown as { default?: typeof upngModule }).default ?? upngModule;

// The published typings miss the last argument of encode and describe an older quantize.
interface UpngExtras {
  encode(imgs: ArrayBuffer[], w: number, h: number, cnum: number, dels?: number[], forbidPalette?: boolean): ArrayBuffer;
  quantize(imgs: ArrayBuffer[], cnum: number): { bufs: ArrayBuffer[] };
}
const upng = UPNG as unknown as UpngExtras;

/** Palette sizes on offer. 0 keeps every colour. */
export const PNG_COLOURS = [256, 128, 64, 0] as const;
export type PngColours = (typeof PNG_COLOURS)[number];

export interface DecodedPng {
  width: number;
  height: number;
  /** Straight (not premultiplied) RGBA, four bytes a pixel. */
  rgba: Uint8Array;
}

const ownBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IEND = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

/** True when the bytes start with the PNG signature and end with a whole IEND chunk. */
export function isCompletePng(bytes: Uint8Array): boolean {
  if (bytes.length < SIGNATURE.length + IEND.length) return false;
  for (let i = 0; i < SIGNATURE.length; i++) if (bytes[i] !== SIGNATURE[i]) return false;
  const tail = bytes.length - IEND.length;
  for (let i = 0; i < IEND.length; i++) if (bytes[tail + i] !== IEND[i]) return false;
  return true;
}

let crcTable: Uint32Array | null = null;

/** CRC-32 as PNG chunks use it. */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** A straightforward 8-bit PNG: no palette, no row filters. The fallback when UPNG cannot write a file. `opaque` leaves out the alpha channel. */
export function plainPng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, opaque = false): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8; // bit depth
  header[9] = opaque ? 2 : 6; // RGB or RGBA
  const stride = width * (opaque ? 3 : 4);
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    let at = y * (stride + 1) + 1;
    if (!opaque) {
      raw.set(rgba.subarray(y * stride, (y + 1) * stride), at);
      continue;
    }
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      raw[at++] = rgba[from];
      raw[at++] = rgba[from + 1];
      raw[at++] = rgba[from + 2];
    }
  }
  const parts = [new Uint8Array(SIGNATURE), chunk('IHDR', header), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function decodePng(bytes: Uint8Array): DecodedPng {
  try {
    const image = UPNG.decode(ownBuffer(bytes));
    const frames = UPNG.toRGBA8(image);
    return { width: image.width, height: image.height, rgba: new Uint8Array(frames[0]) };
  } catch (_err) {
    throw new Error('That file is not a PNG this tool can read.');
  }
}

/**
 * Encode RGBA as PNG. `colours` of 0 is lossless; any other count quantises to that many palette entries.
 * UPNG sizes its output buffer from the pixel data, so a tiny image with a large palette, or pure noise, comes back
 * cut short. Those cases are caught here and written without a palette instead.
 */
export function encodePng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, colours: number): Uint8Array {
  if (rgba.length !== width * height * 4) throw new Error('Pixel data does not match the image size.');
  const pixels = ownBuffer(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
  for (const forbidPalette of [false, true]) {
    const out = new Uint8Array(upng.encode([pixels], width, height, colours, undefined, forbidPalette));
    if (isCompletePng(out)) return out;
  }
  const reduced = colours > 0 ? upng.quantize([pixels], colours).bufs[0] : pixels;
  return plainPng(new Uint8Array(reduced), width, height);
}

/** The same picture in at most `colours` colours, as RGBA. */
export function reduceColours(rgba: Uint8Array | Uint8ClampedArray, colours: number): Uint8Array {
  return new Uint8Array(upng.quantize([ownBuffer(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))], colours).bufs[0]);
}

/** Decode a PNG and write it again, smaller. Returns the pixel size too so callers need no second decode. */
export function recompressPng(bytes: Uint8Array, colours: number): { bytes: Uint8Array; width: number; height: number } {
  const image = decodePng(bytes);
  return { bytes: encodePng(image.rgba, image.width, image.height, colours), width: image.width, height: image.height };
}

/** Colour type from the IHDR chunk: 3 is a palette image, 6 is RGBA, 2 is RGB. */
export function pngColourType(bytes: Uint8Array): number {
  return bytes[25];
}

/** True when a PNG has an alpha channel, whatever is in it. */
export const hasAlphaChannel = (png: Uint8Array): boolean => pngColourType(png) === 4 || pngColourType(png) === 6;
