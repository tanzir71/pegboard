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
  /** The effects this layer was given, as they were stored with it. Null when it has none, or none were kept. */
  recipe?: unknown;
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
  /** The effects that turned one into the other, so they can be edited again later. */
  recipe?: unknown;
  /** The paint style the layer was linked to. Figma drops the link as soon as a fill changes. */
  style?: string;
}

/** Figma takes up to 100 kB per entry. Effects are far smaller; anything near that is not worth keeping. */
const MAX_MEMO = 90000;

function readMemo(node: SceneNode): Memo | null {
  const raw = node.getPluginData(MEMO_KEY);
  if (!raw) return null;
  try {
    const memo = JSON.parse(raw) as Partial<Memo> | null;
    return memo && typeof memo.result === 'string' && typeof memo.original === 'string' ? { result: memo.result, original: memo.original, recipe: memo.recipe, style: typeof memo.style === 'string' ? memo.style : undefined } : null;
  } catch (_e) {
    return null;
  }
}

/** The hash of the image a layer had before Filters first touched it. */
export function originalHash(node: SceneNode, currentHash: string): string {
  const memo = readMemo(node);
  return memo && memo.result === currentHash ? memo.original : currentHash;
}

export function rememberOriginal(node: SceneNode, result: string, original: string, recipe?: unknown, style?: string): void {
  const full = JSON.stringify({ result, original, recipe, style: style || undefined });
  node.setPluginData(MEMO_KEY, full.length <= MAX_MEMO ? full : JSON.stringify({ result, original, style: style || undefined }));
}

/** The paint style behind a layer's fills: the one it has now, or the one it had before Filters first touched it. */
export function paintStyle(node: SceneNode): string {
  const memo = isFiltered(node) ? readMemo(node) : null;
  if (memo) return memo.style || '';
  return 'fillStyleId' in node && typeof node.fillStyleId === 'string' ? node.fillStyleId : '';
}

/** Whether a layer already shows this image, made with these effects. */
export function showsResult(node: SceneNode, result: string, recipe?: unknown): boolean {
  const memo = readMemo(node);
  const found = topImagePaint(node);
  return memo !== null && found !== null && found.paint.imageHash === result && memo.result === result && JSON.stringify(memo.recipe) === JSON.stringify(recipe);
}

/** Whether a layer shows an image the Filters tool made. */
export function isFiltered(node: SceneNode): boolean {
  const memo = readMemo(node);
  const found = topImagePaint(node);
  return memo !== null && found !== null && found.paint.imageHash === memo.result && memo.original !== memo.result;
}

export function firstSelected(): SceneNode {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) throw new Error('Select an image or a layer first.');
  return selection[0];
}

export async function sceneNodeOrNull(id: string): Promise<SceneNode | null> {
  const node = await figma.getNodeByIdAsync(id);
  return node && !node.removed && node.type !== 'PAGE' && node.type !== 'DOCUMENT' ? (node as SceneNode) : null;
}

