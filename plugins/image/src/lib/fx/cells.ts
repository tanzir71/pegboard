// Irregular cells: every place belongs to the nearest of many scattered points.
import { noiseTable, speck } from './grain';

export interface Cell {
  /** Which cell: whole numbers that identify it. */
  cx: number;
  cy: number;
  /** Its middle, in the units of the question. */
  x: number;
  y: number;
  /** How far to the border with the next cell. */
  edge: number;
}

/** Points one unit apart on average, each moved from its place on a grid by up to `loose` (0 to 1). */
export function cellFinder(seed: number, loose: number): (x: number, y: number, out: Cell) => void {
  const tx = noiseTable(seed);
  const ty = noiseTable(seed + 101);
  const sway = Math.min(1, loose) * 0.9;
  const px = new Float64Array(9);
  const py = new Float64Array(9);
  return (x, y, out) => {
    const gx = Math.floor(x);
    const gy = Math.floor(y);
    let best = Infinity;
    let n = 0;
    let mine = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++, n++) {
        const cx = gx + i;
        const cy = gy + j;
        px[n] = cx + 0.5 + (speck(tx, cx, cy) - 0.5) * sway;
        py[n] = cy + 0.5 + (speck(ty, cx, cy) - 0.5) * sway;
        const d = (px[n] - x) * (px[n] - x) + (py[n] - y) * (py[n] - y);
        if (d < best) {
          best = d;
          mine = n;
          out.cx = cx;
          out.cy = cy;
        }
      }
    }
    const ax = px[mine];
    const ay = py[mine];
    let edge = Infinity;
    for (let k = 0; k < 9; k++) {
      if (k === mine) continue;
      const dx = px[k] - ax;
      const dy = py[k] - ay;
      // The border runs halfway between two points, square to the line that joins them.
      const d = ((ax + px[k]) / 2 - x) * dx + ((ay + py[k]) / 2 - y) * dy;
      const size = Math.sqrt(dx * dx + dy * dy);
      if (d / size < edge) edge = d / size;
    }
    out.x = ax;
    out.y = ay;
    out.edge = edge;
  };
}
