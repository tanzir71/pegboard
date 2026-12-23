// Where rows come from: files, pasted text, a ZIP, Google Sheets and Airtable.
// The two services are asked with the person's own key, which goes in a header to that service and nowhere else.
import { openTable, textToRows, toCsv } from '@ofp/shared';
import { unzipSync } from 'fflate';
import { dataToTable, isPictureName, parseData, type Use } from './fields';

export type Service = 'sheets' | 'airtable';

/** Which data was used last. Kept in the file, so it never holds a key. */
export type SourceRef =
  | { kind: 'rows'; name: string }
  | { kind: 'sheets'; id: string; tab: string; name: string }
  | { kind: 'airtable'; base: string; table: string; view: string; name: string };

/** The last source of a file, with the choices made for its columns. */
export interface SavedSource {
  ref: SourceRef;
  /** Field key to column. */
  chosen: Record<string, string>;
  uses: Record<string, Use>;
}

export interface RawPicture {
  name: string;
  bytes: Uint8Array;
}

export interface SourceTable {
  name: string;
  /** Rows with headings first. Null for a tab that has not been fetched yet. */
  rows: string[][] | null;
  /** The ids a service gives its records, one per row under the headings. */
  ids?: string[];
}

export interface Loaded {
  ref: SourceRef;
  name: string;
  tables: SourceTable[];
  /** Which table is used. */
  at: number;
  pictures: RawPicture[];
  /** Pictures that are on the service's own file host, by the name written in the cell. */
  links: Array<{ name: string; url: string }>;
  /** Things worth saying in one line, such as rows left out. */
  notes: string[];
}

/** One name for a source, to tell which layers were filled from it. */
export function sourceId(ref: SourceRef): string {
  if (ref.kind === 'sheets') return `sheets:${ref.id}:${ref.tab}`;
  if (ref.kind === 'airtable') return `airtable:${ref.base}:${ref.table}`;
  return `rows:${ref.name}`;
}

/** The key with everything but its last four characters hidden. */
export function maskKey(key: string): string {
  const k = key.trim();
  return k.length < 12 ? '••••••••' : `••••••••${k.slice(-4)}`;
}

export const rowsToText = (rows: ReadonlyArray<ReadonlyArray<string>>): string => toCsv(rows, '\t');

// ---- Files ----

const SHEET_FILE = /\.(xlsx|xlsm|csv|tsv|tab|txt|json)$/i;
/** Refuse an archive that would unpack to more than this. */
const UNPACK_LIMIT = 400 * 1024 * 1024;

const leaf = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
const isZip = (bytes: Uint8Array): boolean => bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
const byName = (a: RawPicture, b: RawPicture): number => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });

interface Opened {
  tables: SourceTable[];
  pictures: RawPicture[];
  notes: string[];
}

const textTable = (name: string, text: string): SourceTable => ({ name, rows: dataToTable(parseData(text)) });

function openSheetFile(name: string, bytes: Uint8Array): SourceTable[] {
  if (/\.json$/i.test(name) && !isZip(bytes)) return [textTable(name, new TextDecoder().decode(bytes))];
  return openTable(name, bytes, textToRows)
    .filter((sheet) => sheet.rows.length > 1)
    .map((sheet) => ({ name: sheet.name, rows: sheet.rows }));
}

function openZip(name: string, bytes: Uint8Array): Opened {
  let total = 0;
  const entries = unzipSync(bytes, {
    filter: (file) => {
      const base = leaf(file.name);
      if (file.name.indexOf('__MACOSX/') === 0 || base === '' || base[0] === '.') return false;
      if (!SHEET_FILE.test(base) && !isPictureName(base)) return false;
      total += file.originalSize;
      if (total > UNPACK_LIMIT) throw new Error(`${name} unpacks to more than 400 MB. Split it into smaller archives.`);
      return true;
    },
  });
  const out: Opened = { tables: [], pictures: [], notes: [] };
  for (const path of Object.keys(entries).sort()) {
    if (isPictureName(path)) out.pictures.push({ name: path, bytes: entries[path] });
    else for (const table of openSheetFile(leaf(path), entries[path])) out.tables.push(table);
  }
  return out;
}

/** Pictures without a spreadsheet are a list of their own: one row per file, in name order. */
const pictureTable = (pictures: ReadonlyArray<RawPicture>): SourceTable => ({ name: 'Pictures', rows: [['Picture']].concat(pictures.map((p) => [p.name])) });

/**
 * Open what was dropped together: spreadsheets, JSON, pictures and archives of them.
 * With `before`, pictures on their own join the rows that are already there.
 */
