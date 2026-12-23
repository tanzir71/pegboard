// Canvas work for the UI iframe: decode exported bytes, flatten, resize and encode.
import { bytesToCanvas, canvasToBytes } from '@ofp/kit';
import { hexToRgb, rgbToHex } from '@ofp/shared';
import { MIME, sniff, type FileKind } from '../lib/image';
import { containRect } from '../lib/scale';

/** Let the browser paint between slices of heavy work. Falls back to a timer when the window is hidden and frames stop. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    requestAnimationFrame(done);
    setTimeout(done, 60);
  });
}

export function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This window cannot draw on a canvas.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/**
 * A colour somebody typed, as a canvas takes it. A canvas keeps the colour it had, black at first, when it is given one
 * it cannot read, such as "F5F5F5" without its hash. Anything that is no colour yet is white.
 */
export function solidColor(typed: string): string {
  const rgb = hexToRgb(typed);
  return rgb ? rgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b }) : '#FFFFFF';
}

/** Decode PNG, JPG or WebP bytes. */
export async function decode(bytes: Uint8Array): Promise<HTMLCanvasElement> {
  const kind = sniff(bytes);
  if (kind !== 'png' && kind !== 'jpg' && kind !== 'webp' && kind !== 'gif') throw new Error('That file is not a PNG, JPG or WebP picture.');
  try {
    return await bytesToCanvas(bytes, MIME[kind]);
  } catch (_err) {
    throw new Error('The picture could not be decoded.');
  }
}

/**
 * A copy drawn at another size on an optional background.
 * `background` is image data, not interface colour: white under a JPG, or the colour a person picked for an icon.
 */
export function redraw(source: HTMLCanvasElement, width: number, height: number, background?: string): HTMLCanvasElement {
  const canvas = newCanvas(width, height);
  const ctx = context(canvas);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** JPG has no transparency, and a canvas would turn clear pixels black. Put the picture on white first. */
export function onWhite(source: HTMLCanvasElement): HTMLCanvasElement {
  return redraw(source, source.width, source.height, 'white');
}

/** Encode a canvas and make sure the browser really wrote the format asked for: it answers with PNG when it cannot. */
export async function encode(canvas: HTMLCanvasElement, kind: Extract<FileKind, 'png' | 'jpg' | 'webp'>, quality?: number): Promise<Uint8Array> {
  const bytes = await canvasToBytes(canvas, MIME[kind], quality);
  if (sniff(bytes) !== kind) throw new Error(`This browser cannot write ${kind === 'jpg' ? 'JPG' : kind === 'webp' ? 'WebP' : 'PNG'} files. The Figma desktop app can.`);
  return bytes;
}

export function pixelsOf(canvas: HTMLCanvasElement): ImageData {
  return context(canvas).getImageData(0, 0, canvas.width, canvas.height);
}

/** A square picture of `size` px with the source fitted into the middle `inner` px, on an optional background colour. */
export function centreOnSquare(source: HTMLCanvasElement, size: number, inner: number, background?: string): HTMLCanvasElement {
  const canvas = newCanvas(size, size);
  const ctx = context(canvas);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
  }
  const fit = containRect(source.width, source.height, inner, inner);
  const offset = (size - inner) / 2;
  ctx.drawImage(source, offset + fit.x, offset + fit.y, fit.width, fit.height);
  return canvas;
}
