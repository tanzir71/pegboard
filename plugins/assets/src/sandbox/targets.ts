// The selected layers that can take an image or colour fill, in reading order. Sandbox only.
import { readingOrder } from '../lib/layout';

export interface Target {
  id: string;
  name: string;
  width: number;
  height: number;
}

export interface Targets {
  layers: Target[];
  /** Selected layers that cannot take a fill: text, groups, lines, sections and the like. */
  skipped: number;
}

export type FillNode = RectangleNode | EllipseNode | PolygonNode | StarNode | VectorNode | BooleanOperationNode | FrameNode | ComponentNode | InstanceNode;

const FILLABLE = ['RECTANGLE', 'ELLIPSE', 'POLYGON', 'STAR', 'VECTOR', 'BOOLEAN_OPERATION', 'FRAME', 'COMPONENT', 'INSTANCE'];

export function isFillNode(node: BaseNode | null): node is FillNode {
  return !!node && FILLABLE.indexOf(node.type) !== -1;
}

function pagePosition(node: SceneNode): { x: number; y: number } {
  const box = node.absoluteBoundingBox;
  if (box) return { x: box.x, y: box.y };
  const t = node.absoluteTransform;
  return { x: t[0][2], y: t[1][2] };
}

/** Fillable layers of the selection, sorted top to bottom and left to right by where they sit on the page. */
export function fillNodes(): { nodes: FillNode[]; skipped: number } {
  const boxes: Array<{ node: FillNode; x: number; y: number; width: number; height: number }> = [];
  let skipped = 0;
  for (const node of figma.currentPage.selection) {
    if (!isFillNode(node)) {
      skipped++;
      continue;
    }
    const at = pagePosition(node);
    boxes.push({ node, x: at.x, y: at.y, width: node.width, height: node.height });
  }
  return { nodes: readingOrder(boxes).map((b) => b.node), skipped };
}

export function fillTargets(): Targets {
  const found = fillNodes();
  return {
    layers: found.nodes.map((n) => ({ id: n.id, name: n.name, width: Math.round(n.width * 100) / 100, height: Math.round(n.height * 100) / 100 })),
    skipped: found.skipped,
  };
}

/** Replaces a layer's fills with one image. Returns a plain reason when the layer cannot take it. */
export async function fillWithImage(id: string, bytes: Uint8Array): Promise<{ ok: boolean; reason: string; node: FillNode | null }> {
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.removed) return { ok: false, reason: 'The layer is no longer in the file.', node: null };
  if (!isFillNode(node)) return { ok: false, reason: 'The layer cannot take an image fill.', node: null };
  let image: Image;
  try {
    image = figma.createImage(bytes);
  } catch (_err) {
    return { ok: false, reason: 'Figma could not read the image.', node };
  }
  try {
    node.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
  } catch (_err) {
    return { ok: false, reason: 'The layer does not allow its fill to be changed.', node };
  }
  return { ok: true, reason: '', node };
}
