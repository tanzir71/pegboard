// Excel workbooks, read and written without a library: rows of text in, rows of text out.
// Runs in the panel only (it needs TextEncoder). Reads files from Excel, Google Sheets, Numbers and LibreOffice.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { parseXml, xmlAll, xmlChild, xmlLinked, xmlNumber, type Xml } from './xml';

export interface Sheet {
  name: string;
  rows: string[][];
}

export interface SheetToWrite {
  name: string;
  /** The first row is written as a heading: bold, and it stays in view. Numbers become number cells. */
  rows: ReadonlyArray<ReadonlyArray<string | number>>;
  /** Column widths in characters. */
  widths?: ReadonlyArray<number>;
}

/** Excel refuses to open a file with more characters than this in a cell. */
export const CELL_MAX = 32767;

const ROOM = 300e6;
const MAX_COLUMNS = 16384;
/** Cells read from one sheet. A sheet "used" down to its last row by a stray format holds millions of empty ones. */
const MAX_CELLS = 2e6;

// ---- Reading ----

/** "BC12" is column 54, row 11, both from 0. */
export function cellAt(ref: string): { column: number; row: number } | null {
  const found = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref);
  if (!found) return null;
  let column = 0;
  for (const letter of found[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  return column > MAX_COLUMNS ? null : { column: column - 1, row: Number(found[2]) - 1 };
}

/** 0 is "A", 26 is "AA". */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** The number formats every workbook has without saying so. The rest of the list is plain numbers and money. */
const BUILT_IN: Record<number, string> = { 9: '0%', 10: '0.00%', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' };

const pad = (n: number, size = 2): string => String(n).padStart(size, '0');

/** Digits a person would see: 0.1 + 0.2 is stored as 0.30000000000000004. */
const tidy = (value: number): string => String(Number(value.toPrecision(15)));

/** A stored number the way its format shows it, for the kinds that would read wrong as a bare number: dates, times and percentages. */
export function showNumber(value: number, format: string, from1904 = false): string {
  // Quoted text, escaped letters, colours and locale tags hold letters that are not date parts.
  const codes = format.split(';')[0].replace(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]|[_*]./gi, '');
  if (/%/.test(codes)) {
    const places = /\.(0+)/.exec(codes);
    return `${tidy(Number((value * 100).toFixed(places ? Math.max(places[1].length, 0) : 0)))}%`;
  }
  const hasDate = /[yd]/i.test(codes) || (/m/i.test(codes) && !/[hs]/i.test(codes));
  const hasTime = /[hs]/i.test(codes);
  if ((!hasDate && !hasTime) || /general|[#0?]/i.test(codes.replace(/\.0+/g, '')) || value < 0) return tidy(value);
  let seconds = Math.round(value * 86400);
  if (/\[h/i.test(codes) || !hasDate) {
    // A length of time, or a time of day.
    if (!/\[/.test(codes)) seconds %= 86400;
    const clock = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}`;
    return /s/i.test(codes) ? `${clock}:${pad(seconds % 60)}` : clock;
  }
  // Excel counts days from 1900 and believes that year had a 29 February.
  const days = Math.floor(seconds / 86400) + (from1904 ? 1462 : 0);
  const date = new Date(Date.UTC(1899, 11, days < 60 ? 31 : 30) + days * 86400000);
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  if (!hasTime) return day;
  seconds %= 86400;
  return `${day} ${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}`;
}

/** Excel writes a character XML cannot hold as _x000D_, and guards text that already looks like that. */
const unescapeCell = (text: string): string => text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));

/** The text of a shared or inline string: its own, or its runs in order. Reading hints over the text (rPh) are left out. */
function textOf(node: Xml | undefined): string {
  if (!node) return '';
  let out = '';
  for (const part of node.children) {
    if (part.name === 't') out += part.text;
    else if (part.name === 'r') out += xmlAll(part, 't').map((t) => t.text).join('');
  }
  return unescapeCell(out).replace(/\r\n?/g, '\n');
}

function resolvePath(target: string): string {
  if (target[0] === '/') return target.slice(1);
  const parts = ['xl'];
  for (const step of target.split('/')) {
    if (step === '..') parts.pop();
    else if (step !== '.') parts.push(step);
  }
  return parts.join('/');
}

/** Every sheet of a workbook as rows of text. Dates come out as 2026-03-09, percentages as 12.5%, formulas as their last result. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  let files: Record<string, Uint8Array>;
  let need = 0;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (!/\.(xml|rels)$/i.test(file.name)) return false;
        need += file.originalSize;
        return need <= ROOM;
      },
    });
  } catch (_err) {
    // An old .xls and a file with a password both start like this.
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .xls file or one with a password. Save it as .xlsx without a password first.');
    throw new Error('That file is not an Excel workbook.');
  }
  if (need > ROOM) throw new Error('This workbook is too large to open here: it unpacks to more than 300 MB.');
  const open = (path: string): Xml | undefined => (files[path] ? parseXml(strFromU8(files[path])) : undefined);
  const book = open('xl/workbook.xml');
  if (!book) throw new Error('That file is not an Excel workbook.');
  const targets = new Map(xmlAll(open('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.attrs.Id, r.attrs] as const));
  const partOf = (type: string): Xml | undefined => {
    for (const link of targets.values()) if ((link.Type || '').endsWith(`/${type}`)) return open(resolvePath(link.Target));
    return undefined;
  };
  const strings = xmlAll(partOf('sharedStrings'), 'si').map(textOf);
  const styles = partOf('styles');
  const custom = new Map(xmlAll(xmlChild(styles, 'numFmts'), 'numFmt').map((f) => [xmlNumber(f, 'numFmtId'), f.attrs.formatCode || ''] as const));
  const formats = xmlAll(xmlChild(styles, 'cellXfs'), 'xf').map((xf) => {
    const id = xmlNumber(xf, 'numFmtId');
    return custom.get(id) ?? BUILT_IN[id] ?? '';
  });
  const setup = xmlChild(book, 'workbookPr');
  const from1904 = setup?.attrs.date1904 === '1' || setup?.attrs.date1904 === 'true';

  const value = (cell: Xml): string => {
    const raw = xmlChild(cell, 'v')?.text ?? '';
    switch (cell.attrs.t) {
      case 's':
        return strings[Number(raw)] ?? '';
      case 'inlineStr':
        return textOf(xmlChild(cell, 'is'));
      case 'str':
        return unescapeCell(raw).replace(/\r\n?/g, '\n');
      case 'b':
        return raw === '1' ? 'TRUE' : 'FALSE';
      case 'e':
        return raw;
      case 'd':
        return raw.replace('T', ' ').replace(/ 00:00(:00)?(\.0+)?Z?$/, '');
      default: {
        if (raw === '') return '';
        const number = Number(raw);
        return Number.isFinite(number) ? showNumber(number, formats[xmlNumber(cell, 's')] || '', from1904) : raw;
      }
    }
  };

  const out: Sheet[] = [];
  for (const entry of xmlAll(xmlChild(book, 'sheets'), 'sheet')) {
    const link = targets.get(xmlLinked(entry, 'id'));
    // A chart on a tab of its own has no cells.
    if (!link || !(link.Type || '').endsWith('/worksheet')) continue;
    const data = xmlChild(open(resolvePath(link.Target)), 'sheetData');
    const rows: string[][] = [];
    let count = 0;
    let next = 0;
    for (const line of xmlAll(data, 'row')) {
      const index = line.attrs.r ? xmlNumber(line, 'r', next + 1) - 1 : next;
      next = index + 1;
      const cells: string[] = [];
      let column = 0;
      for (const cell of xmlAll(line, 'c')) {
        const at = cell.attrs.r ? cellAt(cell.attrs.r) : null;
        if (at) column = at.column;
        const text = value(cell);
        if (text !== '') cells[column] = text;
        column++;
      }
      if (cells.length === 0) continue;
      count += cells.length;
      if (count > MAX_CELLS || index > MAX_CELLS) throw new Error(`The sheet "${entry.attrs.name}" is too large to read here.`);
      rows[index] = Array.from(cells, (text) => text ?? '');
    }
    out.push({ name: entry.attrs.name || `Sheet ${out.length + 1}`, rows: Array.from(rows, (row) => row ?? []) });
  }
  return out;
}

// ---- Writing ----

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Characters XML has no way to hold are dropped. Text that looks like Excel's own escape is guarded so it reads back the same. */
const cellText = (text: string): string =>
  escapeXml(
    text
      .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      // Half of an emoji, left by a cut.
      .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (found) => (found.length === 2 ? found : ''))
      .replace(/\r\n?/g, '\n'),
  );

/** A sheet name Excel accepts: 31 characters at most, none of []:*?/\, not taken yet. */
function sheetName(name: string, taken: Set<string>): string {
  const clean = name.replace(/[[\]:*?/\\\u0000-\u001f]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Sheet';
  let out = clean.slice(0, 31).trim();
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${clean.slice(0, 28 - String(i).length).trim()} (${i})`;
  taken.add(out.toLowerCase());
  return out;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const KIND = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function sheetXml(sheet: SheetToWrite): string {
  const cols = (sheet.widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(255, Math.max(1, w))}" customWidth="1"/>`).join('');
  const rows = sheet.rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      const ref = `${columnName(c)}${r + 1}`;
      const style = r === 0 ? 1 : 2;
      if (typeof cell === 'number' && Number.isFinite(cell)) return `<c r="${ref}" s="${style}"><v>${cell}</v></c>`;
      const text = String(cell);
      return text === '' ? '' : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${cellText(text.slice(0, CELL_MAX))}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join('')}</row>`;
  });
  const pane = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  return `${XML}<worksheet xmlns="${MAIN}">${pane}${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rows.join('')}</sheetData></worksheet>`;
}

/** A workbook with one sheet per entry. Text stays text: "007" and "=A1" are written as typed, not as a number or a formula. */
export function writeXlsx(sheets: ReadonlyArray<SheetToWrite>): Uint8Array {
  const taken = new Set<string>();
  const names = sheets.map((s) => sheetName(s.name, taken));
  const each = (write: (n: number, i: number) => string): string => sheets.map((_, i) => write(i + 1, i)).join('');
  const styles =
    `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>';
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="${KIND}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${KIND}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${KIND}.worksheet+xml"/>`)}</Types>`,
    ),
    '_rels/.rels': strToU8(`${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${each((n, i) => `<sheet name="${escapeXml(names[i])}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(
      `${XML}<Relationships xmlns="${PACKAGE}/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(XML + styles),
  };
  sheets.forEach((sheet, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet))));
  return zipSync(files, { level: 6 });
}

// ---- Any table a person might bring ----

const decodeText = (bytes: Uint8Array): string => {
  // Excel saves "Unicode text" as UTF-16, and its plain CSV in the Windows alphabet.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (_err) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

/** Opens a dropped CSV, TSV, JSON or Excel file as one table per sheet. `parse` reads the text kinds. */
export function openTable(name: string, bytes: Uint8Array, parse: (text: string) => string[][]): Sheet[] {
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (zipped || /\.xls[xm]?$/i.test(name)) return readXlsx(bytes);
  return [{ name: name.replace(/\.[^.]+$/, ''), rows: parse(decodeText(bytes)) }];
}
