// Halftone: a grid of dots, each as large as the image is dark at that spot, or a set of lines that swell instead.
// The grid can be turned to any angle. With four inks there is one grid per ink, each at its own angle.
import { rowsPass, type Pass } from './pass';
import { luma } from './raster';

type Rgb = [number, number, number];

export interface HalftoneOptions {
  /** Distance between dot centres in pixels. */
  cell: number;
  /** Grid angle in degrees. */
  angle: number;
  shape: 'dot' | 'line' | 'square' | 'diamond';
  /** One ink of your choice, or the four inks of a printing press. */
  inks: 'one' | 'cmyk';
  ink: Rgb;
  paper: Rgb;
}

/** Process inks and the angles a press turns their screens to, so the grids do not beat against each other. */
const PRESS: Array<{ ink: Rgb; angle: number }> = [
  { ink: [0, 174, 239], angle: 15 },
  { ink: [236, 0, 140], angle: 75 },
  { ink: [255, 242, 0], angle: 0 },
  { ink: [35, 31, 32], angle: 45 },
];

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

/** How much of each press ink a colour needs, from 0 to 1. Black takes over most of what the three colours share. */
export function toInks(r: number, g: number, b: number): [number, number, number, number] {
  const c = 1 - r / 255;
  const m = 1 - g / 255;
  const y = 1 - b / 255;
  const k = Math.min(c, m, y) * 0.8;
  return [c - k, m - k, y - k, k];
}

/** Ink wanted (0 none, 1 solid), averaged over small blocks. Read before any pixel is overwritten. */
interface Plate {
  block: number;
  cols: number;
  rows: number;
  /** One grid of values per ink. */
  wanted: Float32Array[];
}

function readPlates(data: Uint8ClampedArray, width: number, height: number, cell: number, cmyk: boolean): Plate {
  const block = Math.max(1, Math.floor(cell / 2));
  const cols = Math.ceil(width / block);
  const rows = Math.ceil(height / block);
  const wanted = (cmyk ? PRESS : [0]).map(() => new Float32Array(cols * rows));
  for (let by = 0; by < rows; by++) {
    const y1 = Math.min(height, (by + 1) * block);
    for (let bx = 0; bx < cols; bx++) {
      const x1 = Math.min(width, (bx + 1) * block);
      const at = by * cols + bx;
      let count = 0;
      for (let y = by * block; y < y1; y++) {
        for (let x = bx * block, i = (y * width + x) * 4; x < x1; x++, i += 4) {
          const alpha = data[i + 3] / 255;
          count++;
          if (cmyk) toInks(data[i], data[i + 1], data[i + 2]).forEach((v, k) => (wanted[k][at] += v * alpha));
          else wanted[0][at] += (1 - luma(data[i], data[i + 1], data[i + 2]) / 255) * alpha;
        }
      }
      for (const plate of wanted) plate[at] = count > 0 ? plate[at] / count : 0;
    }
  }
  return { block, cols, rows, wanted };
}

/** The last step to solid ink, so neighbouring shapes close up without a seam. */
const ease = (v: number) => Math.max(0, v - 0.9) * 10;

/** How much ink a screen puts on a pixel, 0 to 1. */
type Screen = (px: number, py: number) => number;

