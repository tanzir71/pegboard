// Merges specks into what surrounds them before an image is traced. Leaving a speck out afterwards would punch a hole
// where it was; giving its pixels to the neighbour it touches most keeps the picture whole.
import type { IndexedImage } from 'imagetracerjs';

/** Passes over the image. Merging can leave a new speck behind; a few rounds settle nearly all of them. */
const ROUNDS = 4;

/** Repaint every region whose outline is shorter than `minOutline` pixels, in place. Returns how many were merged. */
export function mergeSpecks(indexed: IndexedImage, minOutline: number): number {
  const rows = indexed.array;
  const height = rows.length;
  const width = height > 0 ? rows[0].length : 0;
  if (minOutline <= 4 || width < 3 || height < 3) return 0; // the outline of a single pixel is 4
  // One flat list, border included, so a neighbour is always one step away.
  const px = new Int16Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) px[y * width + x] = rows[y][x];
  const steps = [1, -1, width, -width];
  const queue = new Int32Array(px.length);
  const touches = new Int32Array(indexed.palette.length);
  let merged = 0;

  for (let round = 0; round < ROUNDS; round++) {
    const seen = new Uint8Array(px.length);
    let changed = 0;
    for (let start = 0; start < px.length; start++) {
      const colour = px[start];
      if (colour < 0 || seen[start]) continue;
      // Walk the region, counting the pixel edges it shares with each other colour.
      let head = 0;
      let tail = 0;
      let outline = 0;
      touches.fill(0);
      seen[start] = 1;
      queue[tail++] = start;
      while (head < tail) {
        const at = queue[head++];
        for (const step of steps) {
          const next = at + step;
          const other = px[next];
          if (other === colour) {
            if (!seen[next]) {
              seen[next] = 1;
              queue[tail++] = next;
            }
          } else {
            outline++;
            if (other >= 0) touches[other]++;
          }
        }
      }
      if (outline >= minOutline) continue;
      let best = -1;
      for (let i = 0; i < touches.length; i++) if (touches[i] > 0 && (best < 0 || touches[i] > touches[best])) best = i;
      if (best < 0) continue; // it is all there is
      for (let i = 0; i < tail; i++) px[queue[i]] = best;
      changed++;
    }
    merged += changed;
    if (changed === 0) break;
  }
  if (merged > 0) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows[y][x] = px[y * width + x];
  return merged;
}
