// Inspect, sandbox side: reads up to two selected layers. The UI turns them into rows, distances and CSS.
import type { SnapNode } from '../lib/snapshot';
import { snapshotNode, snapshotParent } from './snapshot.main';

export interface InspectLayer {
  /** The layer with its direct children, which is enough to write its own CSS. */
  node: SnapNode;
  /** Its parent without children, or null at the top of the page. Tells the CSS how the layer is placed. */
  parent: SnapNode | null;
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
      layers.push({ node: snapshot.root, parent: await snapshotParent(node) });
    }
    return { layers, selected: selection.length };
  },
};
