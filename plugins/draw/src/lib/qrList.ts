// A list of codes out of a table: which column holds the content, which one the name, and which rows can be used.
import { BYTE_CAPACITY, utf8Bytes, type Level } from './qr';

export interface ListColumns {
  /** The first row holds headings. */
  header: boolean;
  /** The column that goes into the code. */
  content: number;
  /** The column each code is named after, or -1 to name it after its content. */
  name: number;
}

export interface ListRow {
  name: string;
  text: string;
  problem: '' | 'empty' | 'long';
}

const LINK = /^(https?:\/\/|www\.|mailto:|tel:|[\w-]+(\.[\w-]+)+(\/|$))/i;
const HEADING = /^(url|link|links|address|website|content|text|code|name|title|label|id|sku|table|item)$/i;

/** Drop empty rows and give every row the same number of cells. */
export function tidyRows(rows: ReadonlyArray<ReadonlyArray<string>>): string[][] {
  const kept = rows.filter((row) => row.some((c) => c.trim() !== ''));
  const width = kept.reduce((most, row) => Math.max(most, row.length), 0);
  return kept.map((row) => {
    const cells = row.map((c) => c.trim());
    while (cells.length < width) cells.push('');
    return cells;
  });
}

/** Guess the columns: links go into the code, and the first column beside them is the name. */
export function guessColumns(rows: ReadonlyArray<ReadonlyArray<string>>): ListColumns {
  if (rows.length === 0) return { header: false, content: 0, name: -1 };
  const width = rows[0].length;
  const body = rows.length > 1 ? rows.slice(1) : rows;
  let content = 0;
  let best = -1;
  for (let col = 0; col < width; col++) {
    const cells = body.map((row) => row[col]).filter((c) => c !== '');
    if (cells.length === 0) continue;
    const links = cells.filter((c) => LINK.test(c)).length / cells.length;
    const long = cells.reduce((sum, c) => sum + c.length, 0) / cells.length;
    const score = links * 1000 + Math.min(500, long);
    if (score > best) {
      best = score;
      content = col;
    }
  }
  const header = rows.length > 1 && (rows[0].some((c) => HEADING.test(c)) || (LINK.test(rows[1][content]) && !LINK.test(rows[0][content])));
  return { header, content, name: width > 1 ? (content === 0 ? 1 : 0) : -1 };
}

/** The headings to choose from, or "Column 1" where there are none. */
export function columnNames(rows: ReadonlyArray<ReadonlyArray<string>>, header: boolean): string[] {
  return (rows[0] || []).map((c, i) => (header && c !== '' ? c : `Column ${i + 1}`));
}

export function listRows(rows: ReadonlyArray<ReadonlyArray<string>>, columns: ListColumns, level: Level): ListRow[] {
  return rows.slice(columns.header ? 1 : 0).map((row) => {
    const text = row[columns.content] || '';
    const name = (columns.name >= 0 ? row[columns.name] : '') || text;
    return { name, text, problem: text === '' ? 'empty' : utf8Bytes(text).length > BYTE_CAPACITY[level] ? 'long' : '' };
  });
}
