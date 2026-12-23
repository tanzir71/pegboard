// Patterns, sandbox side: a pattern goes on the canvas as a pattern fill, an image fill, a frame of vectors or a component.
import { insideInstance } from '@ofp/sandbox';
import { finish, paint, svgFrame } from '../canvas';

const HOLDER = 'patterns.tiles';
const TILE = 'patterns.tile';

/** A frame with the drawing in it, its layers named, and the background as its own fill. */
function drawn(p: { svg: string; name: string; width: number; height: number; background: string | null; names?: string[] }): FrameNode {
  const frame = svgFrame(p.svg);
  frame.name = p.name;
  frame.resize(Math.max(1, p.width), Math.max(1, p.height));
  frame.clipsContent = true;
  frame.fills = p.background ? [paint(p.background)] : [];
  const names = p.names;
  if (names && names.length === frame.children.length) frame.children.forEach((c, i) => (c.name = names[i]));
  return frame;
}

/** The frame on this page that holds the tiles of pattern fills, also when it was put into a section. Made on first use. */
function tileHolder(): FrameNode {
  for (const n of figma.currentPage.findAllWithCriteria({ types: ['FRAME'], pluginData: { keys: [HOLDER] } })) if (n.type === 'FRAME' && !insideInstance(n)) return n;
  const holder = figma.createFrame();
  holder.name = 'Pattern tiles';
  holder.setPluginData(HOLDER, '1');
  holder.fills = [];
  holder.clipsContent = false;
  holder.layoutMode = 'VERTICAL';
  holder.primaryAxisSizingMode = 'AUTO';
  holder.counterAxisSizingMode = 'AUTO';
  holder.itemSpacing = 24;
  return holder;
}

/** Put a tile in the holder. A new holder goes to the left of everything on the page, and it grows to the left too. */
function store(tile: SceneNode, holder: FrameNode): void {
  const fresh = holder.children.length === 0;
  const before = holder.width;
  holder.appendChild(tile);
  if (!fresh) {
    holder.x -= Math.max(0, holder.width - before);
    return;
  }
  let left = Infinity;
  let top = Infinity;
  for (const n of figma.currentPage.children) {
    if (n === holder) continue;
    left = Math.min(left, n.x);
    top = Math.min(top, n.y);
  }
  holder.x = (left === Infinity ? 0 : left) - 120 - holder.width;
  holder.y = top === Infinity ? 0 : top;
}

/** A short name for a drawing, so the same tile is not put on the page twice. */
function hashOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${text.length}`;
}

function insideTiles(node: BaseNode | null): boolean {
  for (let n = node; n && n.type !== 'PAGE'; n = n.parent) if ('getPluginData' in n && n.getPluginData(HOLDER) !== '') return true;
  return false;
}

export const patternsHandlers = {
  /** A frame filled with the pattern, one vector per colour where shapes allow it. As a component when asked. */
  'patterns.insert': (p: { svg: string; name: string; width: number; height: number; background: string | null; names?: string[]; component?: boolean }): { marks: number } => {
    const frame = drawn(p);
    const marks = frame.children.length;
    finish(p.component ? figma.createComponentFromNode(frame) : frame);
    return { marks };
  },

  /**
   * Fill the selected layers with a pattern paint, or a new rectangle when nothing is selected. The paint repeats a
   * layer of this file, so the tile is kept on the page in a frame of its own.
   */
  'patterns.fill': async (p: {
    tile: { svg: string; width: number; height: number; background: string | null; names: string[] };
    name: string;
    width: number;
    height: number;
  }): Promise<{ applied: number; skipped: number; created: boolean }> => {
    const targets = figma.currentPage.selection.filter((n) => !insideTiles(n));
    const holder = tileHolder();
    const fresh = holder.children.length === 0;
    const hash = hashOf(`${p.tile.svg}${p.tile.background}`);
    let tile: SceneNode | undefined = holder.children.filter((n) => n.getPluginData(TILE) === hash)[0];
    const isNew = !tile;
    if (!tile) {
      try {
        tile = drawn({ ...p.tile, name: p.name });
      } catch (err) {
        if (fresh) holder.remove();
        throw err;
      }
      tile.setPluginData(TILE, hash);
      store(tile, holder);
    }
    const fill: PatternPaint = { type: 'PATTERN', sourceNodeId: tile.id, tileType: 'RECTANGULAR', scalingFactor: 1, spacing: { x: 0, y: 0 }, horizontalAlignment: 'START' };

    let applied = 0;
    let skipped = figma.currentPage.selection.length - targets.length;
    let reason = '';
    let made: RectangleNode | null = null;
    if (figma.currentPage.selection.length === 0) {
      made = figma.createRectangle();
      made.name = p.name;
      made.resize(Math.max(1, p.width), Math.max(1, p.height));
    }
    for (const node of made ? [made] : targets) {
      // Groups and a few other layers have no fill of their own.
      if (!('setFillsAsync' in node)) {
        skipped++;
        continue;
      }
      try {
        await node.setFillsAsync([fill]);
        applied++;
      } catch (err) {
        reason = err instanceof Error ? err.message : String(err);
        skipped++;
      }
    }
    if (applied === 0) {
      // Leave nothing behind when no layer took the fill.
      if (made) made.remove();
      if (isNew) tile.remove();
      if (fresh && !holder.removed) holder.remove();
      if (reason) throw new Error(`Figma did not take the pattern fill. Try an image fill instead. (${reason})`);
      return { applied, skipped, created: false };
    }
    if (made) finish(made);
    else figma.commitUndo();
    return { applied, skipped, created: made !== null };
  },

  /**
   * Apply one rasterised tile as a TILE image fill. With layers selected their fills are replaced;
   * with nothing selected a new rectangle of the given size is made.
   */
  'patterns.applyTile': (p: { bytes: Uint8Array; scale: number; name: string; width: number; height: number }): { applied: number; skipped: number; created: boolean } => {
    let image: Image;
    try {
      image = figma.createImage(p.bytes);
    } catch (_err) {
      throw new Error('Figma could not read the tile image. Try a smaller tile.');
    }
    // Tiles are drawn at a few pixels per unit, down to less than one for very large ones.
    const fill: ImagePaint = { type: 'IMAGE', imageHash: image.hash, scaleMode: 'TILE', scalingFactor: 1 / Math.max(0.05, p.scale) };
    const selection = figma.currentPage.selection;
    if (selection.length === 0) {
      const rect = figma.createRectangle();
      rect.name = p.name;
      rect.resize(Math.max(1, p.width), Math.max(1, p.height));
      rect.fills = [fill];
      finish(rect);
      return { applied: 1, skipped: 0, created: true };
    }
    let applied = 0;
    let skipped = 0;
    for (const node of selection) {
      // Groups and a few other layers have no fill of their own.
      if (!('fills' in node)) {
        skipped++;
        continue;
      }
      try {
        node.fills = [fill];
        applied++;
      } catch (_err) {
        skipped++;
      }
    }
    if (applied > 0) figma.commitUndo();
    return { applied, skipped, created: false };
  },
};
