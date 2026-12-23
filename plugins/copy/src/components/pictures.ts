// Pictures that came with the data: small previews for the panel, and bytes Figma can read.
import { bytesToCanvas, canvasToBytes } from '@ofp/kit';
import type { RawPicture } from '../lib/sources';

/** Figma refuses a picture that is larger than this on either side. */
const MAX_SIDE = 4096;

/** The kind of picture, told by its first bytes, whatever the file is called. */
export function pictureMime(bytes: Uint8Array): string {
  const at = (i: number, text: string) => text.split('').every((ch, n) => bytes[i + n] === ch.charCodeAt(0));
  if (bytes[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (at(0, 'GIF8')) return 'image/gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(4, 'ftypavif') || at(4, 'ftypavis')) return 'image/avif';
  if (at(0, 'BM')) return 'image/bmp';
  const head = new TextDecoder().decode(bytes.slice(0, 1000));
  return head.indexOf('<svg') !== -1 ? 'image/svg+xml' : '';
}

/** A link to show the picture with. Give it back with URL.revokeObjectURL. */
export function pictureUrl(picture: RawPicture): string {
  return URL.createObjectURL(new Blob([picture.bytes as BlobPart], { type: pictureMime(picture.bytes) || 'application/octet-stream' }));
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('That picture cannot be read.'));
    image.src = url;
  });
}

function draw(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** PNG, JPEG and GIF of a normal size go in as they are. Anything else is redrawn, and scaled down when it is too large. */
export async function pictureForFigma(picture: RawPicture): Promise<Uint8Array> {
  const mime = pictureMime(picture.bytes);
  if (mime === 'image/svg+xml') {
    const url = pictureUrl(picture);
    try {
      const image = await loadImage(url);
      const width = image.naturalWidth || 512;
      const height = image.naturalHeight || 512;
      // A small drawing is made at least 1024 px so it stays sharp when the layer is larger than the file says.
      const up = Math.max(1, 1024 / Math.max(width, height));
      return await canvasToBytes(draw(image, width * up, height * up), 'image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const canvas = await bytesToCanvas(picture.bytes, mime || 'image/png');
  const fits = canvas.width <= MAX_SIDE && canvas.height <= MAX_SIDE;
  if (fits && (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/gif')) return picture.bytes;
  return canvasToBytes(draw(canvas, canvas.width, canvas.height), mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92);
}
