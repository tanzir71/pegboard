// Text sheet: every text layer as a CSV row that can be edited elsewhere and brought back by id.
import { parseCsv, toCsv } from '@ofp/shared';
import { normalizeNewlines } from './edits';

export interface SheetRow {
  id: string;
  page: string;
  path: string;
  text: string;
}

export const SHEET_HEADER = ['id', 'page', 'path', 'text'] as const;

/** The CSV file: a header row, then one row per text layer. */
export function buildSheetCsv(rows: ReadonlyArray<SheetRow>): string {
  const table: string[][] = [SHEET_HEADER.slice()];
  for (const r of rows) table.push([r.id, r.page, r.path, r.text]);
  return toCsv(table);
}

const isCjk = (code: number) => (code >= 0x3040 && code <= 0x30ff) || (code >= 0x3400 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af);

/** Words as a person would count them. Chinese, Japanese and Korean characters count one each. */
export function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (token === '') continue;
    let cjk = 0;
    let other = false;
    for (let i = 0; i < token.length; i++) {
      const ch = token[i];
      if (isCjk(token.charCodeAt(i))) cjk++;
      else if ((ch >= '0' && ch <= '9') || ch.toLowerCase() !== ch.toUpperCase()) other = true;
    }
    count += cjk + (other ? 1 : 0);
  }
  return count;
}

export interface SheetStats {
  layers: number;
  words: number;
  characters: number;
}

export function sheetStats(rows: ReadonlyArray<{ text: string }>): SheetStats {
  let words = 0;
  let characters = 0;
  for (const r of rows) {
    words += countWords(r.text);
    characters += r.text.length;
  }
  return { layers: rows.length, words, characters };
}

export interface IncomingRow {
  id: string;
  text: string;
}

export interface ParsedSheet {
  rows: IncomingRow[];
  /** Rows that repeated an id already seen. The last one wins. */
  duplicates: number;
  /** Rows with an empty id, which cannot be matched to a layer. */
  blank: number;
}

/** Read an edited sheet. Only the id and text columns matter; they can be in any position. */
export function parseSheet(csv: string): ParsedSheet {
  const table = parseCsv(csv);
  if (table.length === 0) throw new Error('That file is empty.');
  const header = table[0].map((h) => h.trim().toLowerCase());
  const idCol = header.indexOf('id');
  const textCol = header.indexOf('text');
  if (idCol === -1 || textCol === -1) {
    throw new Error('This file needs an "id" column and a "text" column. Export a sheet first and edit the text column.');
  }
  const order: string[] = [];
  const byId: Record<string, string> = {};
  let duplicates = 0;
  let blank = 0;
  for (let r = 1; r < table.length; r++) {
    const id = (table[r][idCol] || '').trim();
    if (id === '') {
      blank++;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(byId, id)) duplicates++;
    else order.push(id);
    byId[id] = normalizeNewlines(table[r][textCol] === undefined ? '' : table[r][textCol]);
  }
  return { rows: order.map((id) => ({ id, text: byId[id] })), duplicates, blank };
}

export interface SheetChange {
  id: string;
  before: string;
  after: string;
}

export interface SheetDiff {
  changes: SheetChange[];
  unchanged: number;
  /** Ids in the sheet that no longer point at a text layer. */
  missing: string[];
}

/** Compare an edited sheet with the file. `current(id)` returns the layer's text now, or null when it is gone. */
export function diffSheet(incoming: ReadonlyArray<IncomingRow>, current: (id: string) => string | null | undefined): SheetDiff {
  const diff: SheetDiff = { changes: [], unchanged: 0, missing: [] };
  for (const row of incoming) {
    const before = current(row.id);
    if (before === null || before === undefined) diff.missing.push(row.id);
    else if (before === row.text) diff.unchanged++;
    else diff.changes.push({ id: row.id, before, after: row.text });
  }
  return diff;
}
