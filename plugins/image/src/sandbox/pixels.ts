// Sandbox code shared by the tools that read a layer as pixels and put pixels back on the canvas.
import { insideInstance } from '@ofp/sandbox';
import { IDENTITY, exportScale, localTransform, translation, type Matrix } from '../lib/geometry';

/** 'fill': the bytes are the layer's own image fill. 'render': the layer had none, so it was exported as a PNG. */
export type SourceKind = 'fill' | 'render';

export interface PixelSource {
  nodeId: string;
  name: string;
  kind: SourceKind;
  /** PNG, JPEG or GIF file bytes. */
  bytes: Uint8Array;
  /** Size on the canvas in px: the layer for a fill, its rendered bounds (shadows and strokes included) for a render. */
  width: number;
  height: number;
  /** How many layers were selected. Only the first is read. */
  selected: number;
  /** True when the bytes are the untouched original of a layer the Filters tool changed earlier. */
  fromOriginal: boolean;
  /** How the fill sits in the layer: FILL, FIT, CROP or TILE. Empty for a render. */
  scaleMode: string;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Remembers, on a filtered layer, which image it had before. Lets Filters start again from the original.
const MEMO_KEY = 'pegboard-image-original';

interface Memo {
  result: string;
  original: string;
}

function readMemo(node: SceneNode): Memo | null {
  const raw = node.getPluginData(MEMO_KEY);
  if (!raw) return null;
  try {
    const memo = JSON.parse(raw) as Partial<Memo> | null;
    return memo && typeof memo.result === 'string' && typeof memo.original === 'string' ? { result: memo.result, original: memo.original } : null;
  } catch (_e) {
    return null;
  }
}

/** The hash of the image a layer had before Filters first touched it. */
export function originalHash(node: SceneNode, currentHash: string): string {
  const memo = readMemo(node);
  return memo && memo.result === currentHash ? memo.original : currentHash;
}

export function rememberOriginal(node: SceneNode, result: string, original: string): void {
  node.setPluginData(MEMO_KEY, JSON.stringify({ result, original }));
}

export function firstSelected(): SceneNode {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) throw new Error('Select an image or a layer first.');
  return selection[0];
}

export async function sceneNode(id: string): Promise<SceneNode> {
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') throw new Error('That layer is gone. Select a layer and try again.');
  return node as SceneNode;
}

export interface FoundPaint {
  paint: ImagePaint;
  index: number;
}

/** The top-most visible image fill of a layer, or null. */
export function topImagePaint(node: SceneNode): FoundPaint | null {
  if (!('fills' in node) || node.fills === figma.mixed) return null;
  const fills = node.fills as ReadonlyArray<Paint>;
  for (let i = fills.length - 1; i >= 0; i--) {
    const paint = fills[i];
    if (paint.type === 'IMAGE' && paint.visible !== false && paint.imageHash) return { paint, index: i };
  }
  return null;
}

/** A layer's fills with one image swapped for another. Everything else about the paint (crop, scale mode, opacity) stays. */
export function withImage(node: SceneNode, found: FoundPaint, hash: string): Paint[] {
  const fills = ('fills' in node && node.fills !== figma.mixed ? (node.fills as ReadonlyArray<Paint>) : []).slice();
  fills[found.index] = Object.assign({}, found.paint, { imageHash: hash });
  return fills;
}

export function sizeOf(node: SceneNode): { width: number; height: number } {
  return { width: 'width' in node ? node.width : 0, height: 'height' in node ? node.height : 0 };
}

/** Where the layer sits on the page, without rotation: its bounding box. */
export function boundingBox(node: SceneNode): Box {
  const box = 'absoluteBoundingBox' in node ? node.absoluteBoundingBox : null;
  if (box) return box;
  const size = sizeOf(node);
  return { x: 0, y: 0, width: size.width, height: size.height };
}

/** What an export of the layer covers: the bounding box grown by shadows, blurs and outside strokes. */
export function renderBox(node: SceneNode): Box {
  const box = 'absoluteRenderBounds' in node ? node.absoluteRenderBounds : null;
  return box || boundingBox(node);
}

