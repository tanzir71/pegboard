// Rename, sandbox side: reports the selected layers and applies the names the panel worked out.
import { emit, insideInstance, pause } from '@ofp/sandbox';
import { comparePanelPaths } from '../lib/order';
import type { RenameLayer } from '../lib/rename';
import { absBox } from '../sandbox';

export interface RenameRead {
  layers: RenameLayer[];
  /** Selected layers that sit inside an instance. They are left out. */
  insideInstance: number;
}

export interface RenameDone {
  renamed: number;
  /** Layers that were deleted between the preview and the click. */
  gone: number;
  /** Layers that ended up inside an instance, or that Figma refused to rename. */
  skipped: number;
}

/** Child indexes from the page down to the node. Sibling lookups are cached per parent. */
function panelPath(node: SceneNode, cache: Map<string, Map<string, number>>): number[] {
  const path: number[] = [];
  let n: BaseNode = node;
  while (n.parent && n.type !== 'PAGE') {
    const parent: BaseNode & ChildrenMixin = n.parent;
    let index = cache.get(parent.id);
    if (!index) {
      index = new Map<string, number>();
      const kids = parent.children;
      for (let i = 0; i < kids.length; i++) index.set(kids[i].id, i);
      cache.set(parent.id, index);
    }
    path.unshift(index.get(n.id) || 0);
    n = parent;
  }
  return path;
}

export const renameHandlers = {
  /** The selection, minus layers inside instances, with what the name tokens need. */
  'rename.read': async (): Promise<RenameRead> => {
    const selection = figma.currentPage.selection;
    const cache = new Map<string, Map<string, number>>();
    const found: Array<{ layer: RenameLayer; path: number[] }> = [];
    let inside = 0;
    for (let i = 0; i < selection.length; i++) {
      const node = selection[i];
      if (insideInstance(node)) {
        inside++;
        continue;
      }
      const box = absBox(node);
      found.push({
        layer: {
          id: node.id,
          name: node.name,
          type: node.type,
          w: node.width,
          h: node.height,
          parent: node.parent ? node.parent.name : '',
          x: box.x,
          y: box.y,
          z: 0,
        },
        path: panelPath(node, cache),
      });
      if (i % 500 === 499) await pause();
    }
    found.sort((a, b) => comparePanelPaths(a.path, b.path));
    found.forEach((entry, rank) => {
      entry.layer.z = rank;
    });
    return { layers: found.map((entry) => entry.layer), insideInstance: inside };
  },

  /** Set the names from the preview. Only layers whose name differs are touched. */
  'rename.apply': async (p: { items: Array<{ id: string; name: string }> }): Promise<RenameDone> => {
    const done: RenameDone = { renamed: 0, gone: 0, skipped: 0 };
    const total = p.items.length;
    for (let i = 0; i < total; i++) {
      const item = p.items[i];
      const node = await figma.getNodeByIdAsync(item.id);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') {
        done.gone++;
      } else if (item.name === '' || insideInstance(node as SceneNode)) {
        done.skipped++;
      } else if (node.name !== item.name) {
        try {
          node.name = item.name;
          done.renamed++;
        } catch (_err) {
          done.skipped++;
        }
      }
      if (i % 200 === 199) {
        emit('rename.progress', { done: i + 1, total });
        await pause();
      }
    }
    if (done.renamed > 0) figma.commitUndo();
    return done;
  },
};
