// Halftone: a grid of dots, each as large as the image is dark at that spot. The grid can be turned to any angle.
import { rowsPass, type Pass } from './pass';
import { luma } from './raster';

export interface HalftoneOptions {
  /** Distance between dot centres in pixels. */
  cell: number;
  /** Grid angle in degrees. */
  angle: number;
  ink: [number, number, number];
  paper: [number, number, number];
}

/**
 * The radius of a dot for a darkness from 0 (paper) to 1 (solid ink).
 * While dots do not touch, a dot's area matches the darkness. Past that point the radius grows evenly
 * until the dot reaches the corners of its cell, so solid black prints solid.
 */
export function dotRadius(darkness: number, cell: number): number {
  if (darkness < 0.01) return 0;
  const touching = Math.PI / 4;
  if (darkness <= touching) return cell * Math.sqrt(darkness / Math.PI);
  const t = Math.min(1, (darkness - touching) / (1 - touching));
  return cell * (0.5 + t * (Math.SQRT1_2 - 0.5)) + 0.5 * t;
}

export function createHalftonePass(data: Uint8ClampedArray, width: number, height: number, options: HalftoneOptions): Pass {
  const cell = Math.max(2, options.cell);

  // Darkness (0 paper, 1 solid ink) averaged over small blocks, read before any pixel is overwritten.
  const block = Math.max(1, Math.floor(cell / 2));
  const cols = Math.ceil(width / block);
  const rows = Math.ceil(height / block);
  const dark = new Float32Array(cols * rows);
  for (let by = 0; by < rows; by++) {
    const y1 = Math.min(height, (by + 1) * block);
    for (let bx = 0; bx < cols; bx++) {
      const x1 = Math.min(width, (bx + 1) * block);
      let sum = 0;
      let count = 0;
      for (let y = by * block; y < y1; y++) {
        for (let x = bx * block, i = (y * width + x) * 4; x < x1; x++, i += 4) {
          sum += (1 - luma(data[i], data[i + 1], data[i + 2]) / 255) * (data[i + 3] / 255);
          count++;
        }
      }
      dark[by * cols + bx] = count > 0 ? sum / count : 0;
    }
  }

  // The dot grid lives in a turned frame (u, v). Find which grid cells the image can touch and size each dot once.
  const angle = (options.angle * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const us = [0, width * cos, height * sin, width * cos + height * sin];
  const vs = [0, -width * sin, height * cos, -width * sin + height * cos];
  const firstU = Math.floor(Math.min(...us) / cell) - 1;
  const firstV = Math.floor(Math.min(...vs) / cell) - 1;
  const countU = Math.floor(Math.max(...us) / cell) + 2 - firstU;
  const countV = Math.floor(Math.max(...vs) / cell) + 2 - firstV;
  const radii = new Float32Array(countU * countV);
  for (let j = 0; j < countV; j++) {
    for (let i = 0; i < countU; i++) {
      const u = (firstU + i + 0.5) * cell;
      const v = (firstV + j + 0.5) * cell;
      const x = Math.min(width - 1, Math.max(0, u * cos - v * sin));
      const y = Math.min(height - 1, Math.max(0, u * sin + v * cos));
      radii[j * countU + i] = dotRadius(dark[Math.floor(y / block) * cols + Math.floor(x / block)], cell);
    }
  }

  const [inkR, inkG, inkB] = options.ink;
  const [paperR, paperG, paperB] = options.paper;

  return rowsPass(height, (y) => {
    const py = y + 0.5;
    for (let x = 0, p = y * width * 4; x < width; x++, p += 4) {
      const px = x + 0.5;
      const u = px * cos + py * sin;
      const v = -px * sin + py * cos;
      const ci = Math.floor(u / cell) - firstU;
      const cj = Math.floor(v / cell) - firstV;
      let cover = 0;
      for (let dj = -1; dj <= 1; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= countV) continue;
        for (let di = -1; di <= 1; di++) {
          const i = ci + di;
          if (i < 0 || i >= countU) continue;
          const r = radii[j * countU + i];
          if (r <= 0) continue;
          const du = u - (firstU + i + 0.5) * cell;
          const dv = v - (firstV + j + 0.5) * cell;
          // Half a pixel of soft edge; very small dots stay faint rather than vanish or pop.
          const c = Math.min(r - Math.sqrt(du * du + dv * dv) + 0.5, r * 2);
          if (c > cover) cover = c;
        }
      }
      if (cover > 1) cover = 1;
      data[p] = paperR + (inkR - paperR) * cover;
      data[p + 1] = paperG + (inkG - paperG) * cover;
      data[p + 2] = paperB + (inkB - paperB) * cover;
    }
  });
}
