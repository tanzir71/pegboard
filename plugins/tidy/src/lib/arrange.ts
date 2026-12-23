// Arrange: grid layout maths. Positions in, positions out; the panel draws the result and the sandbox applies it.
import { baseName } from './match';
import { naturalCompare, readingOrder } from './order';

/** One layer to place. x, y, w and h describe its bounding box on the canvas. */
export interface ArrangeItem {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ArrangeSort = 'name' | 'position' | 'size' | 'flow';

/** Prototype links between the items, and the ones where a flow starts. */
export interface FlowLinks {
  links: ReadonlyArray<readonly [string, string]>;
  starts: ReadonlyArray<string>;
}

export type ArrangeGroup = 'none' | 'prefix' | 'size';

export interface ArrangeOptions {
  /** Pick the column count that makes the grid closest to a square. */
  auto: boolean;
  /** Used when auto is off. */
  columns: number;
  gapX: number;
  gapY: number;
  sort: ArrangeSort;
}

export const DEFAULT_ARRANGE: ArrangeOptions = { auto: true, columns: 4, gapX: 100, gapY: 100, sort: 'position' };

export interface Placement {
  id: string;
  /** Where the top-left corner of the bounding box goes. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ArrangeResult {
  /** In grid order: left to right, then down. */
  placements: Placement[];
  columns: number;
  rows: number;
  /** The grid's own bounding box. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Name in natural order, current position in reading order, or area with the largest first. */
export function sortItems(items: ReadonlyArray<ArrangeItem>, sort: ArrangeSort, flow?: FlowLinks): ArrangeItem[] {
  if (sort === 'flow') return flowOrder(items, flow || { links: [], starts: [] });
  if (sort === 'position') return readingOrder(items);
  if (sort === 'name') return items.slice().sort((a, b) => naturalCompare(a.name, b.name));
  return items.slice().sort((a, b) => b.w * b.h - a.w * a.h || naturalCompare(a.name, b.name));
}

/**
 * Follow the prototype: each flow from its start, screen after screen, then the screens no link reaches.
 * A flow without a marked start begins at a screen that nothing links to.
 */
export function flowOrder(items: ReadonlyArray<ArrangeItem>, flow: FlowLinks): ArrangeItem[] {
  const ordered = readingOrder(items);
  const byId: Record<string, ArrangeItem> = {};
  for (const item of items) byId[item.id] = item;
  const next: Record<string, string[]> = {};
  const reached: Record<string, boolean> = {};
  for (const [from, to] of flow.links) {
    if (!byId[from] || !byId[to] || from === to) continue;
    (next[from] || (next[from] = [])).push(to);
    reached[to] = true;
  }
  const out: ArrangeItem[] = [];
  const done: Record<string, boolean> = {};
  const follow = (start: string): void => {
    const queue = [start];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      if (done[id] || !byId[id]) continue;
      done[id] = true;
      out.push(byId[id]);
      for (const to of next[id] || []) queue.push(to);
    }
  };
  for (const id of flow.starts) follow(id);
  for (const item of ordered) if (next[item.id] && !reached[item.id]) follow(item.id);
  // Circles without a way in, then the loose ones.
  for (const item of ordered) if (next[item.id]) follow(item.id);
  for (const item of ordered) follow(item.id);
  return out;
}

/** The box around every item, or zeros for an empty list. */
export function boundsOf(items: ReadonlyArray<{ x: number; y: number; w: number; h: number }>): { x: number; y: number; w: number; h: number } {
  if (items.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const i of items) {
    minX = Math.min(minX, i.x);
    minY = Math.min(minY, i.y);
    maxX = Math.max(maxX, i.x + i.w);
    maxY = Math.max(maxY, i.y + i.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

const wholeGap = (gap: number) => Math.max(0, Math.round(gap));

function tracks(items: ReadonlyArray<ArrangeItem>, columns: number): { widths: number[]; heights: number[] } {
  const widths: number[] = [];
  const heights: number[] = [];
  items.forEach((item, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    // Round sizes up so a fractional frame never overlaps the next cell.
    widths[col] = Math.max(widths[col] || 0, Math.ceil(item.w));
    heights[row] = Math.max(heights[row] || 0, Math.ceil(item.h));
  });
  return { widths, heights };
}

const sum = (list: number[]) => list.reduce((total, n) => total + n, 0);

/**
 * Place items, in the order given, on a grid that starts at (originX, originY).
 * A column is as wide as its widest item and a row as tall as its tallest. Items sit at the top left of their cell,
 * so rows line up by their top edges. Every position is a whole pixel.
 */
export function gridLayout(items: ReadonlyArray<ArrangeItem>, columns: number, gapX: number, gapY: number, originX: number, originY: number): ArrangeResult {
  const x0 = Math.round(originX);
  const y0 = Math.round(originY);
  if (items.length === 0) return { placements: [], columns: 0, rows: 0, x: x0, y: y0, width: 0, height: 0 };
  const cols = Math.min(items.length, Math.max(1, Math.round(columns)));
  const gx = wholeGap(gapX);
  const gy = wholeGap(gapY);
  const { widths, heights } = tracks(items, cols);
  const lefts: number[] = [];
  const tops: number[] = [];
  let left = x0;
  for (const w of widths) {
    lefts.push(left);
    left += w + gx;
  }
  let top = y0;
  for (const h of heights) {
    tops.push(top);
    top += h + gy;
  }
  const placements = items.map((item, i) => ({ id: item.id, x: lefts[i % cols], y: tops[Math.floor(i / cols)], w: item.w, h: item.h }));
  return {
    placements,
    columns: cols,
    rows: heights.length,
    x: x0,
    y: y0,
    width: sum(widths) + gx * (widths.length - 1),
    height: sum(heights) + gy * (heights.length - 1),
  };
}

/** The column count whose grid is closest to a square. Between equally square grids the wider one wins. */
export function autoColumns(items: ReadonlyArray<ArrangeItem>, gapX: number, gapY: number): number {
  if (items.length === 0) return 0;
  const gx = wholeGap(gapX);
  const gy = wholeGap(gapY);
  let best = 1;
  let bestScore = Infinity;
  for (let cols = 1; cols <= items.length; cols++) {
    const { widths, heights } = tracks(items, cols);
    const width = sum(widths) + gx * (widths.length - 1);
    const height = sum(heights) + gy * (heights.length - 1);
    const score = width > 0 && height > 0 ? Math.abs(Math.log(width / height)) : Infinity;
    if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && cols > best)) {
      best = cols;
      bestScore = score;
    }
  }
  return best;
}

/** Sort, choose columns and lay out. The grid keeps the top-left corner of the items' current bounding box. */
export function arrange(items: ReadonlyArray<ArrangeItem>, options: ArrangeOptions, flow?: FlowLinks): ArrangeResult {
  const sorted = sortItems(items, options.sort, flow);
  const origin = boundsOf(items);
  const columns = options.auto ? autoColumns(sorted, options.gapX, options.gapY) : options.columns;
  return gridLayout(sorted, columns, options.gapX, options.gapY, origin.x, origin.y);
}

/** The frame of a section that wraps the grid with `padding` on every side. */
export function sectionBox(result: ArrangeResult, padding: number): { x: number; y: number; w: number; h: number } {
  const pad = Math.max(0, Math.round(padding));
  return { x: result.x - pad, y: result.y - pad, w: Math.max(1, result.width + pad * 2), h: Math.max(1, result.height + pad * 2) };
}

/** How many of the placements differ from where the items are now. */
export function movedCount(items: ReadonlyArray<ArrangeItem>, result: ArrangeResult): number {
  const now: Record<string, ArrangeItem> = {};
  for (const item of items) now[item.id] = item;
  let moved = 0;
  for (const p of result.placements) {
    const item = now[p.id];
    if (item && (Math.abs(item.x - p.x) > 0.001 || Math.abs(item.y - p.y) > 0.001)) moved++;
  }
  return moved;
}

export interface ArrangedGroup {
  name: string;
  result: ArrangeResult;
}

/** What the items of one group share: the start of their name, or their size. */
export function groupKey(item: ArrangeItem, by: ArrangeGroup): string {
  if (by === 'size') return `${Math.round(item.w)} × ${Math.round(item.h)}`;
  const slash = item.name.indexOf('/');
  const head = slash > 0 ? item.name.slice(0, slash) : baseName(item.name);
  return head.trim() || 'Other';
}

/**
 * Give every group a grid of its own, one below the other. `space` is the room between two grids.
 * Groups come in the order of their first item, except by size, where the largest come first.
 */
export function arrangeGroups(items: ReadonlyArray<ArrangeItem>, by: ArrangeGroup, options: ArrangeOptions, space: number, flow?: FlowLinks): { all: ArrangeResult; groups: ArrangedGroup[] } {
  if (by === 'none') {
    const result = arrange(items, options, flow);
    return { all: result, groups: items.length > 0 ? [{ name: '', result }] : [] };
  }
  const sorted = sortItems(items, options.sort, flow);
  const byKey: Record<string, ArrangeItem[]> = {};
  const order: string[] = [];
  for (const item of sorted) {
    const key = groupKey(item, by);
    if (!byKey[key]) {
      byKey[key] = [];
      order.push(key);
    }
    byKey[key].push(item);
  }
  if (by === 'size') order.sort((a, b) => byKey[b][0].w * byKey[b][0].h - byKey[a][0].w * byKey[a][0].h);
  const origin = boundsOf(items);
  const groups: ArrangedGroup[] = [];
  let top = Math.round(origin.y);
  for (const name of order) {
    const list = byKey[name];
    const columns = options.auto ? autoColumns(list, options.gapX, options.gapY) : options.columns;
    const result = gridLayout(list, columns, options.gapX, options.gapY, origin.x, top);
    groups.push({ name, result });
    top = result.y + result.height + Math.max(0, Math.round(space));
  }
  const last = groups[groups.length - 1];
  const all: ArrangeResult = {
    placements: groups.reduce<Placement[]>((out, g) => out.concat(g.result.placements), []),
    columns: Math.max(0, ...groups.map((g) => g.result.columns)),
    rows: groups.reduce((n, g) => n + g.result.rows, 0),
    x: Math.round(origin.x),
    y: Math.round(origin.y),
    width: Math.max(0, ...groups.map((g) => g.result.width)),
    height: last ? last.result.y + last.result.height - Math.round(origin.y) : 0,
  };
  return { all, groups };
}
