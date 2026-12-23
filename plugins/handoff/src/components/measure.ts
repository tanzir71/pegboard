// Where the distance lines go in the drawing of two layers. Pure, in the coordinates of the two boxes.
import { distanceBetween, type Box } from '../lib/inspect';

export interface MeasureLine {
  axis: 'x' | 'y';
  /** Start of the line: its left or top end. */
  x: number;
  y: number;
  /** Length along the axis, which is also the distance. */
  length: number;
}

const holds = (outer: Box, inner: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** Middle of the stretch two ranges share. */
function sharedMiddle(aStart: number, aSize: number, bStart: number, bSize: number): number {
  return (Math.max(aStart, bStart) + Math.min(aStart + aSize, bStart + bSize)) / 2;
}

/**
 * One line for each positive distance. Inside each other: up to four, from the inner box to the outer edges.
 * Side by side: one line across the gap. Diagonal: two lines that meet, corner to corner.
 */
export function measureLines(a: Box, b: Box): MeasureLine[] {
  const d = distanceBetween(a, b);
  const lines: MeasureLine[] = [];
  if (d.insets) {
    const outer = holds(a, b) ? a : b;
    const inner = outer === a ? b : a;
    const cx = inner.x + inner.width / 2;
    const cy = inner.y + inner.height / 2;
    lines.push(
      { axis: 'y', x: cx, y: outer.y, length: d.insets.top },
      { axis: 'x', x: inner.x + inner.width, y: cy, length: d.insets.right },
      { axis: 'y', x: cx, y: inner.y + inner.height, length: d.insets.bottom },
      { axis: 'x', x: outer.x, y: cy, length: d.insets.left },
    );
    return lines.filter((l) => l.length > 0);
  }
  const left = a.x <= b.x ? a : b;
  const right = left === a ? b : a;
  const top = a.y <= b.y ? a : b;
  const bottom = top === a ? b : a;
  if (d.horizontal > 0) {
    const y = d.vertical > 0 ? top.y + top.height : sharedMiddle(a.y, a.height, b.y, b.height);
    lines.push({ axis: 'x', x: left.x + left.width, y, length: d.horizontal });
  }
  if (d.vertical > 0) {
    const x = d.horizontal > 0 ? (bottom === right ? right.x : left.x + left.width) : sharedMiddle(a.x, a.width, b.x, b.width);
    lines.push({ axis: 'y', x, y: top.y + top.height, length: d.vertical });
  }
  return lines;
}

/** The box around both, for fitting the drawing. */
export function unionBox(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
