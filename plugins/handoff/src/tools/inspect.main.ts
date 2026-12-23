// Inspect, sandbox side: reads up to two selected layers and what stands around them. The UI turns them into rows,
// distances and code.
import type { Neighbour } from '../components/measure';
import type { SnapNode } from '../lib/snapshot';
import { snapshotNode, snapshotParent } from './snapshot.main';

export interface InspectLayer {
  /** The layer with its direct children, which is enough to write its own CSS. */
  node: SnapNode;
  /** Its parent without children, or null at the top of the page. Tells the CSS how the layer is placed. */
  parent: SnapNode | null;
  /** The other visible layers in the same parent, for the distances to them. */
  siblings?: Neighbour[];
}

/** Siblings read. In a longer list the ones further away cannot be the nearest in any direction that matters. */
const MAX_SIBLINGS = 400;

function siblingsOf(node: SceneNode): Neighbour[] {
  const parent = node.parent;
  if (!parent || parent.type === 'PAGE' || parent.type === 'SECTION' || !('children' in parent)) return [];
  const all = parent.children as ReadonlyArray<SceneNode>;
  const from = Math.max(0, all.indexOf(node) - MAX_SIBLINGS / 2);
  const out: Neighbour[] = [];
  for (const other of all.slice(from, from + MAX_SIBLINGS)) {
    if (other === node || !other.visible) continue;
    const box = other.absoluteBoundingBox;
    if (box) out.push({ id: other.id, name: other.name, x: box.x, y: box.y, width: box.width, height: box.height });
  }
  return out;
}

export interface InspectResult {
  /** The first two selected layers, in selection order. */
  layers: InspectLayer[];
  /** How many layers are selected in all. */
  selected: number;
}

export const inspectHandlers = {
  'inspect.read': async (): Promise<InspectResult> => {
    const selection = figma.currentPage.selection;
    const layers: InspectLayer[] = [];
    for (const node of selection.slice(0, 2)) {
      const snapshot = await snapshotNode(node, { maxDepth: 1, maxLayers: 400 });
      layers.push({ node: snapshot.root, parent: await snapshotParent(node), siblings: selection.length === 1 ? siblingsOf(node) : [] });
    }
    return { layers, selected: selection.length };
  },
};
