// Text sheet: every text layer as a row that can be edited elsewhere and brought back.
// Rows find their layer by id first, then by the layer's path and its old text.
import { jsonToRows, parseCsv, toCsv, type SheetToWrite } from '@ofp/shared';
import { normalizeNewlines } from './edits';

export interface SheetRow {
  id: string;
  page: string;
  /** Id of the top-level layer that holds the text. Two frames can share a name. */
  top: string;
  /** Name of that top-level layer. Empty when the text layer itself sits on the page. */
  frame: string;
  /** Layer names from the top-level layer down, joined with " / ". */
  path: string;
  text: string;
}

/** What a writer needs comes first; the id is last and only there to find the layer again. */
export const SHEET_HEADER = ['Page', 'Frame', 'Layer', 'Characters', 'Current text', 'New text', 'Notes', 'ID'] as const;
const WIDTHS = [16, 20, 30, 11, 52, 52, 28, 14];

/** The path below the frame, so the frame name is not repeated in every row. */
export function layerOf(row: SheetRow): string {
  const lead = `${row.frame} / `;
  return row.frame !== '' && row.path.indexOf(lead) === 0 ? row.path.slice(lead.length) : row.path;
}

export function sheetTable(rows: ReadonlyArray<SheetRow>): Array<Array<string | number>> {
  const table: Array<Array<string | number>> = [SHEET_HEADER.slice()];
  for (const r of rows) table.push([r.page, r.frame, layerOf(r), r.text.length, r.text, '', '', r.id]);
  return table;
}

/** The CSV file: a header row, then one row per text layer. Tabs instead of commas paste straight into a spreadsheet. */
export function buildSheetCsv(rows: ReadonlyArray<SheetRow>, delimiter = ','): string {
  return toCsv(sheetTable(rows), delimiter);
}

export type SheetSplit = 'one' | 'page' | 'frame';

/** The workbook: everything on one sheet, or one sheet per page or per top-level frame. */
export function buildSheets(rows: ReadonlyArray<SheetRow>, split: SheetSplit): SheetToWrite[] {
  if (split === 'one') return [{ name: 'Text', rows: sheetTable(rows), widths: WIDTHS }];
  const groups = new Map<string, { name: string; rows: SheetRow[] }>();
  // Text that sits straight on the page has no frame, so it shares one sheet instead of getting one each.
  for (const row of rows) {
    const key = split === 'page' ? row.page : row.frame === '' ? `loose ${row.page}` : row.top;
    let group = groups.get(key);
    if (!group) {
      group = { name: split === 'page' ? row.page : row.frame || row.page, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return Array.from(groups.values()).map((g) => ({ name: g.name, rows: sheetTable(g.rows), widths: WIDTHS }));
}

// ---- JSON: key to text ----

export type JsonKeys = 'names' | 'ids';

const keyPart = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\uffff]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'layer';

/** "cart.summary.button.label" for every row. A name that comes up again gets "-2", "-3" and so on. */
export function nameKeys(rows: ReadonlyArray<SheetRow>, withPage: boolean): string[] {
  const seen: Record<string, number> = {};
  return rows.map((row) => {
    const parts = row.path.split(' / ').filter((p) => p !== '…');
    const key = (withPage ? [row.page] : []).concat(parts).map(keyPart).join('.');
    const count = Object.prototype.hasOwnProperty.call(seen, key) ? seen[key] + 1 : 1;
    seen[key] = count;
    return count === 1 ? key : `${key}-${count}`;
  });
}

const severalPages = (rows: ReadonlyArray<SheetRow>): boolean => rows.some((r) => r.page !== rows[0].page);

export function buildSheetJson(rows: ReadonlyArray<SheetRow>, keys: JsonKeys): string {
  const names = keys === 'names' ? nameKeys(rows, rows.length > 0 && severalPages(rows)) : rows.map((r) => r.id);
  // Written by hand rather than from an object, which would put number-like keys first.
  return `{\n${rows.map((r, i) => `  ${JSON.stringify(names[i])}: ${JSON.stringify(r.text)}`).join(',\n')}\n}\n`;
}

// ---- Counting ----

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

// ---- Reading an edited sheet ----

export interface IncomingRow {
  /** Empty when the sheet has lost its id column. The path and the old text then find the layer. */
  id: string;
  text: string;
  page?: string;
  path?: string;
  /** The text the layer had when the sheet was exported. */
  was?: string;
}

export interface ParsedSheet {
  rows: IncomingRow[];
  /** Rows that repeated an id already seen. The last one wins. */
  duplicates: number;
  /** Rows with neither an id nor a layer name and its old text, so they cannot be matched to a layer. */
  blank: number;
  /** Rows whose new text was left empty. They change nothing. */
  untouched: number;
}

type Field = 'id' | 'page' | 'frame' | 'layer' | 'path' | 'text' | 'current' | 'next';

/** Headings people use for each column, in the order they are tried. */
const HEADINGS: Record<Field, string[]> = {
  id: ['id', 'layer id', 'node id', 'figma id'],
  page: ['page', 'page name'],
  frame: ['frame', 'frame name', 'screen', 'artboard'],
  layer: ['layer', 'layer name', 'element'],
  path: ['path', 'layer path'],
  next: ['new text', 'new copy', 'new', 'revised text', 'revised copy', 'revised', 'updated text', 'updated copy', 'updated', 'final text', 'final copy', 'final', 'replacement', 'after', 'translation'],
  current: ['current text', 'current copy', 'current', 'original text', 'original copy', 'original', 'old text', 'old copy', 'old', 'source text', 'source', 'before'],
  text: ['text', 'copy', 'content', 'string', 'characters text'],
};
/** For a heading somebody reworded: "Marketing's new wording". */
const HINTS: Array<[Field, RegExp]> = [
  ['next', /\b(new|revised|revision|updated|final|edited|proposed|rewrite|rewritten|translated)\b/],
  ['current', /\b(current|original|old|existing|source|before)\b/],
];
const ID = /^I?\d+:\d+(;\d+:\d+)*$/;

const heading = (cell: string): string =>
  cell
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\uffff]+/g, ' ')
    .trim();