export async function sceneNode(id: string): Promise<SceneNode> {
  const node = await sceneNodeOrNull(id);
  if (!node) throw new Error('That layer is gone. Select a layer and try again.');
  return node;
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

const isKept = (paint: Paint, original: string) => paint.type === 'IMAGE' && paint.visible === false && paint.imageHash === original;

/**
 * Like withImage, but the untouched original stays in the layer as a hidden fill right below. Figma drops images that no
 * layer uses any more from the file, and a hidden fill counts as use, so the original is still there next month.
 */
export function withKeptOriginal(node: SceneNode, found: FoundPaint, hash: string, original: string): Paint[] {
  const fills = withImage(node, found, hash);
  if (original !== hash && !fills.some((paint) => isKept(paint, original))) fills.splice(found.index, 0, Object.assign({}, found.paint, { imageHash: original, visible: false }));
  return fills;
}

/** Puts the original image of a filtered layer back and removes what was kept for it. False when there is nothing to put back. */
export async function restoreOriginal(node: SceneNode): Promise<boolean> {
  const memo = readMemo(node);
  const found = topImagePaint(node);
  if (!memo || !found || !('fills' in node) || found.paint.imageHash !== memo.result || memo.original === memo.result) return false;
  const fills = withImage(node, found, memo.original);
  let kept = -1;
  fills.forEach((paint, i) => {
    if (isKept(paint, memo.original)) kept = i;
  });
  if (kept !== -1) fills.splice(kept, 1);
  else if (!figma.getImageByHash(memo.original)) return false;
  node.fills = fills;
  node.setPluginData(MEMO_KEY, '');
  if (memo.style && 'setFillStyleIdAsync' in node) {
    try {
      const style = await figma.getStyleByIdAsync(memo.style);
      // Linked again only when that changes nothing: a fill added since then would be lost.
      if (style && style.type === 'PAINT' && JSON.stringify(style.paints) === JSON.stringify(node.fills)) await node.setFillStyleIdAsync(memo.style);
    } catch (_e) {
      // The image is back, just not linked to the style.
    }
  }
  return true;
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

/** Reads a layer as pixels. A filtered layer gives its original, or with `shown` the image it shows now. */
export async function readPixels(node: SceneNode, selected: number, shown = false): Promise<PixelSource> {
  const found = topImagePaint(node);
  if (found) {
    const hash = found.paint.imageHash as string;
    const size = sizeOf(node);
    const memo = readMemo(node);
    let bytes: Uint8Array | null = null;
    let fromOriginal = false;
    let recipe: unknown = null;
    if (!shown && memo && memo.result === hash && memo.original !== hash) {
      const original = figma.getImageByHash(memo.original);
      if (original) {
        try {
          bytes = await original.getBytesAsync();
          fromOriginal = true;
          recipe = memo.recipe || null;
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
    return { nodeId: node.id, name: node.name, kind: 'fill', bytes, width: size.width, height: size.height, selected, fromOriginal, scaleMode: found.paint.scaleMode, recipe };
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

/**
 * The layer lists one action works in. Figma takes long to hand over a list of thousands, so each is read once and then
 * kept in step with what the action adds and removes.
 */
export function layerLists() {
  const known = new Map<string, SceneNode[]>();
  return {
    of(parent: BaseNode & ChildrenMixin): SceneNode[] {
      let list = known.get(parent.id);
      if (!list) {
        list = (parent.children as ReadonlyArray<SceneNode>).slice();
        // What an instance holds changes along with its main component.
        if (parent.type !== 'INSTANCE' && parent.id.charAt(0) !== 'I') known.set(parent.id, list);
      }
      return list;
    },
    /** Note a layer that was put in at the start or the end. */
    added(parent: BaseNode, layer: SceneNode, first: boolean): void {
      const list = known.get(parent.id);
      if (list) list.splice(first ? 0 : list.length, 0, layer);
    },
    remove(layer: SceneNode): void {
      const list = layer.parent && known.get(layer.parent.id);
      if (list && list.indexOf(layer) !== -1) list.splice(list.indexOf(layer), 1);
      layer.remove();
    },
  };
}

export type LayerLists = ReturnType<typeof layerLists>;

/** Auto layout can stack its layers the other way round, the first on top. */
export const firstOnTop = (parent: BaseNode): boolean => 'itemReverseZIndex' in parent && (parent.layoutMode === 'HORIZONTAL' || parent.layoutMode === 'VERTICAL') && parent.itemReverseZIndex;

/** Put `layer` just above `anchor`, or just under it, at the page transform `wanted`. */
export function insertAfter(layer: SceneNode & LayoutMixin, anchor: SceneNode, wanted: Matrix, under = false, lists = layerLists()): void {
  const parent = anchor.parent as (BaseNode & ChildrenMixin) | null;
  if (!parent) {
    figma.currentPage.appendChild(layer);
    layer.relativeTransform = wanted;
    return;
  }
  const siblings = lists.of(parent);
  const index = siblings.indexOf(anchor) + (under === firstOnTop(parent) ? 1 : 0);
  parent.insertChild(index, layer);
  siblings.splice(index, 0, layer);
  if ('layoutMode' in parent && parent.layoutMode !== 'NONE' && 'layoutPositioning' in layer) layer.layoutPositioning = 'ABSOLUTE';
  layer.relativeTransform = localTransform(containerTransform(parent), wanted);
}

/** Lay a rectangle over the whole of a frame, among its own contents: at the very top, or right on its fill. It grows with the frame. */
export function coverFrame(frame: FrameNode | ComponentNode, rect: RectangleNode, place: 'top' | 'bottom', lists = layerLists()): void {
  const first = (place === 'top') === firstOnTop(frame);
  if (first) frame.insertChild(0, rect);
  else frame.appendChild(rect);
  lists.added(frame, rect, first);
  if (frame.layoutMode !== 'NONE') rect.layoutPositioning = 'ABSOLUTE';
  rect.x = 0;
  rect.y = 0;
  rect.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' };
  // A frame that clips its content rounds the rectangle for us; one that does not needs matching corners.
  if (!frame.clipsContent) copyCorners(frame, rect);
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
