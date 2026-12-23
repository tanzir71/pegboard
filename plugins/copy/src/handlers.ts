// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { focusNodes, pageOf } from '@ofp/sandbox';
import { findHandlers } from './tools/find.main';
import { populateHandlers } from './tools/populate.main';
import { proofreadHandlers } from './tools/proofread.main';
import { pseudoHandlers } from './tools/pseudo.main';
import { sheetHandlers } from './tools/sheet.main';
import { tablesHandlers } from './tools/tables.main';
import { translateHandlers } from './tools/translate.main';

const sharedHandlers = {
  /** Select layers by id and scroll to them. Returns how many were found. */
  'copy.focus': (p: { ids: string[] }): Promise<number> => focusNodes(p.ids),
  /** Scroll to layers by id and leave the selection alone, for lists that are built from the selection. Returns how many were found. */
  'copy.reveal': async (p: { ids: string[] }): Promise<number> => {
    const nodes: SceneNode[] = [];
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      if (node && !node.removed && node.type !== 'PAGE' && node.type !== 'DOCUMENT' && pageOf(node) === figma.currentPage) nodes.push(node as SceneNode);
    }
    if (nodes.length > 0) figma.viewport.scrollAndZoomIntoView(nodes);
    return nodes.length;
  },
  /** Close an undo step. Used after a run made of several calls, so one undo takes back the whole run. */
  'copy.commit': (): void => figma.commitUndo(),
};

export const handlers = {
  ...sharedHandlers,
  ...populateHandlers,
  ...sheetHandlers,
  ...findHandlers,
  ...tablesHandlers,
  ...translateHandlers,
  ...proofreadHandlers,
  ...pseudoHandlers,
};

export type Api = typeof handlers;
