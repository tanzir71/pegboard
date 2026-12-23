// Text sheet, sandbox side: read every text layer in scope, and write an edited sheet back by layer id.
import { emit, pause } from '@ofp/sandbox';
import { diffSheet, type IncomingRow, type SheetRow } from '../lib/sheet';
import { fullPath, scopeParts, type Scope } from '../sandbox/scope';
import { collectText, setText, textNodeById, topLevelOf } from '../sandbox/text';

export interface SheetRead {
  rows: SheetRow[];
  /** Top-level layers that hold the text. */
  frames: number;
  pages: number;
  hidden: number;
  inInstances: number;
}

export interface SheetPreview {
  changes: Array<{ id: string; path: string; before: string; after: string }>;
  /** How many rows will change in total. `changes` holds the first of them. */
  changeCount: number;
  unchanged: number;
  missing: number;
  /** The first ids in the sheet that no longer point at a text layer, so the panel can list those rows. */
  missingIds: string[];
}

export interface SheetApplied {
  changed: number;
  unchanged: number;
  missing: number;
  missingFont: number;
}

const PREVIEW_ROWS = 200;

/** The text now in each layer named by the sheet, or null when the layer is gone. */
async function currentText(rows: ReadonlyArray<IncomingRow>, event: string): Promise<{ text: Record<string, string | null>; nodes: Record<string, TextNode> }> {
  const text: Record<string, string | null> = {};
  const nodes: Record<string, TextNode> = {};
  for (let i = 0; i < rows.length; i++) {
    const node = await textNodeById(rows[i].id);
    text[rows[i].id] = node ? node.characters : null;
    if (node) nodes[rows[i].id] = node;
    if (i % 200 === 199) {
      emit(event, { done: i + 1, total: rows.length });
      await pause();
    }
  }
  return { text, nodes };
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
        out.rows.push({ id: node.id, page: part.page.name, path: fullPath(node), text: node.characters });
        tops[topLevelOf(node).id] = true;
      }
      out.frames += Object.keys(tops).length;
      if (found.nodes.length > 0) out.pages++;
      if (parts.length > 1) emit('sheet.progress', { done: i + 1, total: parts.length });
    }
    return out;
  },

  /** What importing these rows would do, without changing anything. */
  'sheet.preview': async (p: { rows: IncomingRow[] }): Promise<SheetPreview> => {
    const current = await currentText(p.rows, 'sheet.progress');
    const diff = diffSheet(p.rows, (id) => current.text[id]);
    return {
      changes: diff.changes.slice(0, PREVIEW_ROWS).map((c) => ({ id: c.id, path: fullPath(current.nodes[c.id]), before: c.before, after: c.after })),
      changeCount: diff.changes.length,
      unchanged: diff.unchanged,
      missing: diff.missing.length,
      missingIds: diff.missing.slice(0, PREVIEW_ROWS),
    };
  },

  'sheet.apply': async (p: { rows: IncomingRow[] }): Promise<SheetApplied> => {
    const current = await currentText(p.rows, 'sheet.progress');
    const diff = diffSheet(p.rows, (id) => current.text[id]);
    const out: SheetApplied = { changed: 0, unchanged: diff.unchanged, missing: diff.missing.length, missingFont: 0 };
    for (let i = 0; i < diff.changes.length; i++) {
      const change = diff.changes[i];
      const result = await setText(current.nodes[change.id], change.after);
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