export function openFiles(files: ReadonlyArray<{ name: string; bytes: Uint8Array }>, before: Loaded | null = null): Loaded {
  const all: Opened = { tables: [], pictures: [], notes: [] };
  const unknown: string[] = [];
  let main = '';
  for (const file of files) {
    let one: Opened;
    if (isPictureName(file.name)) one = { tables: [], pictures: [{ name: file.name, bytes: file.bytes }], notes: [] };
    else if (isZip(file.bytes) && !/\.xls[xm]$/i.test(file.name)) one = openZip(file.name, file.bytes);
    else if (SHEET_FILE.test(file.name)) one = { tables: openSheetFile(file.name, file.bytes), pictures: [], notes: [] };
    else {
      unknown.push(file.name);
      continue;
    }
    if (one.tables.length > 0 && main === '') main = file.name;
    all.tables = all.tables.concat(one.tables);
    all.pictures = all.pictures.concat(one.pictures);
  }
  if (all.tables.length === 0 && all.pictures.length === 0) {
    throw new Error(unknown.length > 0 ? `${unknown[0]} is not a spreadsheet, a JSON file, a picture or a ZIP of them.` : 'There are no rows and no pictures in that file.');
  }
  all.pictures.sort(byName);
  if (unknown.length > 0) all.notes.push(`${unknown.length === 1 ? unknown[0] : `${unknown.length} files`} left out`);
  if (all.tables.length === 0 && before && before.tables.length > 0 && before.tables[0].name !== 'Pictures') {
    const names = all.pictures.map((p) => p.name);
    return { ...before, pictures: before.pictures.filter((p) => names.indexOf(p.name) === -1).concat(all.pictures).sort(byName), notes: before.notes.concat(all.notes) };
  }
  const name = main || (files.length === 1 ? files[0].name : `${all.pictures.length} pictures`);
  return { ref: { kind: 'rows', name }, name, tables: all.tables.length > 0 ? all.tables : [pictureTable(all.pictures)], at: 0, pictures: all.pictures, links: [], notes: all.notes };
}

/** Rows typed or pasted into the panel. Pictures that were dropped earlier stay. */
export function openText(text: string, before: Loaded | null = null): Loaded {
  return { ref: { kind: 'rows', name: 'Pasted rows' }, name: 'Pasted rows', tables: [textTable('Pasted rows', text)], at: 0, pictures: before ? before.pictures : [], links: [], notes: [] };
}

