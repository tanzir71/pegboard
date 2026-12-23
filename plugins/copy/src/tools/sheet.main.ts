// Text sheet, sandbox side: read every text layer in scope, and write an edited sheet back.
// A row finds its layer by id. When the id is gone or was lost on the way, the layer's path and its old text find it.
import { emit, pageOf, pause } from '@ofp/sandbox';
import { diffSheet, type IncomingRow, type SheetRow } from '../lib/sheet';
import { fullPath, scopeParts, type Scope } from '../sandbox/scope';
import { collectText, setText, showsVariable, textNodeById, topLevelOf } from '../sandbox/text';

export interface SheetRead {
  rows: SheetRow[];
  /** Top-level layers that hold the text. */
  frames: number;
  pages: number;
  hidden: number;
  inInstances: number;
}

export interface SheetPreviewChange {
  /** Index of the row in the sheet that was sent. */
  row: number;
  id: string;
  path: string;
  before: string;
  after: string;
  /** The row had no usable id, so the layer was found by its path and old text. */
  byName: boolean;
  /** The layer was edited after the sheet was exported: it no longer reads like the sheet's current text. */
  edited: boolean;
  /** The layer shows a variable, and would stop following it. */
  bound: boolean;
}

export interface SheetPreview {
  changes: SheetPreviewChange[];
  /** How many rows will change in total. `changes` holds the first of them, and the first of those in `bound`. */
  changeCount: number;
  /** The rows whose layer shows a variable, all of them. The panel leaves them unticked. */
  bound: number[];
  unchanged: number;
  missing: number;
  /** The first rows of the sheet that have no layer, so the panel can list them. */
  missingRows: Array<{ row: number; label: string; text: string }>;
}

export interface SheetApplied {
  changed: number;
  unchanged: number;
  missing: number;
  missingFont: number;
}

const PREVIEW_ROWS = 200;
/** Works for the key of a row and of a layer. */
const nameKey = (path: string, text: string): string => `${path}\u0000${text}`;

interface Located {
  /** The layer of each row, or null. */
  nodes: Array<TextNode | null>;
  byName: boolean[];
}

/** Find the layer of every row: by id first, then by path and old text on the pages the sheet names. */
async function locate(rows: ReadonlyArray<IncomingRow>, event: string): Promise<Located> {
  const out: Located = { nodes: [], byName: [] };
  const claimed: Record<string, boolean> = {};
  const lost: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const node = rows[i].id === '' ? null : await textNodeById(rows[i].id);
    out.nodes.push(node);
    out.byName.push(false);
    if (node) claimed[node.id] = true;
    else if (rows[i].path && rows[i].was) lost.push(i);
    if (i % 200 === 199) {
      emit(event, { done: i + 1, total: rows.length });
      await pause();
    }
  }
  if (lost.length === 0) return out;

  const search = async (pages: ReadonlyArray<PageNode>): Promise<void> => {
    const index: Record<string, TextNode[]> = {};
    for (const page of pages) {
      const found = await collectText(page.children, { hidden: true, instances: true });
      for (const node of found.nodes) {
        if (claimed[node.id]) continue;
        const key = nameKey(fullPath(node), node.characters);
        (index[key] = index[key] || []).push(node);
      }
    }
    for (let at = lost.length - 1; at >= 0; at--) {
      const row = rows[lost[at]];
      const list = index[nameKey(row.path || '', row.was || '')];
      if (!list || list.length === 0) continue;
      // Twins with the same name and text are taken in layer order, which is the order of the export. The loop runs
      // backwards, so the last twin goes first.
      let pick = list.length - 1;
      for (let i = list.length - 1; i >= 0; i--) {
        const page = pageOf(list[i]);
        if (row.page && page && page.name === row.page) {
          pick = i;
          break;
        }
      }
      const node = list.splice(pick, 1)[0];
      out.nodes[lost[at]] = node;
      out.byName[lost[at]] = true;
      claimed[node.id] = true;
      lost.splice(at, 1);
    }
  };
  await search([figma.currentPage]);
  const elsewhere = lost.some((i) => rows[i].page !== undefined && rows[i].page !== figma.currentPage.name);
  if (elsewhere) {
    await figma.loadAllPagesAsync();
    await search(figma.root.children.filter((page) => page !== figma.currentPage));
  }
  return out;
}

