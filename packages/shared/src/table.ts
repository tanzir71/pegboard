// Pasted or dropped text as rows of cells: CSV, tab-separated text from a spreadsheet, JSON or a Markdown table.
import { parseCsv } from './csv';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const isObject = (value: Json | undefined): value is { [key: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value);

const cell = (value: Json | undefined): string => {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.every((v) => typeof v !== 'object' || v === null) ? value.map(cell).join(', ') : JSON.stringify(value);
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

/** { user: { name: "Ada" } } gives the column "user.name". */
function flatten(value: { [key: string]: Json }, prefix = '', out: Record<string, string> = {}, depth = 0): Record<string, string> {
  for (const key of Object.keys(value)) {
    const inner = value[key];
    if (isObject(inner) && depth < 4) flatten(inner, `${prefix}${key}.`, out, depth + 1);
    else out[prefix + key] = cell(inner);
  }
  return out;
}

/** The list inside an answer such as { "data": [ … ], "page": 1 }: the longest one, looking a few levels down. */
function listIn(value: Json, depth = 0): Json[] | null {
  if (Array.isArray(value)) return value;
  if (!isObject(value) || depth > 3) return null;
  let best: Json[] | null = null;
  for (const key of Object.keys(value)) {
    const found = listIn(value[key], depth + 1);
    if (found && found.length > (best ? best.length : 0)) best = found;
  }
  return best;
}

/**
 * JSON as rows with a heading row. Takes a list of records, a list of lists, a list of values, an object that holds
 * a list, or a plain object, which becomes two columns.
 */
export function jsonToRows(source: string): string[][] {
  const value = JSON.parse(source) as Json;
  const list = listIn(value);
  if (!list || list.length === 0) {
    if (isObject(value) && Object.keys(value).length > 0) return [['name', 'value'], ...Object.entries(flatten(value))];
    return [];
  }
  if (list.every((item) => Array.isArray(item))) return (list as Json[][]).map((row) => row.map(cell));
  if (list.some(isObject)) {
    const records = list.map((item) => (isObject(item) ? flatten(item) : { value: cell(item) }));
    const headers: string[] = [];
    const seen = new Set<string>();
    for (const record of records) for (const key of Object.keys(record)) if (!seen.has(key)) seen.add(key), headers.push(key);
    return [headers, ...records.map((record) => headers.map((h) => (Object.prototype.hasOwnProperty.call(record, h) ? (record as Record<string, string>)[h] : '')))];
  }
  return [['value'], ...list.map((item) => [cell(item)])];
}

function markdownRows(text: string): string[][] | null {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2 || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[1]) || lines[0].indexOf('|') === -1) return null;
  // An escaped bar stands in as a character no text holds while the row is split.
  const split = (line: string) =>
    line
      .trim()
      .replace(/\\\|/g, '\u0000')
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim().replace(/\u0000/g, '|'));
  return lines.filter((line, i) => i !== 1 && line.trim() !== '').map(split);
}

/** Works out what kind of table the text is and reads it. Throws a readable error for JSON that is cut off or mistyped. */
export function textToRows(text: string): string[][] {
  const trimmed = text.replace(/^\ufeff/, '').trim();
  if (trimmed === '') return [];
  if (/^[[{]/.test(trimmed)) {
    try {
      return jsonToRows(trimmed);
    } catch (_err) {
      // "[Draft],12" is CSV that starts with a bracket.
      if (/^\{|^\[\s*[[{"\d]/.test(trimmed)) throw new Error('This JSON is not complete, or has a typing mistake in it.');
    }
  }
  return markdownRows(trimmed) || parseCsv(text);
}
