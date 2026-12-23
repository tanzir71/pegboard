// Places many frames on one picture: a long column, a strip or a grid.
import { EXPORT_LIMIT } from './scale';

export type BoardLayout = 'column' | 'row' | 'grid';

export interface BoardOptions {
  layout: BoardLayout;
  /** Space between frames and around them, in px of the finished picture. */
  gap: number;
  margin: number;
  /** For a grid. 0 picks a number that keeps the picture close to square. */
  columns: number;
  /** Width of the whole picture for a column or a grid, height for a strip. */
  size: number;
}

export interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Board {
  width: number;
  height: number;
  tiles: Tile[];
  /** True when the picture came out smaller than asked for because it would have been too large to write. */
  reduced: boolean;
}

interface Size {
  width: number;
  height: number;
}

/** WebP stops at 16383 px a side, and larger pictures fail to open in many apps anyway. */
export const BOARD_SIDE = 16383;
export const BOARD_PIXELS = EXPORT_LIMIT.pixels;

export function gridColumns(frames: ReadonlyArray<Size>, columns: number): number {
  if (frames.length === 0) return 1;
  if (columns > 0) return Math.min(frames.length, Math.round(columns));
  const shape = frames.reduce((sum, f) => sum + f.height / f.width, 0) / frames.length;
  return Math.max(1, Math.min(frames.length, Math.round(Math.sqrt(frames.length * shape))));
}

function place(frames: ReadonlyArray<Size>, o: BoardOptions): Board {
  const tiles: Tile[] = [];
  const { gap, margin } = o;
  if (o.layout === 'row') {
    const height = Math.max(1, o.size - 2 * margin);
    let x = margin;
    for (const f of frames) {
      const width = (f.width / f.height) * height;
      tiles.push({ x, y: margin, width, height });
      x += width + gap;
    }
    return { width: x - gap + margin, height: o.size, tiles, reduced: false };
  }
  const columns = o.layout === 'grid' ? gridColumns(frames, o.columns) : 1;
  const width = Math.max(1, (o.size - 2 * margin - gap * (columns - 1)) / columns);
  let y = margin;
  for (let i = 0; i < frames.length; i += columns) {
    const row = frames.slice(i, i + columns).map((f) => (f.height / f.width) * width);
    row.forEach((height, c) => tiles.push({ x: margin + c * (width + gap), y, width, height }));
    y += Math.max(...row) + gap;
  }
  return { width: o.size, height: y - gap + margin, tiles, reduced: false };
}

/** Where every frame goes. Everything shrinks together when the picture would get too large. */
export function boardOf(frames: ReadonlyArray<Size>, options: BoardOptions): Board {
  if (frames.length === 0) return { width: 0, height: 0, tiles: [], reduced: false };
  const wanted = place(frames, options);
  const k = Math.min(
    1,
    BOARD_SIDE / Math.max(wanted.width, wanted.height),
    Math.sqrt(BOARD_PIXELS / (wanted.width * wanted.height)),
  );
  const by = (n: number) => Math.round(n * k);
  return {
    width: Math.max(1, Math.floor(wanted.width * k)),
    height: Math.max(1, Math.floor(wanted.height * k)),
    // Both edges are rounded, not the size, so neighbours never leave a hairline between them.
    tiles: wanted.tiles.map((t) => ({ x: by(t.x), y: by(t.y), width: Math.max(1, by(t.x + t.width) - by(t.x)), height: Math.max(1, by(t.y + t.height) - by(t.y)) })),
    reduced: k < 0.999,
  };
}
