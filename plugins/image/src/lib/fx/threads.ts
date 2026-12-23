// A short list of colours taken from the picture itself, the way a kit comes with a set of threads or bricks.
import { buildPalette } from '../palette';

/** Swaps every colour of a list (four numbers each: red, green, blue, weight) for the nearest of `count` typical ones. Dyes are richer than a photograph, hence `rich`. */
export function fewColours(cells: Float32Array, count: number, rich = 1.4): void {
  for (let i = 0; i < cells.length; i += 4) {
    const l = 0.2126 * cells[i] + 0.7152 * cells[i + 1] + 0.0722 * cells[i + 2];
    for (let c = 0; c < 3; c++) cells[i + c] = Math.min(255, Math.max(0, l + (cells[i + c] - l) * rich));
  }
  const bytes = new Uint8ClampedArray(cells.length);
  for (let i = 0; i < cells.length; i += 4) {
    bytes[i] = cells[i];
    bytes[i + 1] = cells[i + 1];
    bytes[i + 2] = cells[i + 2];
    bytes[i + 3] = cells[i + 3] > 0 ? 255 : 0;
  }
  const palette = buildPalette(bytes, count).colors.filter((c) => c.a > 0);
  if (palette.length === 0) return;
  for (let i = 0; i < cells.length; i += 4) {
    if (cells[i + 3] <= 0) continue;
    let best = palette[0];
    let least = Infinity;
    for (const c of palette) {
      const d = 2 * (c.r - cells[i]) * (c.r - cells[i]) + 4 * (c.g - cells[i + 1]) * (c.g - cells[i + 1]) + 3 * (c.b - cells[i + 2]) * (c.b - cells[i + 2]);
      if (d < least) {
        least = d;
        best = c;
      }
    }
    cells[i] = best.r;
    cells[i + 1] = best.g;
    cells[i + 2] = best.b;
  }
}
