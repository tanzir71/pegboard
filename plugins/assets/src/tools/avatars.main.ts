// Avatars, sandbox side: image fills for the selected layers, and a grid of avatars drawn as vector layers.
import { emit, pause, placeOnPage, solidPaint } from '@ofp/sandbox';
import { hexToRgb } from '@ofp/shared';
import { gridColumns, type AvatarItem } from '../lib/avatars';
import { gridSize } from '../lib/layout';
import { nodeFromSvg } from '../sandbox/place';
import { fillTargets, fillWithImage, type Targets } from '../sandbox/targets';

const FONT: FontName = { family: 'Inter', style: 'Medium' };
const MIN_SIZE = 8;
const MAX_SIZE = 1024;

/** Initials become a frame with a real text layer, so the letters stay editable and never depend on SVG text import. */
function drawInitials(item: Extract<AvatarItem, { kind: 'initials' }>, size: number): FrameNode {
  const frame = figma.createFrame();
  frame.name = item.name;
  frame.layoutMode = 'HORIZONTAL';
  frame.primaryAxisSizingMode = 'FIXED';
  frame.counterAxisSizingMode = 'FIXED';
  frame.primaryAxisAlignItems = 'CENTER';
  frame.counterAxisAlignItems = 'CENTER';
  frame.resize(size, size);
  const background = item.background ? hexToRgb(item.background) : null;
  frame.fills = background ? [solidPaint(background)] : [];
  if (item.text !== '') {
    const text = figma.createText();
    text.fontName = FONT;
    text.characters = item.text;
    text.fontSize = Math.max(1, Math.round(size * 0.42));
    text.fills = [solidPaint(hexToRgb(item.color) || { r: 1, g: 1, b: 1 })];
    frame.appendChild(text);
  }
  return frame;
}

export const avatarsHandlers = {
  /** The selected layers an avatar can fill, in reading order. */
  'avatars.targets': (): Targets => fillTargets(),

  /** Sets one PNG avatar as a layer's fill. Called once per layer so progress shows and messages stay small. */
  'avatars.fill': async (p: { id: string; bytes: Uint8Array; round: boolean }): Promise<{ ok: boolean; reason: string }> => {
    const res = await fillWithImage(p.id, p.bytes);
    const node = res.node;
    if (res.ok && p.round && node && (node.type === 'RECTANGLE' || node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE')) {
      try {
        node.cornerRadius = Math.min(node.width, node.height) / 2;
      } catch (_err) {
        // The fill is in place. A layer that refuses a corner radius keeps its own shape.
      }
    }
    return { ok: res.ok, reason: res.reason };
  },

  /** Closes a run of fills as one undo step. */
  'avatars.commit': (): void => {
    figma.commitUndo();
  },

  /** Draws every avatar as vector layers inside one wrapping auto-layout frame, to the right of the page's content. */
  'avatars.insert': async (p: { items: AvatarItem[]; size: number; round: boolean; title: string }): Promise<{ id: string; placed: number; failed: number }> => {
    if (p.items.length === 0) throw new Error('Add at least one name first.');
    const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(p.size)));
    const gap = Math.max(4, Math.round(size / 4));
    const total = p.items.length;
    if (p.items.some((item) => item.kind === 'initials')) await figma.loadFontAsync(FONT);

    const grid = figma.createFrame();
    grid.name = `Avatars / ${p.title}`;
    grid.fills = [];
    grid.clipsContent = false;
    grid.layoutMode = 'HORIZONTAL';
    grid.layoutWrap = 'WRAP';
    grid.itemSpacing = gap;
    grid.counterAxisSpacing = gap;
    grid.primaryAxisSizingMode = 'FIXED';
    grid.resize(gridSize(total, gridColumns(total), size, gap).width, size);
    // After resize(), which sets both axes to fixed: the frame has to grow with its rows.
    grid.counterAxisSizingMode = 'AUTO';

    let placed = 0;
    let failed = 0;
    for (let i = 0; i < total; i++) {
      const item = p.items[i];
      try {
        const node = item.kind === 'initials' ? drawInitials(item, size) : nodeFromSvg(item.svg, item.name, size);
        node.clipsContent = true;
        if (p.round) node.cornerRadius = size / 2;
        grid.appendChild(node);
        placed++;
      } catch (_err) {
        failed++;
      }
      if (i % 6 === 5) {
        emit('avatars.progress', { done: i + 1, total });
        await pause();
      }
    }
    if (placed === 0) {
      grid.remove();
      throw new Error('Figma could not draw these avatars.');
    }
    placeOnPage(grid);
    figma.currentPage.selection = [grid];
    figma.commitUndo();
    return { id: grid.id, placed, failed };
  },
};
