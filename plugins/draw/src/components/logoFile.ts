// A dropped logo as a PNG no larger than a code needs. SVG files are drawn too, since Figma's image fills take pixels only.
import { canvasToBytes } from '@ofp/kit';

export interface Logo {
  /** The layer it came from, or '' for a file. */
  id: string;
  name: string;
  w: number;
  h: number;
  bytes: Uint8Array;
  /** The same picture as an address for the preview and the SVG. */
  uri: string;
}

const LONGEST = 512;

export function pngUri(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/png;base64,${btoa(binary)}`;
}

export async function readLogo(file: File): Promise<Logo> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`${file.name} is not a picture this panel can open.`));
      img.src = url;
    });
    // An SVG without a size of its own reports none.
    const w = image.naturalWidth || 256;
    const h = image.naturalHeight || 256;
    const isVector = /svg/i.test(file.type);
    const scale = isVector ? LONGEST / Math.max(w, h) : Math.min(1, LONGEST / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const bytes = await canvasToBytes(canvas, 'image/png');
    return { id: '', name: file.name, w, h, bytes, uri: pngUri(bytes) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
