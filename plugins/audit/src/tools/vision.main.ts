// Vision, sandbox side: exports the selected frame as PNG for the UI to simulate, and places the results back on the canvas.
import { firstSolid, pageOf, solidPaint } from '@ofp/sandbox';
import { luminance } from '@ofp/shared';
import { captionSize, fitExport, freeSpotRight, type Rect as Box } from '../lib/vision';
import { GENERATED_KEY, pageBox } from './common.main';

export interface VisionSource {
  id: string;
  name: string;
  /** Size of the layer on the canvas. */
  width: number;
  height: number;
  /** Pixel size of the PNG. */
  pixelWidth: number;
  pixelHeight: number;
  /** True when the export was scaled down to stay inside 2048 px a side. */
  reduced: boolean;
  bytes: Uint8Array;
}

export interface VisionPlacement {
  label: string;
  bytes: Uint8Array;
}

async function pickNode(id: string | null): Promise<SceneNode> {
  if (id) {
    const found = await figma.getNodeByIdAsync(id);
    if (found && !found.removed && found.type !== 'PAGE' && found.type !== 'DOCUMENT' && pageOf(found) === figma.currentPage) return found as SceneNode;
  }
  const sel = figma.currentPage.selection;
  if (sel.length === 0) throw new Error('Select a frame first.');
  if (sel.length > 1) throw new Error('Select one frame. Group or frame the layers to check them together.');
  return sel[0];
}

/** The top-level layer a node lives in, which is what has to stay clear when placing copies beside it. */
function topLevel(node: SceneNode): SceneNode {
  let n: SceneNode = node;
  while (n.parent && n.parent.type !== 'PAGE' && n.parent.type !== 'DOCUMENT') n = n.parent as SceneNode;
  return n;
}

export const visionHandlers = {
  /** Export one layer as PNG, scaled so neither side passes 2048 px. */
  'vision.read': async (p: { id: string | null }): Promise<VisionSource> => {
    const node = await pickNode(p.id);
    if (!node.visible) throw new Error('That layer is hidden. Show it or pick another.');
    const box = pageBox(node);
    if (box.width < 1 || box.height < 1) throw new Error('That layer is too small to render.');
    const fit = fitExport(box.width, box.height);
    // Absolute bounds keep the image the same shape as the layer, so the copies line up with the original.
    const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: fit.width }, useAbsoluteBounds: true });
    return { id: node.id, name: node.name, width: box.width, height: box.height, pixelWidth: fit.width, pixelHeight: fit.height, reduced: fit.scale < 1, bytes };
  },

  /** Place simulated images beside the original, each with a caption, grouped so they move and delete as one. */
  'vision.place': async (p: { id: string; items: VisionPlacement[] }): Promise<{ placed: number }> => {
    const node = await figma.getNodeByIdAsync(p.id);
    if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') throw new Error('The original layer is gone. Read a frame again.');
    const source = node as SceneNode;
    if (pageOf(source) !== figma.currentPage) throw new Error('The original is on another page. Open that page and try again.');
    if (p.items.length === 0) throw new Error('Nothing to place.');

    const box = pageBox(source);
    const gap = Math.max(40, Math.round(box.width * 0.08));
    const fontSize = captionSize(box.width);
    const captionGap = Math.round(fontSize * 0.75);
    const captionHeight = Math.round(fontSize * 1.5) + captionGap;
    const strip = { width: p.items.length * box.width + (p.items.length - 1) * gap, height: box.height + captionHeight };
    const obstacles: Box[] = figma.currentPage.children.map((child) => pageBox(child));
    const origin = pageBox(topLevel(source));
    // Captions sit above the images, so the strip that has to be free starts a caption higher than the original.
    const spot = freeSpotRight({ x: origin.x, y: box.y - captionHeight, width: origin.width, height: strip.height }, strip, obstacles, gap);

    await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });
    const pageColour = firstSolid(figma.currentPage.backgrounds);
    const ink = pageColour && luminance(pageColour) < 0.4 ? { r: 0.94, g: 0.95, b: 0.96 } : { r: 0.07, g: 0.09, b: 0.12 };

    const made: SceneNode[] = [];
    for (let i = 0; i < p.items.length; i++) {
      const item = p.items[i];
      const x = spot.x + i * (box.width + gap);
      const image = figma.createImage(item.bytes);
      const rect = figma.createRectangle();
      rect.name = `${source.name} · ${item.label}`;
      rect.resize(box.width, box.height);
      rect.x = x;
      rect.y = box.y;
      rect.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
      const caption = figma.createText();
      caption.fontName = { family: 'Inter', style: 'Medium' };
      caption.fontSize = fontSize;
      caption.characters = item.label;
      caption.fills = [solidPaint(ink)];
      caption.name = item.label;
      caption.x = x;
      caption.y = box.y - captionGap - caption.height;
      made.push(rect, caption);
    }
    const group = figma.group(made, figma.currentPage);
    group.name = `Vision · ${source.name}`;
    group.setPluginData(GENERATED_KEY, 'vision');
    figma.currentPage.selection = [group];
    figma.viewport.scrollAndZoomIntoView([source, group]);
    figma.commitUndo();
    return { placed: p.items.length };
  },
};
