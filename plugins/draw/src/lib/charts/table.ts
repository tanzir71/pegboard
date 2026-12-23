// The numbers behind a chart: a plain table of cells, how it is read from pasted text, and which column means what.
import { textToRows } from '@ofp/shared';
import { NO_UNIT, readUnit, type Unit } from './format';
import type { ChartType, Slot } from './types';

export interface Table {
  /** One name per column, blank when the person has not given one. */
  head: string[];
  /** Cells exactly as typed. Every row is as long as the heading. */
  rows: string[][];
}

/** Which columns fill each slot of a chart type: { label: [0], values: [1, 2] }. */
export type Roles = Record<string, number[]>;

export const MAX_ROWS = 500;
export const MAX_COLUMNS = 24;

/** "1,234.5", "$42", "-$42", "(42)", "12%", "3,5", "1.2k" and " 7 " as numbers. Returns null for anything else. */
export function parseNumber(raw: string): number | null {
  let s = raw.trim();
  if (s === '') return null;
  let sign = 1;
  const bracket = /^\((.*)\)$/.exec(s);
  if (bracket) {
    sign = -1;
    s = bracket[1];
  }
  s = s.replace(/\u2212/g, '-').replace(/\s+/g, '').replace(/^([+-]?)(?:[$€£¥₹৳]|kr\.?|CHF|USD|EUR|GBP)/i, '$1').replace(/(?:%|€|kr\.?|CHF|USD|EUR|GBP)$/i, '');
  if (/^-/.test(s) && bracket) return null;
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  let by = 1;
  const short = /^(.*\d\.?)([kKmMbB])$/.exec(s);
  if (short) {
    s = short[1];
    by = { k: 1e3, m: 1e6, b: 1e9 }[short[2].toLowerCase()] as number;
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return null;
  const n = Number(s) * by * sign;
  return isFinite(n) ? n : null;
}

const filled = (cell: string | undefined): boolean => (cell || '').trim() !== '';
const isYear = (cell: string): boolean => /^(19|20)\d\d$/.test(cell.trim());

/** Every row as long as the longest, empty rows gone. */
function square(rows: string[][]): string[][] {
  const kept = rows.filter((r) => r.some(filled));
  const wide = kept.reduce((max, r) => Math.max(max, r.length), 0);
  return kept.map((r) => {
    const out = r.map((c) => c.trim());
    while (out.length < wide) out.push('');
    return out;
  });
}

/** Whether the first row names the columns rather than being data. */
export function firstRowIsHead(rows: ReadonlyArray<ReadonlyArray<string>>): boolean {
  if (rows.length < 2) return rows.length === 1 && rows[0].every((c) => !filled(c) || parseNumber(c) === null);
  const first = rows[0];
  const second = rows[1];
  const rest = first.slice(1);
  // A blank corner above the labels, or text above a column of numbers.
  if (first.length > 1 && !filled(first[0]) && rest.some(filled)) return true;
  if (first.some((c, i) => filled(c) && parseNumber(c) === null && parseNumber(second[i]) !== null)) return true;
  // Years across the top: 2022, 2023, 2024 above numbers that are not years.
  if (rest.length > 1 && rest.every(isYear) && !second.slice(1).every(isYear)) return true;
  // All text over text, as in a list of names and groups.
  return first.every((c) => filled(c) && parseNumber(c) === null) && !rows.slice(1).some((r) => r[0] === first[0]) && rows.slice(1).some((r) => r.some((c) => parseNumber(c) !== null));
}

/** Rows of cells as a table. The heading is worked out unless told. */
export function toTable(raw: string[][], head?: boolean): Table {
  const rows = square(raw);
  if (rows.length === 0) return { head: ['', ''], rows: [] };
  const named = head === undefined ? firstRowIsHead(rows) : head;
  const wide = rows[0].length;
  const names = named ? rows[0].slice() : rows[0].map(() => '');
  const body = named ? rows.slice(1) : rows;
  // One column of numbers still needs something to call each row.
  if (wide === 1 && body.every((r) => parseNumber(r[0]) !== null)) return { head: ['', names[0]], rows: body.map((r, i) => [String(i + 1), r[0]]) };
  return { head: names, rows: body };
}

/** Pasted text: tabs from a spreadsheet, CSV, Markdown or JSON. */
export const textToTable = (text: string): Table => toTable(textToRows(text));

/** What `text` pasted into a cell means: a block of cells, or null for an ordinary value. */
export function pastedCells(text: string): string[][] | null {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (clean.indexOf('\t') === -1 && clean.indexOf('\n') === -1) return null;
  const rows = clean.indexOf('\t') !== -1 || clean.indexOf(',') === -1 ? clean.split('\n').map((l) => l.split('\t')) : textToRows(clean);
  return rows.map((r) => r.map((c) => c.trim()));
}

/** Lay a block of cells over the table from one cell on. The table grows to hold it. `row` -1 is the heading. */
export function pasteCells(table: Table, row: number, column: number, cells: string[][]): Table {
  const wide = Math.min(MAX_COLUMNS, Math.max(table.head.length, column + cells.reduce((m, r) => Math.max(m, r.length), 0)));
  const tall = Math.min(MAX_ROWS, Math.max(table.rows.length, row + cells.length));
  const grow = (r: string[]) => {
    const out = r.slice(0, wide);
    while (out.length < wide) out.push('');
    return out;
  };
  const head = grow(table.head);
  const rows: string[][] = [];
  for (let i = 0; i < tall; i++) rows.push(grow(table.rows[i] || []));
  cells.forEach((line, i) => {
    const target = row + i === -1 ? head : rows[row + i];
    if (!target) return;
    line.forEach((cell, j) => {
      if (column + j < wide) target[column + j] = cell;
    });
  });
  return { head, rows };
}

export const setHead = (t: Table, column: number, name: string): Table => ({ head: t.head.map((h, j) => (j === column ? name : h)), rows: t.rows });
export const setCell = (t: Table, row: number, column: number, value: string): Table => ({ head: t.head, rows: t.rows.map((r, i) => (i === row ? r.map((c, j) => (j === column ? value : c)) : r)) });
export const addRow = (t: Table): Table => ({ head: t.head, rows: t.rows.concat([t.head.map(() => '')]) });
export const removeRow = (t: Table, row: number): Table => ({ head: t.head, rows: t.rows.filter((_, i) => i !== row) });
export const addColumn = (t: Table, name = ''): Table => ({ head: t.head.concat([name]), rows: t.rows.map((r) => r.concat([''])) });
export const removeColumn = (t: Table, column: number): Table => ({ head: t.head.filter((_, j) => j !== column), rows: t.rows.map((r) => r.filter((_, j) => j !== column)) });

/** Rows become columns and columns become rows. */
export function swapTable(t: Table): Table {
  const all = [t.head].concat(t.rows);
  const turned = t.head.map((_, j) => all.map((r) => r[j]));
  return { head: turned[0], rows: turned.slice(1) };
}

export const columnName = (t: Table, column: number): string => (t.head[column] || '').trim() || (column === 0 ? 'Labels' : `Series ${column}`);
export const columnCells = (t: Table, column: number): string[] => t.rows.map((r) => r[column] || '');

/** Whether a column mostly holds numbers. An empty column could still become one. */
export function isNumeric(t: Table, column: number): boolean {
  let numbers = 0;
  let text = 0;
  for (const r of t.rows) {
    if (!filled(r[column])) continue;
    if (parseNumber(r[column]) === null) text++;
    else numbers++;
  }
  return numbers > 0 && numbers >= text * 2;
}

const wants = (name: string, words: ReadonlyArray<string>): boolean => {
  const low = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return words.some((w) => low === w || low.split(' ').indexOf(w) !== -1);
};

/** Whether a column names groups, so some of its cells come back, rather than giving every row its own name. */
function repeats(t: Table, column: number): boolean {
  const cells = columnCells(t, column).filter(filled);
  return cells.some((c, i) => cells.indexOf(c) !== i);
}

/** Fill the slots of a chart type from a table: by name first ("open", "target"), then by what the columns hold. */
export function guessRoles(t: Table, slots: ReadonlyArray<Slot>): Roles {
  const columns = t.head.map((_, j) => j);
  const number = columns.map((j) => isNumeric(t, j));
  const used: Record<number, boolean> = {};
  const roles: Roles = {};
  const take = (slot: Slot, list: number[]) => {
    roles[slot.id] = list;
    for (const j of list) used[j] = true;
  };
  for (const slot of slots) {
    if (slot.many || !slot.words) continue;
    const hit = columns.filter((j) => !used[j] && number[j] === slot.numeric && wants(t.head[j], slot.words as string[]))[0];
    if (hit !== undefined) take(slot, [hit]);
  }
  for (const slot of slots) {
    if (roles[slot.id] || slot.many) continue;
    const free = columns.filter((j) => !used[j]);
    if (slot.numeric) {
      const hit = free.filter((j) => number[j])[0];
      take(slot, hit === undefined || slot.optional ? [] : [hit]);
    } else {
      // Text first. A first column of years or numbers can still name the rows when enough numbers are left.
      const text = free.filter((j) => !number[j] && columnCells(t, j).some(filled) && (slot.id !== 'group' || repeats(t, j)))[0];
      const first = free[0] === 0 && free.length > 1 && slot.id === 'label' ? 0 : undefined;
      const hit = text !== undefined ? text : first;
      take(slot, hit === undefined || (slot.optional && text === undefined) ? [] : [hit]);
    }
  }
  const lists = slots.filter((s) => s.many);
  const free = columns.filter((j) => !used[j] && number[j]);
  if (lists.length === 1) take(lists[0], free.slice(0, lists[0].max || MAX_COLUMNS));
  if (lists.length === 2) {
    // Columns first, and the last one as the line: revenue and costs as columns, margin as the line.
    take(lists[0], free.length > 1 ? free.slice(0, -1) : free);
    take(lists[1], free.length > 1 ? free.slice(-1) : []);
  }
  return roles;
}

/** Keep the roles that still point at real columns, for a table that lost some. */
export function trimRoles(roles: Roles, columns: number): Roles {
  const out: Roles = {};
  for (const id of Object.keys(roles)) out[id] = roles[id].filter((j) => j < columns);
  return out;
}

/** The first thing a chart type still needs from the table, as a sentence, or null when it can be drawn. */
export function missing(t: Table, type: ChartType, roles: Roles): string | null {
  for (const slot of type.slots) {
    const list = roles[slot.id] || [];
    if (!slot.optional && list.length < (slot.min || 1)) return slot.need || `Choose a column for ${slot.label.toLowerCase()}.`;
  }
  const values = type.slots.filter((s) => s.numeric && !s.optional);
  const any = values.some((s) => (roles[s.id] || []).some((j) => t.rows.some((r) => parseNumber(r[j] || '') !== null)));
  return any ? null : 'There are no numbers in the chosen columns yet.';
}

export interface Series {
  name: string;
  /** The column of the table it came from, which is what fixes its colour. */
  column: number;
  values: Array<number | null>;
}

/** The numbers of one column. */
export const numbersOf = (t: Table, column: number): Array<number | null> => t.rows.map((r) => parseNumber(r[column] || ''));

export function seriesOf(t: Table, columns: ReadonlyArray<number>): Series[] {
  return columns.map((column) => ({ name: columnName(t, column), column, values: numbersOf(t, column) }));
}

/** The unit most of the chosen columns are written in. */
export function unitOf(t: Table, columns: ReadonlyArray<number>): Unit {
  const units = columns.map((j) => readUnit(columnCells(t, j)));
  const first = units.filter((u) => u.before !== '' || u.after !== '')[0];
  return first && units.every((u) => u.before === first.before && u.after === first.after) ? first : NO_UNIT;
}

/** Cells in number columns that hold something which is not a number. */
export function unreadable(t: Table, columns: ReadonlyArray<number>): number {
  let count = 0;
  for (const r of t.rows) for (const j of columns) if (filled(r[j]) && parseNumber(r[j]) === null) count++;
  return count;
}
