// Tables: read pasted rows, decide alignment and column widths, and write a table back out as CSV.
import { parseCsv, textToRows, toCsv } from '@ofp/shared';

/** The most cells one table may have. Each cell is three layers, and very large tables make Figma crawl. */
export const MAX_CELLS = 3000;

export type Align = 'left' | 'right';

/** Read pasted CSV, TSV, JSON or a Markdown table into a rectangle of trimmed cells: short rows are padded with empty cells. */
export function parseTable(input: string): string[][] {
  let rows: string[][];
  try {
    rows = textToRows(input.replace(/^\s*\n/, ''));
  } catch (_err) {
    // JSON that is still being typed is shown as the text it is.
    rows = parseCsv(input);
  }
  let columns = 0;
  for (const r of rows) columns = Math.max(columns, r.length);
  return rows.map((r) => {
    const out: string[] = [];
    for (let c = 0; c < columns; c++) out.push((r[c] === undefined ? '' : r[c]).trim());
    return out;
  });
}

/** An empty grid to type into. With a header, the first row is "Column 1", "Column 2" and so on. */
export function blankTable(rows: number, columns: number, header: boolean): string[][] {
  const r = Math.max(1, Math.floor(rows));
  const c = Math.max(1, Math.floor(columns));
  const out: string[][] = [];
  for (let y = 0; y < r; y++) {
    const row: string[] = [];
    for (let x = 0; x < c; x++) row.push(header && y === 0 ? `Column ${x + 1}` : '');
    out.push(row);
  }
  return out;
}

const NUMBER = new RegExp(
  '^\\(?[-+\\u2212]?\\s?(?:[$\\u20ac\\u00a3\\u00a5\\u20b9\\u20a9]|[A-Z]{3}\\s)?\\s?' +
    '(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,3}(?:[ \\u00a0\\u202f\']\\d{3})+(?:[.,]\\d+)?|\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?|[.,]\\d+)' +
    '\\s?(?:%|[kKmMbB]|[$\\u20ac\\u00a3\\u00a5\\u20b9\\u20a9]|\\s[A-Z]{3})?\\)?$',
);
const BLANKS = ['', '-', '\u2013', '\u2014', 'n/a', 'N/A', 'na', 'NA'];

/** True for amounts, counts and percentages in the usual notations: 1,284.00, 1 284,00, -4.5%, $12, (300), 3.2k. */
export function isNumeric(value: string): boolean {
  return NUMBER.test(value.trim());
}

/** Right-align a column when every filled body cell is a number and there is at least one. */
export function columnAlignments(rows: ReadonlyArray<ReadonlyArray<string>>, header: boolean): Align[] {
  const columns = rows.length > 0 ? rows[0].length : 0;
  const out: Align[] = [];
  for (let c = 0; c < columns; c++) {
    let numbers = 0;
    let others = 0;
    for (let r = header ? 1 : 0; r < rows.length; r++) {
      const cell = (rows[r][c] || '').trim();
      if (BLANKS.indexOf(cell) !== -1) continue;
      if (isNumeric(cell)) numbers++;
      else others++;
    }
    out.push(numbers > 0 && others === 0 ? 'right' : 'left');
  }
  return out;
}

/**
 * Column widths from measured text widths: the widest cell plus padding on both sides, rounded up,
 * never narrower than `min` and never wider than `cap`.
 */
export function columnWidths(textWidths: ReadonlyArray<ReadonlyArray<number>>, padding: number, cap: number, min = 48): number[] {
  const columns = textWidths.length > 0 ? textWidths[0].length : 0;
  const out: number[] = [];
  for (let c = 0; c < columns; c++) {
    let widest = 0;
    for (const row of textWidths) widest = Math.max(widest, row[c] || 0);
    out.push(Math.max(Math.min(min, cap), Math.min(cap, Math.ceil(widest + padding * 2))));
  }
  return out;
}

export interface TableCheck {
  rows: number;
  columns: number;
  cells: number;
  /** A sentence to show instead of building, or null when the table can be built. */
  problem: string | null;
}

export function checkTable(rows: ReadonlyArray<ReadonlyArray<string>>): TableCheck {
  const r = rows.length;
  const c = r > 0 ? rows[0].length : 0;
  const cells = r * c;
  let problem: string | null = null;
  if (cells === 0) problem = 'Paste some rows, or set rows and columns for an empty table.';
  else if (cells > MAX_CELLS) problem = `That is ${cells} cells. Tables stop at ${MAX_CELLS}: trim some rows or columns.`;
  return { rows: r, columns: c, cells, problem };
}

/** A table read back from the canvas, as CSV. */
export function tableToCsv(rows: ReadonlyArray<ReadonlyArray<string>>, delimiter = ','): string {
  return toCsv(rows, delimiter);
}
