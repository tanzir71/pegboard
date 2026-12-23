// Draws SVG text to PNG bytes on a canvas. The sandbox has no canvas, so image fills are prepared here.
import { canvasToBytes } from '@ofp/kit';
import { svgDataUri } from '../lib/svg';

export function svgToPng(svg: string, width: number, height: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width));
      canvas.height = Math.max(1, Math.round(height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas is not available.'));
        return;
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvasToBytes(canvas, 'image/png').then(resolve, reject);
    };
    image.onerror = () => reject(new Error('The avatar could not be drawn.'));
    image.src = svgDataUri(svg);
  });
}
