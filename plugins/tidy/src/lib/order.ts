// Ordering shared by Rename and Arrange: natural name order and reading order on the canvas.

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CHUNK = /(\d+)|(\D+)/g;
const DIGITS = /^\d+$/;

/** Natural order: runs of digits compare as numbers, so "Frame 2" sorts before "Frame 10". Case is ignored. */
export function naturalCompare(a: string, b: string): number {
  const ca = a.toLowerCase().match(CHUNK) || [];
  const cb = b.toLowerCase().match(CHUNK) || [];
  const shared = Math.min(ca.length, cb.length);
  // "01" and "1" are the same number. Remember which had less padding and use it only when nothing else differs.
  let padding = 0;
  for (let i = 0; i < shared; i++) {
    const x = ca[i];
    const y = cb[i];
    if (x === y) continue;
    if (DIGITS.test(x) && DIGITS.test(y)) {
      const nx = x.replace(/^0+(?=\d)/, '');
      const ny = y.replace(/^0+(?=\d)/, '');
      if (nx.length !== ny.length) return nx.length - ny.length;
      if (nx !== ny) return nx < ny ? -1 : 1;
      if (padding === 0) padding = x.length - y.length;
      continue;
    }
    return x < y ? -1 : 1;
  }
  if (ca.length !== cb.length) return ca.length - cb.length;
  if (padding !== 0) return padding;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Sort into bands along one axis, then along the other inside each band.
 * An item joins the band of the first item it overlaps by at least half of the smaller extent,
 * so frames that sit side by side but are a few pixels out of line still read as one row.
 */
function banded<T extends Placed>(items: ReadonlyArray<T>, rows: boolean): T[] {
  const start = (i: T) => (rows ? i.y : i.x);
  const size = (i: T) => (rows ? i.h : i.w);
  const cross = (i: T) => (rows ? i.x : i.y);
  const sorted = items.slice().sort((a, b) => start(a) - start(b) || cross(a) - cross(b));
  const out: T[] = [];
  let band: T[] = [];
  let lo = 0;
  let hi = 0;
  const flush = () => {
    band.sort((a, b) => cross(a) - cross(b) || start(a) - start(b));
    for (const item of band) out.push(item);
    band = [];
  };
  for (const item of sorted) {
    if (band.length > 0) {
      const s = start(item);
      const e = s + size(item);
      const overlap = Math.min(hi, e) - Math.max(lo, s);
      const smaller = Math.min(hi - lo, e - s);
      const same = smaller > 0 ? overlap >= smaller * 0.5 : s >= lo && s <= hi;
      if (!same) flush();
    }
    if (band.length === 0) {
      lo = start(item);
      hi = lo + size(item);
    }
    band.push(item);
  }
  flush();
  return out;
}

/** Rows from top to bottom, left to right inside a row. */
export function readingOrder<T extends Placed>(items: ReadonlyArray<T>): T[] {
  return banded(items, true);
}

/** Columns from left to right, top to bottom inside a column. */
export function columnOrder<T extends Placed>(items: ReadonlyArray<T>): T[] {
  return banded(items, false);
}

/**
 * Compare two layers by where they sit in the layers panel, top first.
 * A path is the list of child indexes from the page down to the layer. Higher indexes sit higher in the panel,
 * and a parent sits above everything inside it.
 */
export function comparePanelPaths(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i++) {
    if (a[i] !== b[i]) return b[i] - a[i];
  }
  return a.length - b.length;
}
