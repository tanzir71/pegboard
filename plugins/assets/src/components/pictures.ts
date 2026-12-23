// Pictures for the panel: frames exported by the sandbox, and photos, as canvases the renderer and the warp can read.
import { useEffect, useRef, useState } from 'preact/hooks';
import { client } from '../client';
import type { FrameInfo } from '../tools/mockups.main';
import { studio } from './gl/studio';

/** Bytes of a PNG or JPEG on a canvas, cut to `maxHeight` times its width and to at most `longest` pixels a side. */
export async function decode(bytes: Uint8Array | Blob, options: { ground?: string; tallest?: number; longest?: number } = {}): Promise<HTMLCanvasElement> {
  const blob = bytes instanceof Blob ? bytes : new Blob([new Uint8Array(bytes) as BlobPart]);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch (_err) {
    throw new Error('That file is not a picture this panel can read. Use a PNG, JPEG, WebP or GIF.');
  }
  // A device shows only the top of a long page, so the rest never has to be kept.
  const shown = Math.min(bitmap.height, options.tallest ? Math.ceil(bitmap.width * options.tallest) : bitmap.height);
  const k = Math.min(1, (options.longest ?? 8192) / Math.max(bitmap.width, shown));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(shown * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('The panel ran out of memory for that picture.');
  if (options.ground) {
    // The colour that shows where the picture is clear.
    ctx.fillStyle = options.ground;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width, shown, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** The narrowest screen in the catalogue is 0.38 wide to 1 tall. */
const TALLEST = 1 / 0.36;

export async function framePicture(id: string, width: number): Promise<HTMLCanvasElement | null> {
  const got = await client.call('mockups.thumb', { id, width: Math.round(width) });
  return got ? decode(got.bytes, { ground: got.ground || 'white', tallest: TALLEST, longest: 4096 }) : null;
}

/** The frames as pictures for the preview, in order. Empty until the first one is there. */
export function useFramePictures(frames: ReadonlyArray<FrameInfo>, stamp: unknown): HTMLCanvasElement[] {
  const [pictures, setPictures] = useState<HTMLCanvasElement[]>([]);
  const held = useRef<HTMLCanvasElement[]>([]);
  const key = frames.map((f) => f.id).join();
  useEffect(() => {
    let alive = true;
    const swap = (next: HTMLCanvasElement[]) => {
      const r = studio();
      if (typeof r !== 'string') for (const old of held.current) if (next.indexOf(old) === -1) r.forget(old);
      held.current = next;
      setPictures(next);
    };
    if (frames.length === 0) swap([]);
    else
      Promise.all(frames.map((f) => framePicture(f.id, 1500))).then(
        (list) => alive && swap(list.filter((p): p is HTMLCanvasElement => p !== null)),
        () => alive && swap([]),
      );
    return () => {
      alive = false;
    };
  }, [key, stamp]);
  return pictures;
}