export async function readPixels(node: SceneNode, selected: number): Promise<PixelSource> {
  const found = topImagePaint(node);
  if (found) {
    const hash = found.paint.imageHash as string;
    const size = sizeOf(node);
    const memo = readMemo(node);
    let bytes: Uint8Array | null = null;
    let fromOriginal = false;
    if (memo && memo.result === hash && memo.original !== hash) {
      const original = figma.getImageByHash(memo.original);
      if (original) {
        try {
          bytes = await original.getBytesAsync();
          fromOriginal = true;
        } catch (_e) {
          bytes = null;
        }
      }
    }
    if (!bytes) {
      const image = figma.getImageByHash(hash);
      if (!image) throw new Error('Figma could not find the image behind this fill.');
      bytes = await image.getBytesAsync();
    }
    return { nodeId: node.id, name: node.name, kind: 'fill', bytes, width: size.width, height: size.height, selected, fromOriginal, scaleMode: found.paint.scaleMode };
  }

  if (!('exportAsync' in node)) throw new Error('This kind of layer cannot be read as an image.');
  if (!node.visible) throw new Error('This layer is hidden. Show it, then select it again.');
  const box = renderBox(node);
  if (!(box.width >= 1) || !(box.height >= 1)) throw new Error('This layer is too small to read as an image.');
  const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: exportScale(box.width, box.height) } });
  return { nodeId: node.id, name: node.name, kind: 'render', bytes, width: box.width, height: box.height, selected, fromOriginal: false, scaleMode: '' };
}

/**
 * The layer a new layer should be placed after. Usually the target itself; when the target sits inside an instance,
 * a boolean group or a component set (where layers cannot be added) it is the outermost such ancestor.
 * For 'beside', auto layout parents are also climbed out of, so the new layer does not join their flow, and so are
 * frames that clip their content, where a layer next to a full-width picture would not show at all.
 */
export function anchorFor(target: SceneNode, flow: 'over' | 'beside'): SceneNode {
  let anchor = target;
  for (;;) {
    const parent = anchor.parent;
    if (!parent || parent.type === 'PAGE' || parent.type === 'DOCUMENT') return anchor;
    const p = parent as SceneNode;
    const closed = p.type === 'BOOLEAN_OPERATION' || p.type === 'INSTANCE' || p.type === 'COMPONENT_SET' || insideInstance(p);
    const flowing = flow === 'beside' && 'layoutMode' in p && p.layoutMode !== 'NONE';
    const clipped = flow === 'beside' && 'clipsContent' in p && p.clipsContent;
    if (!closed && !flowing && !clipped) return anchor;
    anchor = p;
  }
}

/** The page transform of the space a parent's children are positioned in. Groups pass their own parent's space on. */
function containerTransform(parent: BaseNode): Matrix {
  let node: BaseNode | null = parent;
  while (node && (node.type === 'GROUP' || node.type === 'BOOLEAN_OPERATION')) node = node.parent;
  if (node && 'absoluteTransform' in node) return node.absoluteTransform as Matrix;
  return IDENTITY;
}

/** Put `layer` just above `anchor` in the layer list, at the page transform `wanted`. */
export function insertAfter(layer: SceneNode & LayoutMixin, anchor: SceneNode, wanted: Matrix): void {
  const parent = anchor.parent as (BaseNode & ChildrenMixin) | null;
  if (!parent) {
    figma.currentPage.appendChild(layer);
    layer.relativeTransform = wanted;
    return;
  }
  parent.insertChild(parent.children.indexOf(anchor) + 1, layer);
  if ('layoutMode' in parent && parent.layoutMode !== 'NONE' && 'layoutPositioning' in layer) layer.layoutPositioning = 'ABSOLUTE';
  layer.relativeTransform = localTransform(containerTransform(parent), wanted);
}

/** The page transform of a layer, rotation included. */
export function pageTransform(node: SceneNode): Matrix {
  if ('absoluteTransform' in node) return node.absoluteTransform as Matrix;
  const box = boundingBox(node);
  return translation(box.x, box.y);
}

/** Give a rectangle the same corners as another layer, when that layer has corners. */
export function copyCorners(from: SceneNode, to: RectangleNode): void {
  if (!('cornerRadius' in from)) return;
  if (typeof from.cornerRadius === 'number') {
    to.cornerRadius = from.cornerRadius;
  } else if ('topLeftRadius' in from) {
    to.topLeftRadius = from.topLeftRadius;
    to.topRightRadius = from.topRightRadius;
    to.bottomLeftRadius = from.bottomLeftRadius;
    to.bottomRightRadius = from.bottomRightRadius;
  }
  if ('cornerSmoothing' in from) to.cornerSmoothing = from.cornerSmoothing;
}
