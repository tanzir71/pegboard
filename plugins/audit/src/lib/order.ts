// Focus order without Figma: reading order from boxes, the saved order merged with what is on the frame now, and the geometry for badges.

export interface OrderBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const centreY = (b: OrderBox) => b.y + b.height / 2;
const within = (value: number, b: OrderBox) => value >= b.y && value <= b.y + b.height;

/**
 * Two boxes share a row when each one's vertical centre falls inside the other.
 * A small link beside a tall button shares its row; a full-height sidebar beside a short field does not.
 */
export function sameRow(a: OrderBox, b: OrderBox): boolean {
  return within(centreY(a), b) && within(centreY(b), a);
}

/** Boxes grouped into rows from the top down, each row left to right. */
export function rowsOf<T extends OrderBox>(boxes: ReadonlyArray<T>): T[][] {
  const left = boxes.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  while (left.length > 0) {
    // The topmost box that is left starts the next row and decides who joins it.
    const anchor = left.shift() as T;
    const row = [anchor];
    for (let i = 0; i < left.length; ) {
      if (sameRow(anchor, left[i])) row.push(left.splice(i, 1)[0]);
      else i++;
    }
    row.sort((a, b) => a.x - b.x || a.y - b.y);
    rows.push(row);
  }
  return rows;
}

/** Reading order: rows by vertical overlap, top to bottom, then left to right inside each row. */
export function readingOrder<T extends OrderBox>(boxes: ReadonlyArray<T>): T[] {
  const out: T[] = [];
  for (const row of rowsOf(boxes)) for (const box of row) out.push(box);
  return out;
}

export interface SavedOrder {
  order: string[];
  /** Targets the person took out of the order. */
  skipped: string[];
}

/**
 * Bring a saved order up to date with the targets found now (given in reading order).
 * Saved positions are kept, targets that are gone drop out, new ones join at the end in reading order.
 */
export function mergeOrder(saved: SavedOrder | null, detected: ReadonlyArray<string>): SavedOrder {
  if (!saved) return { order: detected.slice(), skipped: [] };
  const present = new Set(detected);
  const order = saved.order.filter((id, i, all) => present.has(id) && all.indexOf(id) === i);
  const skipped = saved.skipped.filter((id, i, all) => present.has(id) && all.indexOf(id) === i && order.indexOf(id) === -1);
  const known = new Set(order.concat(skipped));
  for (const id of detected) if (!known.has(id)) order.push(id);
  return { order, skipped };
}

/** Read whatever was stored on the frame. Anything that is not a saved order gives null. */
export function parseSaved(raw: string): SavedOrder | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== 'object') return null;
    const bag = data as Record<string, unknown>;
    const strings = (v: unknown): string[] | null => (Array.isArray(v) && v.every((s) => typeof s === 'string') ? (v as string[]) : null);
    const order = strings(bag.order);
    if (!order) return null;
    return { order, skipped: strings(bag.skipped) || [] };
  } catch (_e) {
    return null;
  }
}

/** A copy of the list with the item at `index` moved one place up (-1) or down (1). Out-of-range moves change nothing. */
export function moveItem<T>(list: ReadonlyArray<T>, index: number, delta: -1 | 1): T[] {
  const out = list.slice();
  const to = index + delta;
  if (index < 0 || index >= out.length || to < 0 || to >= out.length) return out;
  const item = out[index];
  out[index] = out[to];
  out[to] = item;
  return out;
}

export type Transform = [[number, number, number], [number, number, number]];

/** A page-space offset expressed in the axes of a (possibly rotated) container. Translation plays no part in an offset. */
export function toLocalDelta(container: Transform, delta: { x: number; y: number }): { x: number; y: number } {
  const [[a, c], [b, d]] = container;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return { x: delta.x, y: delta.y };
  return { x: (d * delta.x - c * delta.y) / det, y: (a * delta.y - b * delta.x) / det };
}

export const BADGE_SIZE = 20;

/** Badges are square; three digits need a little more room. */
export function badgeWidth(textWidth: number): number {
  return Math.max(BADGE_SIZE, Math.ceil(textWidth) + 8);
}