export interface SheetColumns {
  /** The row that holds the headings. Titles and empty rows above it are skipped. */
  headerRow: number;
  headers: string[];
  /** Column index of each part, or -1. */
  at: Record<Field, number>;
}

/** Work out which column is which from the headings, wherever they were moved. An id column is also known by its content. */
export function findColumns(table: ReadonlyArray<ReadonlyArray<string>>): SheetColumns | null {
  let best: SheetColumns | null = null;
  let most = 0;
  for (let r = 0; r < Math.min(10, table.length); r++) {
    const names = table[r].map(heading);
    const at: Record<Field, number> = { id: -1, page: -1, frame: -1, layer: -1, path: -1, text: -1, current: -1, next: -1 };
    const taken: Record<number, boolean> = {};
    const claim = (field: Field, index: number) => {
      if (index === -1 || taken[index] || at[field] !== -1) return;
      at[field] = index;
      taken[index] = true;
    };
    for (const field of Object.keys(HEADINGS) as Field[]) for (const name of HEADINGS[field]) claim(field, names.indexOf(name));
    for (const [field, pattern] of HINTS) names.forEach((name, i) => pattern.test(name) && claim(field, i));
    let score = 0;
    for (const field of Object.keys(at) as Field[]) if (at[field] !== -1) score++;
    if (at.id === -1) {
      const body = table.slice(r + 1, r + 21);
      const width = body.reduce((max, row) => Math.max(max, row.length), 0);
      for (let c = 0; c < width; c++) {
        const cells = body.map((row) => (row[c] || '').trim()).filter((v) => v !== '');
        if (cells.length > 0 && cells.every((v) => ID.test(v))) claim('id', c);
      }
    }
    if (score > most) {
      most = score;
      best = { headerRow: r, headers: table[r].map((h, i) => h.trim() || `Column ${i + 1}`), at };
    }
  }
  return best;
}

/**
 * Read an edited sheet. `textColumn` overrides which column holds the text to import;
 * without it that is the new text, or the only text column of a sheet that has one.
 */
