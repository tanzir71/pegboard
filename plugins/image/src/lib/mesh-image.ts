// A mesh gradient made from a picture: its own colours, each placed about where it is in the picture.
import { rgbToHex } from '@ofp/shared';
import type { MeshPoint } from './mesh';
import { buildPalette, type PaletteColor } from './palette';
import { luma, type Raster } from './raster';

const COLUMNS = 3;
const ROWS = 2;
const COLOURS = 32;

const away = (a: PaletteColor, b: PaletteColor) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
const chroma = (c: PaletteColor) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);

/**
 * Six points, one per cell of a 3 by 2 grid. Each takes the colour that best stands for its cell: common there,
 * a little more colourful than its rivals, and not one a neighbour already used. Null when the picture is empty.
 */
export function meshFromImage(image: Raster): MeshPoint[] | null {
  const colours = buildPalette(image.data, COLOURS).colors.filter((c) => c.a > 0);
  if (colours.length === 0) return null;
  // Per cell and colour: how many pixels, and where they are on average.
  const cells = Array.from({ length: COLUMNS * ROWS }, () => colours.map(() => ({ n: 0, x: 0, y: 0 })));
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] < 128) continue;
      const pixel = { r: image.data[i], g: image.data[i + 1], b: image.data[i + 2], a: 255 };
      let nearest = 0;
      for (let k = 1; k < colours.length; k++) if (away(pixel, colours[k]) < away(pixel, colours[nearest])) nearest = k;
      const cell = cells[Math.floor((y / image.height) * ROWS) * COLUMNS + Math.floor((x / image.width) * COLUMNS)][nearest];
      cell.n++;
      cell.x += (x + 0.5) / image.width;
      cell.y += (y + 0.5) / image.height;
    }
  }
  const used: number[] = [];
  return cells.map((cell, c) => {
    let best = -1;
    let bestScore = 0;
    cell.forEach((tally, k) => {
      // The low power lets a small patch of strong colour beat a large dull one. Near-black and near-white count for less.
      const mid = 1 - Math.abs(luma(colours[k].r, colours[k].g, colours[k].b) - 150) / 150;
      const score = Math.pow(tally.n, 0.4) * (0.1 + Math.pow(chroma(colours[k]) / 80, 1.5)) * Math.max(0.05, mid) * (used.indexOf(k) === -1 ? 1 : 0.15);
      if (score > bestScore) {
        bestScore = score;
        best = k;
      }
    });
    // Pulled to the edges of the picture: colours that crowd the middle blend into mud.
    const middle = { x: (c % COLUMNS) / (COLUMNS - 1), y: Math.floor(c / COLUMNS) / (ROWS - 1) };
    // A cell with nothing in it borrows the most common colour.
    if (best === -1) best = 0;
    used.push(best);
    const tally = cell[best];
    const place = (sum: number, centre: number) => Math.round((tally.n > 0 ? (sum / tally.n + centre * 2) / 3 : centre) * 1000) / 1000;
    return { x: place(tally.x, middle.x), y: place(tally.y, middle.y), color: rgbToHex({ r: colours[best].r / 255, g: colours[best].g / 255, b: colours[best].b / 255 }) };
  });
}
