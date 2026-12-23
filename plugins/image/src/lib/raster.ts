// Small helpers for working with raw pixels: RGBA bytes, four per pixel, row by row.

export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

/** Recognise an image file from its first bytes. Figma stores fills as PNG, JPEG or GIF. */
export function sniffMime(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  return null;
}

/**
 * Bytes as they arrive over the bridge. Figma delivers a Uint8Array; the browser preview answers from JSON,
 * where the same bytes are a plain list of numbers.
 */
export function asBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  if (value && typeof value === 'object') {
    const record = value as Record<string, number>;
    const keys = Object.keys(record);
    const out = new Uint8Array(keys.length);
    for (let i = 0; i < keys.length; i++) out[i] = record[String(i)] || 0;
    return out;
  }
  return new Uint8Array(0);
}

export interface Fit {
  width: number;
  height: number;
  /** New size divided by the old size. 1 when nothing changed. */
  scale: number;
}

/** Shrink a size so its long side is at most `maxSide`. Never enlarges. */
export function fitWithin(width: number, height: number, maxSide: number): Fit {
  const long = Math.max(width, height);
  if (long <= maxSide || long <= 0) return { width, height, scale: 1 };
  const scale = maxSide / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

/** A centred window of at most `maxWidth` by `maxHeight` inside an image. */
export function centreCrop(width: number, height: number, maxWidth: number, maxHeight: number): { x: number; y: number; width: number; height: number } {
  const w = Math.min(width, maxWidth);
  const h = Math.min(height, maxHeight);
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), width: w, height: h };
}

/** Perceived brightness of an sRGB colour, 0 to 255. */
export function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const toLinearTable = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  toLinearTable[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** sRGB byte (0 to 255) to linear light (0 to 1). */
export function byteToLinear(value: number): number {
  return toLinearTable[value < 0 ? 0 : value > 255 ? 255 : Math.round(value)];
}

/** Linear light (0 to 1) to an sRGB byte (0 to 255, not rounded). */
export function linearToByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 255;
  return (value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055) * 255;
}

/** "#RRGGBB" to three bytes. Falls back to black for anything that is not a hex colour. */
export function hexToBytes(hex: string): [number, number, number] {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-fA-F]{6}/.test(full)) return [0, 0, 0];
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** How many rows of an image of this width to process before letting the panel redraw. */
export function rowsPerSlice(width: number, budget = 120000): number {
  return Math.max(1, Math.floor(budget / Math.max(1, width)));
}
