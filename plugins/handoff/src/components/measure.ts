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

export interface Neighbour extends Box {
  id: string;
  name: string;
}

export interface AroundLine extends MeasureLine {
  side: 'top' | 'right' | 'bottom' | 'left';
  /** What the distance is measured to. Null for the edge of the parent. */
  to: Neighbour | null;
}

/**
 * From a layer outwards on all four sides: to the nearest sibling that stands in that direction, or else to the edge
 * of the parent. A sibling that overlaps the layer is in no direction. Without a parent only siblings count.
 */
export function aroundLines(box: Box, parent: Box | null, siblings: ReadonlyArray<Neighbour>): AroundLine[] {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const side = (name: AroundLine['side'], distance: (s: Box) => number, faces: (s: Box) => boolean, edge: number | null): AroundLine | null => {
    let to: Neighbour | null = null;
    let length = edge;
    for (const s of siblings) {
      const d = distance(s);
      if (!faces(s) || d < 0) continue;
      // Behind the edge of the parent nobody measures to a sibling.
      if (to === null ? length === null || length < 0 || d <= length : d < (length as number)) {
        to = s;
        length = d;
      }
    }
    if (length === null || length < 0) return null;
    const axis = name === 'left' || name === 'right' ? 'x' : 'y';
    const cx = to ? sharedMiddle(box.x, box.width, to.x, to.width) : box.x + box.width / 2;
    const cy = to ? sharedMiddle(box.y, box.height, to.y, to.height) : box.y + box.height / 2;
    const rounded = Math.round(length * 100) / 100;
    return { side: name, to, axis, length: rounded, x: name === 'left' ? box.x - length : name === 'right' ? right : cx, y: name === 'top' ? box.y - length : name === 'bottom' ? bottom : cy };
  };
  const beside = (s: Box) => s.y < bottom && s.y + s.height > box.y;
  const above = (s: Box) => s.x < right && s.x + s.width > box.x;
  return [
    side('top', (s) => box.y - (s.y + s.height), above, parent ? box.y - parent.y : null),
    side('right', (s) => s.x - right, beside, parent ? parent.x + parent.width - right : null),
    side('bottom', (s) => s.y - bottom, above, parent ? parent.y + parent.height - bottom : null),
    side('left', (s) => box.x - (s.x + s.width), beside, parent ? box.x - parent.x : null),
  ].filter((l): l is AroundLine => l !== null);
}
