// Small layout rules shared by the tools: the order layers are filled in, and where a new layer sits.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Sorts boxes the way a page is read: rows from the top, each row left to right.
 * A box belongs to a row when its top edge sits above the middle of the row's first box, so small offsets do not split a row.
 */
export function readingOrder<T extends Box>(items: ReadonlyArray<T>): T[] {
  const sorted = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && item.y < row[0].y + row[0].height / 2) row.push(item);
    else rows.push([item]);
  }
  const out: T[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x || a.y - b.y);
    for (const item of row) out.push(item);
  }
  return out;
}

/** Top-left position that centres an inner box in an outer one, on whole pixels. */
export function centreIn(outer: { width: number; height: number }, inner: { width: number; height: number }): { x: number; y: number } {
  return { x: Math.round((outer.width - inner.width) / 2), y: Math.round((outer.height - inner.height) / 2) };
}

/** Top-left position that puts a box of the given size around a centre point, on whole pixels. */
export function centreOn(point: { x: number; y: number }, size: { width: number; height: number }): { x: number; y: number } {
  return { x: Math.round(point.x - size.width / 2), y: Math.round(point.y - size.height / 2) };
}

/** Position for a box placed to the right of another, vertically centred on it. */
export function besideRight(anchor: Box, size: { width: number; height: number }, gap: number): { x: number; y: number } {
  return { x: Math.round(anchor.x + anchor.width + gap), y: Math.round(anchor.y + (anchor.height - size.height) / 2) };
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** True when `inner` lies within `outer`, give or take half a pixel. */
export function contains(outer: Box, inner: Box): boolean {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
}

/** Outer size of a grid of square cells: `columns` across, wrapping as needed. */
export function gridSize(count: number, columns: number, cell: number, gap: number): { width: number; height: number; rows: number } {
  const cols = Math.max(1, Math.min(columns, Math.max(1, count)));
  const rows = Math.max(1, Math.ceil(count / cols));
  return { width: cols * cell + (cols - 1) * gap, height: rows * cell + (rows - 1) * gap, rows };
}
