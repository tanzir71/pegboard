// A dropped photo made ready for an image fill: a format and a size Figma takes, otherwise left as it is.
import { bytesToCanvas, canvasToBytes, readBytes } from '@ofp/kit';

export interface Picture {
  /** Set when the picture is in the file already. */
  hash: string;
  name: string;
  w: number;
  h: number;
  bytes: Uint8Array;
  /** Its address for the preview. */
  url: string;
}

/** The longest side Figma accepts for an image fill. */
const MOST = 4096;

function mimeOf(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  return '';
}

export function pictureUrl(bytes: Uint8Array): string {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(bytes) || 'image/png' }));
}

export async function readPicture(file: File): Promise<Picture> {
  let bytes = await readBytes(file);
  let canvas: HTMLCanvasElement;
  try {
    canvas = await bytesToCanvas(bytes, file.type || 'image/png');
  } catch (_err) {
    throw new Error(`${file.name} is not a picture this panel can open.`);
  }
  const scale = Math.min(1, MOST / Math.max(canvas.width, canvas.height));
  if (scale < 1 || mimeOf(bytes) === '') {
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(canvas.width * scale));
    small.height = Math.max(1, Math.round(canvas.height * scale));
    const ctx = small.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(canvas, 0, 0, small.width, small.height);
    canvas = small;
    bytes = await canvasToBytes(small, 'image/png');
  }
  return { hash: '', name: file.name, w: canvas.width, h: canvas.height, bytes, url: pictureUrl(bytes) };
}
