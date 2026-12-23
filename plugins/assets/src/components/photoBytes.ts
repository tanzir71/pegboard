// A fetched picture made ready for Figma: turned upright, no larger than needed, and stored as a JPEG, because Figma takes
// neither WebP nor more than 4096 pixels a side.
import { canvasToBytes } from '@ofp/kit';
import { decode } from './pictures';

export async function readyPicture(bytes: Uint8Array, need: { width: number; height: number }): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const canvas = await decode(bytes, { ground: 'white', longest: Math.max(need.width, need.height) });
  return { bytes: await canvasToBytes(canvas, 'image/jpeg', 0.93), width: canvas.width, height: canvas.height };
}