/** How a picture is looked up: its file name without folders, extension or case. */
export function pictureKey(name: string): string {
  return leaf(name.trim().replace(/[?#].*$/, ''))
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '-');
}

/** Finds the picture a cell names: the exact path first, then the file name, then the name without its extension. */
export function pictureFinder(names: ReadonlyArray<string>): (value: string) => string | null {
  const exact: Record<string, string> = {};
  const loose: Record<string, string> = {};
  for (const name of names) {
    exact[name.toLowerCase()] = name;
    if (exact[leaf(name).toLowerCase()] === undefined) exact[leaf(name).toLowerCase()] = name;
    if (loose[pictureKey(name)] === undefined) loose[pictureKey(name)] = name;
  }
  const own = (map: Record<string, string>, key: string): string | null => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null);
  return (value) => {
    // A cell can list several files. The first one that is there is used.
    for (const part of [value].concat(value.split(','))) {
      const v = part.trim().toLowerCase();
      if (v === '') continue;
      const found = own(exact, v) || own(exact, leaf(v)) || own(loose, pictureKey(v));
      if (found) return found;
    }
    return null;
  };
}

// ---- Google Sheets ----

export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const AIRTABLE = 'https://api.airtable.com/v0';

/** The spreadsheet a link points at. Throws a sentence when the link cannot work. */
export function parseSheetsLink(link: string): { id: string; gid: string } {
  const text = link.trim();
  if (/\/spreadsheets\/d\/e\//.test(text)) throw new Error('That is a "publish to web" link. Copy the link from the address bar of the sheet instead.');
  const found = /\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(text);
  const id = found ? found[1] : /^[A-Za-z0-9_-]{20,}$/.test(text) ? text : '';
  if (id === '') throw new Error('That is not a Google Sheets link. It looks like docs.google.com/spreadsheets/d/…');
  const gid = /[#?&]gid=(\d+)/.exec(text);
  return { id, gid: gid ? gid[1] : '' };
}

async function ask(url: string, headers: Record<string, string>, get: Fetch, explain: (status: number, detail: string) => string): Promise<unknown> {
  let res: { ok: boolean; status: number; json(): Promise<unknown> };
  try {
    res = await get(url, { headers });
  } catch (_err) {
    throw new Error('No answer. Check your internet connection and try again.');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch (_err) {
    body = null;
  }
  if (!res.ok) {
    const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
    const detail = typeof error === 'string' ? error : error && typeof error === 'object' ? `${(error as { type?: string }).type || (error as { status?: string }).status || ''} ${(error as { message?: string }).message || ''}` : '';
    throw new Error(explain(res.status, detail));
  }
  return body;
}

function sheetsProblem(status: number, detail: string): string {
  if (/API key (not valid|expired)|API_KEY_INVALID/i.test(detail)) return 'Google does not accept this key. Check it, or make a new one.';
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(detail)) return 'The Google Sheets API is off for this key. Turn it on in the project the key belongs to.';
  if (/blocked/i.test(detail)) return 'This key is restricted and may not read Google Sheets. Allow the Sheets API and requests without a website for it.';
  if (status === 403) return 'This sheet is private. Share it so that anyone with the link can view it.';
  if (status === 404) return 'There is no sheet at that link.';
  if (status === 429) return 'Google is asking to slow down. Wait a minute and try again.';
  return `Google Sheets answered with error ${status}. Try again in a moment.`;
}

const cell = (value: unknown): string => (value === null || value === undefined ? '' : String(value));

/** The rows of one tab, as they are shown in the sheet. */
export async function fetchSheetTab(id: string, tab: string, key: string, get: Fetch): Promise<string[][]> {
  const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'`);
  const body = (await ask(`${SHEETS}/${id}/values/${range}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`, { 'X-Goog-Api-Key': key.trim() }, get, sheetsProblem)) as { values?: unknown[][] };
  const rows = (body.values || []).map((row) => row.map(cell));
  while (rows.length > 0 && rows[0].every((c) => c.trim() === '')) rows.shift();
  return rows.filter((row) => row.some((c) => c.trim() !== ''));
}

/** Open a sheet: its name, its tabs, and the rows of one of them. */
export async function openSheets(from: { id: string; gid?: string; tab?: string }, key: string, get: Fetch): Promise<Loaded> {
  const about = (await ask(`${SHEETS}/${from.id}?fields=properties.title,sheets.properties(sheetId,title,hidden,sheetType)`, { 'X-Goog-Api-Key': key.trim() }, get, sheetsProblem)) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string; hidden?: boolean; sheetType?: string } }>;
  };
  const tabs = (about.sheets || []).map((s) => s.properties || {}).filter((s) => s.title !== undefined && (s.sheetType === undefined || s.sheetType === 'GRID'));
  const open = tabs.filter((s) => !s.hidden);
  const list = open.length > 0 ? open : tabs;
  if (list.length === 0) throw new Error('That spreadsheet has no sheet with rows.');
  let at = 0;
  list.forEach((s, i) => {
    if (from.tab !== undefined ? s.title === from.tab : from.gid !== undefined && from.gid !== '' && String(s.sheetId) === from.gid) at = i;
  });
  const tab = list[at].title as string;
  const name = (about.properties && about.properties.title) || 'Google Sheets';
  const rows = await fetchSheetTab(from.id, tab, key, get);
  return { ref: { kind: 'sheets', id: from.id, tab, name }, name, tables: list.map((s, i) => ({ name: s.title as string, rows: i === at ? rows : null })), at, pictures: [], links: [], notes: [] };
}

// ---- Airtable ----

/** 50 pages of 100. Populate fills at most 500 layers at a time, so this is plenty. */
const MAX_PAGES = 50;
/** Airtable allows five requests a second. */
const PAGE_GAP = 220;

/** The base, table and view in a link from the address bar. */
export function parseAirtableLink(link: string): { base: string; table: string; view: string } {
  const base = /\b(app[A-Za-z0-9]{10,})/.exec(link);
  const table = /\b(tbl[A-Za-z0-9]{10,})/.exec(link);
  const view = /\b(viw[A-Za-z0-9]{10,})/.exec(link);
  if (!base) throw new Error(/\/shr[A-Za-z0-9]+/.test(link) ? 'That is a share link. Open the base and copy the link from the address bar instead.' : 'That is not a link to an Airtable base. It looks like airtable.com/app…/tbl…');
  if (!table) throw new Error('That link opens the base but no table. Click the table first, then copy the link.');
  return { base: base[1], table: table[1], view: view ? view[1] : '' };
}

function airtableProblem(status: number, detail: string): string {
  if (status === 401) return 'Airtable does not accept this token. Check it, or make a new one.';
  if (status === 403) return 'This token may not read that base. Give it the data.records:read scope and access to the base.';
  if (status === 404) return 'Airtable cannot find that table. Check the link, and that the token has access to the base.';
  if (status === 422 && /view/i.test(detail)) return 'That view is not there any more. Copy a new link.';
  if (status === 429) return 'Airtable is asking to slow down. Wait half a minute and try again.';
  return `Airtable answered with error ${status}. Try again in a moment.`;
}

