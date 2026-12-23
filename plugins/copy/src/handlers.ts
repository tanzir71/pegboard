// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { focusNodes, pageOf } from '@ofp/sandbox';
import type { SavedSource } from './lib/sources';
import { findHandlers } from './tools/find.main';
import { mirrorHandlers } from './tools/mirror.main';
import { populateHandlers } from './tools/populate.main';
import { proofreadHandlers } from './tools/proofread.main';
import { pseudoHandlers } from './tools/pseudo.main';
import { rewriteHandlers } from './tools/rewrite.main';
import { sheetHandlers } from './tools/sheet.main';
import { tablesHandlers } from './tools/tables.main';
import { translateHandlers } from './tools/translate.main';

/** Plugin data on the document: which spreadsheet or table each tool used last. Never a key. */
const LAST_SOURCE = 'copy.source';
type SourceTool = 'populate' | 'tables';

const sharedHandlers = {
  /** The data source a tool used last in this file, or null. */
  'source.recall': (p: { tool: SourceTool }): SavedSource | null => {
    try {
      const saved = JSON.parse(figma.root.getPluginData(`${LAST_SOURCE}.${p.tool}`)) as SavedSource;
      return saved && saved.ref ? saved : null;
    } catch (_err) {
      return null;
    }
  },
  /** Remember it with the file, so the same rows can be read again later. */
  'source.remember': (p: { tool: SourceTool; saved: SavedSource }): void => figma.root.setPluginData(`${LAST_SOURCE}.${p.tool}`, JSON.stringify(p.saved)),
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
  ...mirrorHandlers,
  ...rewriteHandlers,
};

export type Api = typeof handlers;
