// Browser-side pixel helpers shared by the panels. Not used in the sandbox.
import { bytesToCanvas, canvasToBytes } from '@ofp/kit';
import { asBytes, fitWithin, sniffMime } from '../lib/raster';
import type { Pass } from '../lib/pass';

/** Let the panel redraw and take input before the next slice of work. */
export const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Something went wrong.');

/** Decode image file bytes, as they arrive from the sandbox, to a canvas at full size. */
export async function decode(raw: unknown): Promise<{ canvas: HTMLCanvasElement; bytes: Uint8Array; mime: string }> {
  const bytes = asBytes(raw);
  if (bytes.length === 0) throw new Error('The layer came back with no image data.');
  const mime = sniffMime(bytes) || 'image/png';
  try {
    return { canvas: await bytesToCanvas(bytes, mime), bytes, mime };
  } catch (_e) {
    throw new Error('This image could not be decoded.');
  }
}

/** The pixels of `source`, shrunk so no side passes `maxSide`, or enlarged by a whole number when the long side is under `minSide`. */
export function pixelsAt(source: HTMLCanvasElement, maxSide: number, minSide = 0): ImageData {
  const fit = fitWithin(source.width, source.height, maxSide);
  const times = Math.min(8, Math.ceil(minSide / Math.max(1, fit.width, fit.height)));
  if (times > 1) {
    fit.width *= times;
    fit.height *= times;
  }
  const canvas = document.createElement('canvas');
  canvas.width = fit.width;
  canvas.height = fit.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, fit.width, fit.height);
  return ctx.getImageData(0, 0, fit.width, fit.height);
}

/** Show RGBA pixels on a canvas, resizing it to fit them. */
export function paint(canvas: HTMLCanvasElement | null, data: Uint8ClampedArray, width: number, height: number): void {
  if (!canvas) return;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.createImageData(width, height);
  image.data.set(data);
  ctx.putImageData(image, 0, 0);
}

/** RGBA pixels as a PNG file. */
export function pngBytes(data: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  paint(canvas, data, width, height);
  return canvasToBytes(canvas, 'image/png');
}

/** How long work may run before the panel gets a turn. Long enough that the pauses themselves cost little. */
const TURN = 24;

/** Run a pass a slice at a time, pausing every few milliseconds. Stops early when `stale` says the result is no longer wanted. */
export async function runSliced(pass: Pass, slice: number, tick: (share: number) => void, stale: () => boolean): Promise<boolean> {
  let started = performance.now();
  for (let from = 0; from < pass.units; from += slice) {
    pass.step(from, Math.min(pass.units, from + slice));
    if (performance.now() - started < TURN && from + slice < pass.units) continue;
    tick(Math.min(1, (from + slice) / pass.units));
    await breathe();
    if (stale()) return false;
    started = performance.now();
  }
  return true;
}

const numbers = new WeakMap<HTMLCanvasElement, number>();
let count = 0;

/** A number that stands for one decoded picture, so thumbnails of it can be told from those of another. */
export function pictureKey(canvas: HTMLCanvasElement): number {
  let key = numbers.get(canvas);
  if (key === undefined) numbers.set(canvas, (key = ++count));
  return key;
}

/** Lay a repeating tile over what a canvas already shows, the way the tile will sit on a layer in Figma. */
export function toBlend(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement, blend: 'OVERLAY' | 'SOFT_LIGHT' | 'MULTIPLY' | 'SCREEN', opacity: number, zoom = 1): void {
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.globalCompositeOperation = blend.toLowerCase().replace('_', '-') as GlobalCompositeOperation;
  ctx.globalAlpha = opacity;
  ctx.imageSmoothingEnabled = false;
  ctx.scale(zoom, zoom);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, ctx.canvas.width / zoom, ctx.canvas.height / zoom);
  ctx.restore();
}

/** Fill a canvas with a picture, cropping what does not fit. Kept a little above the middle: what matters is rarely at the foot. */
export function cover(canvas: HTMLCanvasElement, source: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const scale = Math.max(canvas.width / source.width, canvas.height / source.height);
  const w = source.width * scale;
  const h = source.height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) * 0.35, w, h);
  return ctx;
}

/** Draw an SVG over a canvas, from `left` to its right edge. */
export function drawSvg(canvas: HTMLCanvasElement, svg: string, left = 0): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    const finish = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    image.onload = () => {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, 0, canvas.width - left, canvas.height);
        ctx.clip();
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        ctx.restore();
      }
      finish();
    };
    image.onerror = finish;
    image.src = url;
  });
}
