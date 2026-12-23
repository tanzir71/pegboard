// Page order for PDF and slides: the way a person reads frames laid out on the canvas, or by name.

export interface Placed {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The Figma page it is on, counted from 0. Positions on different pages have nothing to do with each other. */
  pageAt?: number;
}

export type PageOrder = 'canvas' | 'name';

/**
 * Page by page, then rows from top to bottom, and left to right inside a row.
 * A frame joins the current row when its top edge sits above the middle of the row's first frame,
 * so frames that are a little out of line still read as one row.
 */
export function readingOrder<T extends Placed>(items: ReadonlyArray<T>): T[] {
  const pageOf = (item: Placed) => item.pageAt || 0;
  const byTop = items.slice().sort((a, b) => pageOf(a) - pageOf(b) || a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  let limit = -Infinity;
  for (const item of byTop) {
    const row = rows[rows.length - 1];
    if (row && pageOf(row[0]) === pageOf(item) && item.y < limit) {
      row.push(item);
    } else {
      rows.push([item]);
      limit = item.y + item.height / 2;
    }
  }
  const out: T[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x || a.y - b.y);
    for (const item of row) out.push(item);
  }
  return out;
}

/** By name, with numbers in order: "2 Intro" before "10 Pricing". */
export function nameOrder<T extends { name: string }>(items: ReadonlyArray<T>): T[] {
  return items.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

export function sortPages<T extends Placed>(items: ReadonlyArray<T>, order: PageOrder): T[] {
  return order === 'name' ? nameOrder(items) : readingOrder(items);
}