interface Attachment {
  url: string;
  filename: string;
}
const isAttachment = (v: unknown): v is Attachment => typeof v === 'object' && v !== null && typeof (v as Attachment).url === 'string' && typeof (v as Attachment).filename === 'string';

/** One Airtable cell as text. Attachments give their file names, people give their name. */
function airtableCell(value: unknown): string {
  if (Array.isArray(value)) return value.map(airtableCell).filter((v) => v !== '').join(', ');
  if (isAttachment(value)) return value.filename;
  if (typeof value === 'object' && value !== null) {
    const o = value as Record<string, unknown>;
    return cell(o.name !== undefined ? o.name : o.label !== undefined ? o.label : o.text !== undefined ? o.text : o.email !== undefined ? o.email : o.value);
  }
  return cell(value);
}

/** Every record as rows. Exported for the tests. */
export function airtableRows(records: ReadonlyArray<{ id: string; fields: Record<string, unknown> }>): { rows: string[][]; ids: string[]; links: Array<{ name: string; url: string }> } {
  const headers: string[] = [];
  const seen: Record<string, boolean> = {};
  // A ticked box is true and an empty one is left out of the answer, so a column of nothing but true gets its false back.
  const ticks: Record<string, boolean> = {};
  const links: Array<{ name: string; url: string }> = [];
  for (const rec of records) {
    for (const key of Object.keys(rec.fields)) {
      const value = rec.fields[key];
      if (!Object.prototype.hasOwnProperty.call(seen, key)) {
        seen[key] = true;
        ticks[key] = true;
        headers.push(key);
      }
      if (value !== true) ticks[key] = false;
      if (Array.isArray(value)) for (const v of value) if (isAttachment(v) && isPictureName(v.filename)) links.push({ name: v.filename, url: v.url });
    }
  }
  const rows = records.map((rec) => headers.map((h) => (rec.fields[h] === undefined ? (ticks[h] ? 'false' : '') : airtableCell(rec.fields[h]))));
  return { rows: [headers].concat(rows), ids: records.map((r) => r.id), links };
}

export async function openAirtable(
  from: { base: string; table: string; view: string; name?: string },
  token: string,
  get: Fetch,
  onPage: (rows: number) => void = () => undefined,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<Loaded> {
  const records: Array<{ id: string; fields: Record<string, unknown> }> = [];
  let offset = '';
  let pages = 0;
  do {
    if (pages > 0) await wait(PAGE_GAP);
    const query = [`pageSize=100`].concat(from.view ? [`view=${encodeURIComponent(from.view)}`] : [], offset ? [`offset=${encodeURIComponent(offset)}`] : []).join('&');
    const body = (await ask(`${AIRTABLE}/${encodeURIComponent(from.base)}/${encodeURIComponent(from.table)}?${query}`, { Authorization: `Bearer ${token.trim()}` }, get, airtableProblem)) as {
      records?: Array<{ id: string; fields: Record<string, unknown> }>;
      offset?: string;
    };
    for (const rec of body.records || []) records.push(rec);
    offset = body.offset || '';
    pages++;
    onPage(records.length);
  } while (offset !== '' && pages < MAX_PAGES);
  if (records.length === 0) throw new Error('That table has no records.');
  const made = airtableRows(records);
  if (made.rows[0].length === 0) throw new Error('The records in that table are all empty.');
  const name = from.name || 'Airtable';
  return {
    ref: { kind: 'airtable', base: from.base, table: from.table, view: from.view, name },
    name,
    tables: [{ name, rows: made.rows, ids: made.ids }],
    at: 0,
    pictures: [],
    links: made.links,
    notes: offset !== '' ? [`Only the first ${records.length} records were read`] : [],
  };
}

/** The table in use as records, with the row ids that go with it. */
export function currentRows(loaded: Loaded): { rows: string[][]; ids?: string[] } {
  const table = loaded.tables[loaded.at];
  return { rows: (table && table.rows) || [], ids: table ? table.ids : undefined };
}

/**
 * Fetch pictures that sit on the service's own file host. When the first one is refused the rest are not tried:
 * a host that is not on the plugin's list refuses them all.
 */
export async function fetchLinks(links: ReadonlyArray<{ name: string; url: string }>, get: (url: string) => Promise<Uint8Array>): Promise<{ pictures: RawPicture[]; skipped: number }> {
  const out: { pictures: RawPicture[]; skipped: number } = { pictures: [], skipped: 0 };
  for (let i = 0; i < links.length; i++) {
    try {
      out.pictures.push({ name: links[i].name, bytes: await get(links[i].url) });
    } catch (_err) {
      if (out.pictures.length === 0) return { pictures: [], skipped: links.length };
      out.skipped++;
    }
  }
  return out;
}