export function readSheet(table: ReadonlyArray<ReadonlyArray<string>>, textColumn = -1): ParsedSheet {
  if (table.length === 0) throw new Error('That file is empty.');
  const columns = findColumns(table);
  const at = columns ? columns.at : null;
  const source = textColumn !== -1 ? textColumn : at ? (at.next !== -1 ? at.next : at.text !== -1 ? at.text : at.current) : -1;
  if (!columns || !at || source === -1) throw new Error('No column of this file looks like text to import. Name one "New text", and keep "ID" or "Layer" and "Current text" beside it.');
  if (at.id === -1 && (at.current === -1 || (at.layer === -1 && at.path === -1))) {
    throw new Error('This file needs an "ID" column, or the "Layer" and "Current text" columns, to find the layers again.');
  }
  // Only a column kept beside the current text can say "leave this one": an empty cell in a single text column empties the layer.
  const blankMeansLeave = at.current !== -1 && source !== at.current;
  const cell = (row: ReadonlyArray<string>, index: number): string => (index === -1 || row[index] === undefined ? '' : row[index]);
  const out: ParsedSheet = { rows: [], duplicates: 0, blank: 0, untouched: 0 };
  const known: Record<string, number> = {};
  for (let r = columns.headerRow + 1; r < table.length; r++) {
    const row = table[r];
    if (row.every((c) => c.trim() === '')) continue;
    const text = normalizeNewlines(cell(row, source));
    if (blankMeansLeave && text.trim() === '') {
      out.untouched++;
      continue;
    }
    const id = cell(row, at.id).trim();
    const was = source === at.current ? '' : normalizeNewlines(cell(row, at.current));
    const layer = cell(row, at.path).trim() || [cell(row, at.frame).trim(), cell(row, at.layer).trim()].filter((p) => p !== '').join(' / ');
    if (id === '' && (layer === '' || was === '')) {
      out.blank++;
      continue;
    }
    const next: IncomingRow = { id, text };
    if (layer !== '') next.path = layer;
    if (was !== '') next.was = was;
    if (at.page !== -1 && cell(row, at.page).trim() !== '') next.page = cell(row, at.page).trim();
    if (id !== '' && Object.prototype.hasOwnProperty.call(known, id)) {
      out.duplicates++;
      out.rows[known[id]] = next;
      continue;
    }
    if (id !== '') known[id] = out.rows.length;
    out.rows.push(next);
  }
  return out;
}

/** Read an edited CSV. */
export function parseSheet(csv: string): ParsedSheet {
  return readSheet(parseCsv(csv));
}

/** The strings of a JSON file of keys and texts, nested or flat, as "a.b" to text. Null when the file is something else, such as a list of records. */
export function jsonStrings(source: string): Array<[string, string]> | null {
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\ufeff/, ''));
  } catch (_err) {
    throw new Error('This JSON is not complete, or has a typing mistake in it.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const out: Array<[string, string]> = [];
  let other = false;
  const visit = (node: object, prefix: string) => {
    for (const [key, inner] of Object.entries(node)) {
      if (typeof inner === 'string') out.push([prefix + key, inner]);
      else if (typeof inner === 'object' && inner !== null && !Array.isArray(inner)) visit(inner as object, `${prefix}${key}.`);
      else if (Array.isArray(inner)) other = true;
    }
  };
  visit(value, '');
  return other && out.length === 0 ? null : out;
}

/**
 * Tie the keys of a JSON file to layers: a key can be a layer id, or the name key an export of these rows would give.
 * `file` is the text of the file as it is now.
 */
export function readSheetJson(strings: ReadonlyArray<[string, string]>, file: ReadonlyArray<SheetRow>): ParsedSheet & { unknown: string[] } {
  // Keys carry the page name only when the export covered several pages, so both forms are tried.
  let ids: Record<string, string> = {};
  let hits = -1;
  for (const withPage of [false, true]) {
    const keys = nameKeys(file, withPage);
    const map: Record<string, string> = {};
    keys.forEach((key, i) => (map[key] = file[i].id));
    const found = strings.filter(([key]) => Object.prototype.hasOwnProperty.call(map, key)).length;
    if (found > hits) {
      hits = found;
      ids = map;
    }
  }
  const out: ParsedSheet & { unknown: string[] } = { rows: [], duplicates: 0, blank: 0, untouched: 0, unknown: [] };
  for (const [key, text] of strings) {
    const id = ID.test(key) ? key : Object.prototype.hasOwnProperty.call(ids, key) ? ids[key] : '';
    if (id === '') out.unknown.push(key);
    else out.rows.push({ id, text: normalizeNewlines(text) });
  }
  return out;
}

/** JSON that is a list of records reads like a table with headings. */
export const recordsToTable = (source: string): string[][] => jsonToRows(source.replace(/^\ufeff/, ''));

// ---- Comparing with the file ----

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