function dotScreen(plate: Plate, dark: Float32Array, width: number, height: number, cell: number, degrees: number, shape: HalftoneOptions['shape']): Screen {
  // The dot grid lives in a turned frame (u, v). Find which grid cells the image can touch and size each dot once.
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const us = [0, width * cos, height * sin, width * cos + height * sin];
  const vs = [0, -width * sin, height * cos, -width * sin + height * cos];
  const firstU = Math.floor(Math.min(...us) / cell) - 1;
  const firstV = Math.floor(Math.min(...vs) / cell) - 1;
  const countU = Math.floor(Math.max(...us) / cell) + 2 - firstU;
  const countV = Math.floor(Math.max(...vs) / cell) + 2 - firstV;
  const radii = new Float32Array(countU * countV);
  // A square fills its cell at half the cell's width, a diamond when its tips reach the next one's middle.
  const radius = shape === 'dot' ? dotRadius : (v: number, size: number) => (v < 0.01 ? 0 : shape === 'square' ? (size * Math.sqrt(v)) / 2 + 0.5 * ease(v) : (v <= 0.5 ? size * Math.sqrt(v / 2) : size * (1 - Math.sqrt((1 - v) / 2))) + 0.5 * ease(v));
  for (let j = 0; j < countV; j++) {
    for (let i = 0; i < countU; i++) {
      const u = (firstU + i + 0.5) * cell;
      const v = (firstV + j + 0.5) * cell;
      const x = Math.min(width - 1, Math.max(0, u * cos - v * sin));
      const y = Math.min(height - 1, Math.max(0, u * sin + v * cos));
      radii[j * countU + i] = radius(dark[Math.floor(y / plate.block) * plate.cols + Math.floor(x / plate.block)], cell);
    }
  }
  return (px, py) => {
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
        const far = shape === 'dot' ? Math.sqrt(du * du + dv * dv) : shape === 'square' ? Math.max(Math.abs(du), Math.abs(dv)) : Math.abs(du) + Math.abs(dv);
        const c = Math.min(r - far + 0.5, r * 2);
        if (c > cover) cover = c;
      }
    }
    return cover > 1 ? 1 : cover;
  };
}

function lineScreen(plate: Plate, dark: Float32Array, cell: number, degrees: number): Screen {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const { block, cols, rows } = plate;
  // Read between blocks, so a line swells smoothly along its length.
  const read = (x: number, y: number) => {
    const bx = Math.min(cols - 1, Math.max(0, x / block - 0.5));
    const by = Math.min(rows - 1, Math.max(0, y / block - 0.5));
    const x0 = Math.floor(bx);
    const y0 = Math.floor(by);
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const top = dark[y0 * cols + x0] + (dark[y0 * cols + x1] - dark[y0 * cols + x0]) * (bx - x0);
    const bottom = dark[y1 * cols + x0] + (dark[y1 * cols + x1] - dark[y1 * cols + x0]) * (bx - x0);
    return top + (bottom - top) * (by - y0);
  };
  return (px, py) => {
    const u = px * cos + py * sin;
    const v = -px * sin + py * cos;
    const middle = (Math.floor(v / cell) + 0.5) * cell;
    const half = (read(u * cos - middle * sin, u * sin + middle * cos) * cell) / 2;
    return half < 0.01 ? 0 : Math.max(0, Math.min(1, half - Math.abs(v - middle) + 0.5, half * 2));
  };
}

export function createHalftonePass(data: Uint8ClampedArray, width: number, height: number, options: HalftoneOptions): Pass {
  const cell = Math.max(2, options.cell);
  const cmyk = options.inks === 'cmyk';
  const plate = readPlates(data, width, height, cell, cmyk);
  const screen = (dark: Float32Array, angle: number) => (options.shape === 'line' ? lineScreen(plate, dark, cell, angle) : dotScreen(plate, dark, width, height, cell, angle, options.shape));
  // The press angles are set around black at 45 degrees; turning the setting turns all four together.
  const layers = cmyk ? PRESS.map((p, k) => ({ ink: p.ink, cover: screen(plate.wanted[k], p.angle + options.angle - 45) })) : [{ ink: options.ink, cover: screen(plate.wanted[0], options.angle) }];
  const { paper } = options;

  return rowsPass(height, (y) => {
    for (let x = 0, p = y * width * 4; x < width; x++, p += 4) {
      let [r, g, b] = paper;
      for (const { ink, cover } of layers) {
        const c = cover(x + 0.5, y + 0.5);
        if (c <= 0) continue;
        // Press inks are see-through and darken what is under them. A single ink covers the paper.
        r += ((cmyk ? (r * ink[0]) / 255 : ink[0]) - r) * c;
        g += ((cmyk ? (g * ink[1]) / 255 : ink[1]) - g) * c;
        b += ((cmyk ? (b * ink[2]) / 255 : ink[2]) - b) * c;
      }
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
    }
  });
}
