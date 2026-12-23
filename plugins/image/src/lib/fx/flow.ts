// The direction things run in a picture: along an edge, a branch or a roof line. Brushes and gouges follow it.
import { oncePass, rowsPass, stages, type Pass } from '../pass';
import { noiseTable, speck } from './grain';
import { blurGrid, gridReader, loadLuma, softCopy, type Soft } from './soft';

export interface Strokes {
  pass: Pass;
  /** The strokes, 0 to 1, evenly spread, readable at full size. */
  soft: Soft;
}

/**
 * Streaks of noise about `size` px wide and `length` px long that follow the picture. The direction at each place is the one along which
 * brightness changes least (the structure tensor); noise is then averaged along it (B. Cabral and L. Leedom, 1993).
 */
export function flowStrokes(data: Uint8ClampedArray, w: number, h: number, size: number, length: number, seed: number): Strokes {
  const step = Math.max(1, Math.round(size / 3));
  const luma = softCopy(w, h, 0, 1, loadLuma(data), step);
  const { cols, rows } = luma;
  let tensor = new Float32Array(0);
  let streaks = new Float32Array(0);
  const noise = noiseTable(seed + 23);
  // A picture smaller than its strokes still needs strokes wider than one cell.
  const grain = Math.max(1, size / 3 / step);
  return {
    pass: stages(
      luma.pass,
      oncePass(() => {
        tensor = new Float32Array(cols * rows * 3);
        streaks = new Float32Array(cols * rows);
      }),
      rowsPass(rows, (y) => {
        const g = luma.grid();
        const up = Math.max(0, y - 1) * cols;
        const mid = y * cols;
        const down = Math.min(rows - 1, y + 1) * cols;
        for (let x = 0; x < cols; x++) {
          const l = Math.max(0, x - 1);
          const r = Math.min(cols - 1, x + 1);
          const dx = g[up + r] - g[up + l] + 2 * (g[mid + r] - g[mid + l]) + g[down + r] - g[down + l];
          const dy = g[down + l] - g[up + l] + 2 * (g[down + x] - g[up + x]) + g[down + r] - g[up + r];
          const o = (mid + x) * 3;
          tensor[o] = dx * dx;
          tensor[o + 1] = dx * dy;
          tensor[o + 2] = dy * dy;
        }
      }),
      blurGrid(() => tensor, cols, rows, 3, 3.2),
      rowsPass(rows, (y) => {
        // Turn the averaged slopes into one direction per cell. Flat areas run gently across, like the grain of a plank.
        for (let x = 0; x < cols; x++) {
          const o = (y * cols + x) * 3;
          const a = Math.atan2(2 * tensor[o + 1], tensor[o] - tensor[o + 2] - 60) / 2 + Math.PI / 2;
          tensor[o] = Math.cos(a);
          tensor[o + 1] = Math.sin(a);
        }
      }),
      rowsPass(rows, (y) => {
        const steps = Math.max(2, Math.round(length / 2 / step));
        for (let x = 0; x < cols; x++) {
          let sum = speck(noise, Math.floor(x / grain), Math.floor(y / grain));
          let count = 1;
          for (let way = -1; way <= 1; way += 2) {
            let px = x + 0.5;
            let py = y + 0.5;
            let vx = 0;
            let vy = 0;
            for (let k = 0; k < steps; k++) {
              const cx = Math.floor(px);
              const cy = Math.floor(py);
              if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) break;
              const o = (cy * cols + cx) * 3;
              let dx = tensor[o];
              let dy = tensor[o + 1];
              if (k === 0 ? way < 0 : dx * vx + dy * vy < 0) {
                dx = -dx;
                dy = -dy;
              }
              vx = dx;
              vy = dy;
              px += dx;
              py += dy;
              sum += speck(noise, Math.floor(px / grain), Math.floor(py / grain));
              count++;
            }
          }
          streaks[y * cols + x] = sum / count;
        }
      }),
      oncePass(() => {
        // Averaging pulls everything towards one half. Spread it out again by rank, so any share of ink can be asked for.
        const counts = new Float64Array(1024);
        for (const v of streaks) counts[Math.min(1023, Math.floor(v * 1024))]++;
        let seen = 0;
        for (let i = 0; i < 1024; i++) counts[i] = (seen += counts[i]) / streaks.length;
        for (let i = 0; i < streaks.length; i++) streaks[i] = counts[Math.min(1023, Math.floor(streaks[i] * 1024))];
        tensor = new Float32Array(0);
      }),
    ),
    soft: gridReader(() => streaks, cols, rows, 1, step, w),
  };
}
