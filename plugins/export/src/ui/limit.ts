// Writes a picture in the best format and quality that stays under a limit.
import type { FileKind } from '../lib/image';
import { hasAlphaChannel, plainPng } from '../lib/png';
import { encode, newCanvas, onWhite, pixelsOf } from './canvas';

export type Picture = Extract<FileKind, 'png' | 'jpg' | 'webp'>;

/** Down to a quality that still looks right for a small file. Past the last one the picture shows blocks. */
const QUALITIES = [0.94, 0.88, 0.8, 0.7, 0.58, 0.46];

export interface Encoded {
  bytes: Uint8Array;
  kind: Picture;
  /** True when even the lowest quality is over the limit. */
  over: boolean;
}

/** A PNG without an alpha channel. Stores refuse one that has it, even when nothing in the picture is transparent. */
async function opaquePng(source: HTMLCanvasElement): Promise<Uint8Array> {
  const canvas = newCanvas(source.width, source.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (ctx) {
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0);
    const bytes = await encode(canvas, 'png');
    if (!hasAlphaChannel(bytes)) return bytes;
  }
  // Not every browser leaves the channel out by itself.
  return plainPng(pixelsOf(onWhite(source)).data, source.width, source.height, true);
}

export async function encodeUnder(canvas: HTMLCanvasElement, wish: { limit?: number; format?: Picture; opaque?: boolean; /** Never anything but PNG. */ png?: boolean }): Promise<Encoded> {
  const limit = wish.limit || Infinity;
  const format = wish.png ? 'png' : wish.format || 'png';
  let bytes: Uint8Array | null = null;
  if (format === 'png') {
    bytes = wish.opaque ? await opaquePng(canvas) : await encode(canvas, 'png');
    if (bytes.length <= limit || wish.png) return { bytes, kind: 'png', over: bytes.length > limit };
  }
  const kind = format === 'png' ? 'jpg' : format;
  const flat = kind === 'jpg' ? onWhite(canvas) : canvas;
  for (const quality of QUALITIES) {
    bytes = await encode(flat, kind, quality);
    if (bytes.length <= limit) return { bytes, kind, over: false };
  }
  return { bytes: bytes as Uint8Array, kind, over: true };
}
