// One layer's PNG made smaller: as a PNG with fewer colours, as a JPG or WebP, or as whichever is smallest.
import { recompressPng } from '../lib/png';
import { decode, encode, onWhite, pixelsOf } from './canvas';
import { coloursForQuality, isOpaque, smallest } from './logic';

export type OutputKind = 'png' | 'jpg' | 'webp';
export type CompressFormat = 'auto' | OutputKind;

export interface Compressed {
  bytes: Uint8Array;
  kind: OutputKind;
  before: number;
  after: number;
}

function smallerPng(source: Uint8Array, quality: number): Uint8Array {
  const bytes = recompressPng(source, coloursForQuality(quality)).bytes;
  // A PNG that did not get smaller is kept as Figma wrote it.
  return bytes.length < source.length ? bytes : source;
}

/** `quality` runs from 1 to 100. Auto never returns a file larger than the source. */
export async function compress(source: Uint8Array, format: CompressFormat, quality: number): Promise<Compressed> {
  const done = (bytes: Uint8Array, kind: OutputKind): Compressed => ({ bytes, kind, before: source.length, after: bytes.length });
  if (format === 'png') return done(smallerPng(source, quality), 'png');
  const canvas = await decode(source);
  if (format === 'jpg') return done(await encode(onWhite(canvas), 'jpg', quality / 100), 'jpg');
  if (format === 'webp') return done(await encode(canvas, 'webp', quality / 100), 'webp');

  // Auto: try each format this picture can take, side by side. JPG only when nothing is see-through.
  const opaque = isOpaque(pixelsOf(canvas).data);
  const [webp, jpg] = await Promise.all([
    // A browser that cannot write WebP leaves it out. The other formats still can win.
    encode(canvas, 'webp', quality / 100).catch(() => null),
    opaque ? encode(canvas, 'jpg', quality / 100) : null,
  ]);
  const tries: Array<{ kind: OutputKind; size: number; bytes: Uint8Array }> = [];
  const add = (kind: OutputKind, bytes: Uint8Array | null) => bytes && tries.push({ kind, size: bytes.length, bytes });
  add('png', smallerPng(source, quality));
  add('webp', webp);
  add('jpg', jpg);
  const best = smallest(tries) || tries[0];
  return done(best.bytes, best.kind);
}
