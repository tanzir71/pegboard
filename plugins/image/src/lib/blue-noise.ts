// Blue noise: the numbers 0 to n in an order that spreads any share of them evenly, with no clumps and no grid.
// Made with the void-and-cluster method (R. Ulichney, 1993).
import { createRandom } from './random';

export const BLUE_SIDE = 64;
const TOTAL = BLUE_SIDE * BLUE_SIDE;
const REACH = 6;
let made: Float32Array | null = null;

/** A 64 by 64 map of thresholds between 0 and 1 that repeats without a seam. */
export function blueNoise(): Float32Array {
  if (made) return made;
  const mask = BLUE_SIDE - 1;
  const bell = new Float32Array((REACH * 2 + 1) * (REACH * 2 + 1));
  for (let y = -REACH; y <= REACH; y++) for (let x = -REACH; x <= REACH; x++) bell[(y + REACH) * (REACH * 2 + 1) + x + REACH] = Math.exp(-(x * x + y * y) / (2 * 1.5 * 1.5));

  // How crowded each place is by the dots around it.
  const crowd = new Float32Array(TOTAL);
  const dots = new Uint8Array(TOTAL);
  const put = (at: number, sign: number) => {
    dots[at] = sign > 0 ? 1 : 0;
    const cx = at & mask;
    const cy = at >> 6;
    for (let y = -REACH, k = 0; y <= REACH; y++) for (let x = -REACH; x <= REACH; x++, k++) crowd[((cy + y) & mask) * BLUE_SIDE + ((cx + x) & mask)] += bell[k] * sign;
  };
  const tightest = () => {
    let best = -1;
    for (let i = 0; i < TOTAL; i++) if (dots[i] && (best < 0 || crowd[i] > crowd[best])) best = i;
    return best;
  };
  const emptiest = () => {
    let best = -1;
    for (let i = 0; i < TOTAL; i++) if (!dots[i] && (best < 0 || crowd[i] < crowd[best])) best = i;
    return best;
  };

  const next = createRandom(5);
  const first = Math.floor(TOTAL / 10);
  for (let n = 0; n < first; ) {
    const at = Math.floor(next() * TOTAL);
    if (dots[at]) continue;
    put(at, 1);
    n++;
  }
  // Move dots from the tightest cluster to the widest gap until nothing moves.
  for (let round = 0; round < TOTAL; round++) {
    const from = tightest();
    put(from, -1);
    const to = emptiest();
    put(to, 1);
    if (to === from) break;
  }

  const rank = new Float32Array(TOTAL);
  const start = dots.slice();
  for (let n = first - 1; n >= 0; n--) {
    const at = tightest();
    rank[at] = n;
    put(at, -1);
  }
  for (let i = 0; i < TOTAL; i++) if (start[i]) put(i, 1);
  for (let n = first; n < TOTAL; n++) {
    const at = emptiest();
    rank[at] = n;
    put(at, 1);
  }
  for (let i = 0; i < TOTAL; i++) rank[i] = (rank[i] + 0.5) / TOTAL;
  made = rank;
  return rank;
}
