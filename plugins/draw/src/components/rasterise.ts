// Turns an SVG into PNG bytes on a canvas, for fills and backgrounds that go into Figma as one image.
import { canvasToBytes } from '@ofp/kit';

/** Draw an SVG at a whole number of pixels and return it as PNG bytes. */
export function rasterise(svg: string, width: number, height: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('This browser could not draw the image.'));
        return;
      }
      // Stretching to whole pixels keeps the edges on pixel edges, so a tile repeats without a seam.
      ctx.drawImage(image, 0, 0, width, height);
      canvasToBytes(canvas, 'image/png').then(resolve, reject);
    };
    image.onerror = () => reject(new Error('The image could not be drawn.'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}