export const sheetHandlers = {
  'sheet.read': async (p: { scope: Scope; skipHidden: boolean; includeInstances: boolean }): Promise<SheetRead> => {
    const parts = await scopeParts(p.scope);
    const out: SheetRead = { rows: [], frames: 0, pages: 0, hidden: 0, inInstances: 0 };
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const found = await collectText(part.roots, { hidden: !p.skipHidden, instances: p.includeInstances });
      out.hidden += found.hidden;
      out.inInstances += found.inInstances;
      const tops: Record<string, boolean> = {};
      for (const node of found.nodes) {
        const top = topLevelOf(node);
        out.rows.push({ id: node.id, page: part.page.name, top: top.id, frame: top === node ? '' : top.name, path: fullPath(node), text: node.characters });
        tops[top.id] = true;
      }
      out.frames += Object.keys(tops).length;
      if (found.nodes.length > 0) out.pages++;
      if (parts.length > 1) emit('sheet.progress', { done: i + 1, total: parts.length });
    }
    return out;
  },

  /** What importing these rows would do, without changing anything. */
  'sheet.preview': async (p: { rows: IncomingRow[] }): Promise<SheetPreview> => {
    const found = await locate(p.rows, 'sheet.progress');
    const out: SheetPreview = { changes: [], changeCount: 0, bound: [], unchanged: 0, missing: 0, missingRows: [] };
    for (let i = 0; i < p.rows.length; i++) {
      const row = p.rows[i];
      const node = found.nodes[i];
      if (!node) {
        out.missing++;
        if (out.missingRows.length < PREVIEW_ROWS) out.missingRows.push({ row: i, label: row.path || row.id, text: row.text });
      } else if (node.characters === row.text) {
        out.unchanged++;
      } else {
        const before = node.characters;
        const bound = showsVariable(node);
        const listed = bound ? out.bound.length : out.changeCount - out.bound.length;
        out.changeCount++;
        if (bound) out.bound.push(i);
        if (listed < PREVIEW_ROWS) out.changes.push({ row: i, id: node.id, path: fullPath(node), before, after: row.text, byName: found.byName[i], edited: row.was !== undefined && row.was !== before, bound });
      }
    }
    return out;
  },

  /** Write the rows. Those in `skip` were unticked: they still claim their layer, so that a twin does not get the wrong text. */
  'sheet.apply': async (p: { rows: IncomingRow[]; skip?: number[] }): Promise<SheetApplied> => {
    const found = await locate(p.rows, 'sheet.progress');
    const nodes: Record<string, TextNode> = {};
    const skip: Record<number, boolean> = {};
    for (const i of p.skip || []) skip[i] = true;
    // From here on every row goes by the id of the layer it was tied to.
    const rows: Array<{ id: string; text: string }> = [];
    p.rows.forEach((row, i) => {
      if (skip[i]) return;
      const node = found.nodes[i];
      if (node) nodes[node.id] = node;
      rows.push({ id: node ? node.id : '', text: row.text });
    });
    const diff = diffSheet(rows, (id) => (nodes[id] ? nodes[id].characters : null));
    const out: SheetApplied = { changed: 0, unchanged: diff.unchanged, missing: diff.missing.length, missingFont: 0 };
    for (let i = 0; i < diff.changes.length; i++) {
      const change = diff.changes[i];
      const result = await setText(nodes[change.id], change.after);
      if (result === 'changed') out.changed++;
      else if (result === 'font') out.missingFont++;
      else out.unchanged++;
      if (i % 50 === 49) {
        emit('sheet.progress', { done: i + 1, total: diff.changes.length });
        await pause();
      }
    }
    if (out.changed > 0) figma.commitUndo();
    return out;
  },
};
