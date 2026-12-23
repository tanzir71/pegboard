// Draws one design at another size. The preview, the export and what is placed on the canvas all follow the same plan.
import type { Edges } from '../lib/edges';
import { bandsOf, howToResize, lay, type Box, type Focus, type ResizeMode } from '../lib/resize';
import { behindFor, drawBehind, type Backdrop, type Behind } from './shotart';

/** 'edges' carries the colours of the design's own edges on. */
export type Room = Backdrop | { kind: 'edges' };

export interface Resized {
  width: number;
  height: number;
  how: 'crop' | 'fit';
  /** Where the design lies. */
  at: Box;
  bands: Array<Box & { hex: string }>;
  /** What fills the room when the edges cannot be carried on. null when nothing shows behind the design. */
  behind: Behind | null;
}

export interface ResizeInput {
  design: { width: number; height: number };
  target: { width: number; height: number };
  mode: ResizeMode;
  focus?: Focus;
  edges: Edges;
  room: Room;
  colors: ReadonlyArray<string>;
  picture: HTMLCanvasElement | undefined;
  layer: HTMLCanvasElement | null;
}

export function planResized(input: ResizeInput): Resized {
  const { design, target, room } = input;
  const how = howToResize(input.mode, design, target, input.edges);
  const bands = how === 'fit' && room.kind === 'edges' ? bandsOf(design, target, input.edges) : [];
  const filled = how === 'crop' || bands.length > 0;
  // Edges with several colours cannot be carried on, so the design itself is blurred behind instead.
  const backdrop: Backdrop = room.kind === 'edges' ? { kind: 'blur' } : room;
  return {
    width: target.width,
    height: target.height,
    how,
    at: lay(how, design, target, input.focus),
    bands,
    behind: filled ? null : behindFor(backdrop, input.colors, input.picture, target.height / target.width, input.layer),
  };
}

export function drawResized(ctx: CanvasRenderingContext2D, plan: Resized, picture: HTMLCanvasElement | undefined, k = 1): void {
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  if (plan.behind) drawBehind(ctx, plan.behind, plan.width, plan.height);
  // A pixel further under the design at any scale: two soft edges side by side would let what is behind show through.
  const under = 1 / k;
  for (const band of plan.bands) {
    ctx.fillStyle = band.hex;
    ctx.fillRect(band.x - under, band.y - under, band.width + 2 * under, band.height + 2 * under);
  }
  const { x, y, width, height } = plan.at;
  if (picture) ctx.drawImage(picture, x, y, width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
