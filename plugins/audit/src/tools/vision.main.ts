// Vision, sandbox side: exports the selected frame as PNG for the UI to simulate, lists its colours by layer,
// and places the simulated copies back on the canvas.
import { firstSolid, pageOf, solidPaint } from '@ofp/sandbox';
import { luminance, rgbToHex } from '@ofp/shared';
import type { FrameColour, FrameColours } from '../lib/confuse';
import { captionSize, fitExport, freeSpotRight, placeGrid, type Rect as Box } from '../lib/vision';
import { GENERATED_KEY, breathe, isGenerated, newPace, pageBox, walkScope } from './common.main';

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

/** More colours than this in one frame are left out, the least used first. Pairs grow with the square of it. */
const COLOUR_CAP = 80;
/** Layers remembered per colour, for selecting them. */
const ID_CAP = 300;

const strong = (p: Paint) => p.visible !== false && (p.opacity === undefined || p.opacity >= 0.5);

/** The solid colours a layer shows: fills, strokes with a width, and every run of a text. Faint paints are left out. */
function coloursOf(node: SceneNode): string[] {
  const out: string[] = [];
  const add = (paints: ReadonlyArray<Paint>) => {
    for (const p of paints) if (p.type === 'SOLID' && strong(p)) out.push(rgbToHex(p.color));
  };
  if ('fills' in node) {
    if (node.fills !== figma.mixed) add(node.fills);
    else if (node.type === 'TEXT') for (const run of node.getStyledTextSegments(['fills'])) add(run.fills);
  }
  if ('strokes' in node && !('strokeWeight' in node && node.strokeWeight === 0)) add(node.strokes);
  return Array.from(new Set(out));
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

  /** Every solid colour in one layer and everything inside it, with the layers that use it. The most used come first. */
  'vision.colours': async (p: { id: string }): Promise<FrameColours> => {
    const node = await pickNode(p.id);
    const found = new Map<string, FrameColour>();
    const pace = newPace();
    for (const layer of walkScope([node], pace)) {
      await breathe(pace);
      if (isGenerated(layer) || !layer.visible || ('opacity' in layer && layer.opacity < 0.1)) {
        pace.skip = true;
        continue;
      }
      for (const hex of coloursOf(layer)) {
        let colour = found.get(hex);
        if (!colour) {
          colour = { hex, layers: 0, ids: [], names: [] };
          found.set(hex, colour);
        }
        colour.layers++;
        if (colour.ids.length < ID_CAP) colour.ids.push(layer.id);
        if (colour.names.length < 3 && colour.names.indexOf(layer.name) === -1) colour.names.push(layer.name);
      }
    }
    const colours = Array.from(found.values()).sort((a, b) => b.layers - a.layers);
    return { colours: colours.slice(0, COLOUR_CAP), more: Math.max(0, colours.length - COLOUR_CAP) };
  },

  /** Place simulated images beside the original in rows of four, each with a caption, grouped so they move and delete as one. */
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
    const grid = placeGrid(p.items.length, box, gap, captionHeight);
    const strip = { width: grid.width, height: grid.height };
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
      const x = spot.x + grid.spots[i].x;
      const y = box.y + grid.spots[i].y;
      const image = figma.createImage(item.bytes);
      const rect = figma.createRectangle();
      rect.name = `${source.name} · ${item.label}`;
      rect.resize(box.width, box.height);
      rect.x = x;
      rect.y = y;
      rect.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
      const caption = figma.createText();
      caption.fontName = { family: 'Inter', style: 'Medium' };
      caption.fontSize = fontSize;
      caption.characters = item.label;
      caption.fills = [solidPaint(ink)];
      caption.name = item.label;
      caption.x = x;
      caption.y = y - captionGap - caption.height;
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
