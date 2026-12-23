// Sorting the layers panel without changing the picture: layers that overlap keep their order, the rest go where they belong.
import { naturalCompare, readingOrder } from './order';

export type StackBy = 'position' | 'name';

export interface StackItem {
  id: string;
  name: string;
  /** Where the layer sits, for the order it should get. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Everything it draws, with strokes and shadows. */
  ink: { x: number; y: number; w: number; h: number };
  /** It changes what lies above or below it anywhere in the parent, as a mask does. It keeps its place against all others. */
  anchors?: boolean;
}

export interface StackResult {
  /** Ids from the bottom of the stack to the top, the order Figma keeps children in. */
  order: string[];
  /** Layers that change their place in the list. */
  moved: number;
  /** Which ones: moving just these is enough. */
  movers: string[];
  /** Layers an overlap keeps out of the place they would have had. */
  held: number;
}

const MAX_PAIRS = 3000000;

/** The places in the longest run that is already in order. Everything outside it has to move. */
export function longestRun(ranks: ReadonlyArray<number>): number[] {
  const tails: number[] = [];
  const before: number[] = [];
  ranks.forEach((rank, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ranks[tails[mid]] < rank) lo = mid + 1;
      else hi = mid;
    }
    before[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const run: number[] = [];
  for (let i = tails.length > 0 ? tails[tails.length - 1] : -1; i >= 0; i = before[i]) run.push(i);
  return run.reverse();
}

/** For every layer, the ones under it that it overlaps. null when there are too many to be worth it. */
function overlaps(items: ReadonlyArray<StackItem>): number[][] | null {
  const under: number[][] = items.map(() => []);
  let pairs = 0;
  const add = (a: number, b: number): void => {
    if (a > b) under[a].push(b);
    else under[b].push(a);
    pairs++;
  };
  // Sweep from left to right. Only layers whose spans cross on both axes meet.
  const byLeft = items.map((_item, i) => i).sort((a, b) => items[a].ink.x - items[b].ink.x);
  let open: number[] = [];
  for (const i of byLeft) {
    const a = items[i].ink;
    const still: number[] = [];
    for (const j of open) {
      const b = items[j].ink;
      if (b.x + b.w <= a.x) continue;
      still.push(j);
      if (b.y < a.y + a.h && a.y < b.y + b.h && a.w > 0 && a.h > 0) add(i, j);
    }
    still.push(i);
    open = still;
    if (pairs > MAX_PAIRS) return null;
  }
  items.forEach((item, i) => {
    if (item.anchors) for (let j = 0; j < items.length; j++) if (j !== i) add(i, j);
  });
  return pairs > MAX_PAIRS ? null : under;
}

/** A small binary heap of ranks, lowest first. */
function heap(): { push(v: number): void; pop(): number; size(): number } {
  const h: number[] = [];
  return {
    size: () => h.length,
    push(v) {
      let i = h.push(v) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (h[up] <= h[i]) break;
        [h[up], h[i]] = [h[i], h[up]];
        i = up;
      }
    },
    pop() {
      const top = h[0];
      const last = h.pop() as number;
      if (h.length > 0) {
        h[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          let m = i;
          if (l < h.length && h[l] < h[m]) m = l;
          if (l + 1 < h.length && h[l + 1] < h[m]) m = l + 1;
          if (m === i) break;
          [h[m], h[i]] = [h[i], h[m]];
          i = m;
        }
      }
      return top;
    },
  };
}

/**
 * The order that reads best in the layers panel and draws the same picture.
 * The panel lists the top of the stack first, so the first layer in reading order goes on top.
 * Of all layers with nothing overlapping left above them, the one that should come first is placed next.
 */
export function sortStack(items: ReadonlyArray<StackItem>, by: StackBy): StackResult | null {
  const under = overlaps(items);
  if (!under) return null;
  const n = items.length;
  const at: Record<string, number> = {};
  items.forEach((item, i) => {
    at[item.id] = i;
  });
  // Top of the panel first, so equal names keep the order they have.
  const topFirst = items.slice().reverse();
  const wanted = by === 'name' ? topFirst.map((item, i) => ({ item, i })).sort((a, b) => naturalCompare(a.item.name, b.item.name) || a.i - b.i).map((e) => e.item) : readingOrder(topFirst);
  const rank: number[] = [];
  const byRank: number[] = [];
  wanted.forEach((item, r) => {
    rank[at[item.id]] = r;
    byRank[r] = at[item.id];
  });

  const above: number[] = items.map(() => 0);
  for (const list of under) for (const j of list) above[j]++;
  const ready = heap();
  for (let i = 0; i < n; i++) if (above[i] === 0) ready.push(rank[i]);
  const panel: number[] = [];
  while (ready.size() > 0) {
    const i = byRank[ready.pop()];
    panel.push(i);
    for (const j of under[i]) if (--above[j] === 0) ready.push(rank[j]);
  }
  const order = panel.slice().reverse();
  const stay = new Set<number>(longestRun(order).map((at) => order[at]));
  const movers = order.filter((i) => !stay.has(i)).map((i) => items[i].id);
  return { order: order.map((i) => items[i].id), moved: movers.length, movers, held: n - longestRun(panel.map((i) => rank[i])).length };
}
