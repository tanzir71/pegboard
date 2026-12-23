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

/** The pixels of `source`, shrunk so no side passes `maxSide`. */
export function pixelsAt(source: HTMLCanvasElement, maxSide: number): ImageData {
  const fit = fitWithin(source.width, source.height, maxSide);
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

/** Run a pass a slice at a time, pausing between slices. Stops early when `stale` says the result is no longer wanted. */
export async function runSliced(pass: Pass, slice: number, tick: (share: number) => void, stale: () => boolean): Promise<boolean> {
  for (let from = 0; from < pass.units; from += slice) {
    pass.step(from, Math.min(pass.units, from + slice));
    tick(Math.min(1, (from + slice) / pass.units));
    await breathe();
    if (stale()) return false;
  }
  return true;
}
