// A saved export: which frames, in what order, made into what, and what the last run gave. Saved exports are kept in
// the Figma file, so everyone who opens it with this plugin can run the same ones.
import { sortPages, type PageOrder } from './order';
import type { Scope } from './scope';
import type { LayerInfo } from './types';

export type SavedTool = 'combine' | 'shots' | 'resize' | 'batch';
export const SAVED_TOOLS: ReadonlyArray<SavedTool> = ['combine', 'shots', 'resize', 'batch'];

export interface LastRun {
  /** Milliseconds since 1970. */
  at: number;
  files: number;
  size: number;
}

/** A layer as it was when the export was last saved or run, so the next run can tell what changed and name what is gone. */
export type Seen = [id: string, width: number, height: number, name: string];

export const seenOf = (layers: ReadonlyArray<LayerInfo>): Seen[] => layers.map((l): Seen => [l.id, l.width, l.height, l.name]);

export interface SavedExport {
  id: string;
  name: string;
  scope: Scope;
  order: PageOrder;
  /** Ids in the order a person dragged them into. Frames that are not in it come after, sorted by `order`. */
  arranged: string[];
  /** Frames the rule finds that are left out on purpose. */
  skip: string[];
  tool: SavedTool;
  /** The tool's settings. Each tool fills in what is missing, so older saved exports keep working. */
  options: Record<string, unknown>;
  runs: number;
  lastRun: LastRun | null;
  /** Empty when it is not known. */
  seen: Seen[];
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);

function readScope(value: unknown): Scope | null {
  if (!isObject(value)) return null;
  const match = typeof value.match === 'string' ? value.match : '';
  const name = typeof value.name === 'string' ? value.name : '';
  if (value.kind === 'picked' && Array.isArray(value.ids)) return { kind: 'picked', ids: ids(value.ids) };
  if (value.kind === 'page' && typeof value.id === 'string') return { kind: 'page', id: value.id, name, match };
  if (value.kind === 'section' && typeof value.id === 'string') return { kind: 'section', id: value.id, name, match };
  if (value.kind === 'file') return { kind: 'file', match };
  return null;
}

const isSeen = (value: unknown): value is Seen => Array.isArray(value) && typeof value[0] === 'string' && typeof value[1] === 'number' && typeof value[2] === 'number' && typeof value[3] === 'string';

/** Reads one saved export as the file holds it. null when it cannot be understood, so one bad entry never breaks the list. */
export function readSaved(text: string): SavedExport | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (_err) {
    return null;
  }
  if (!isObject(raw) || typeof raw.id !== 'string' || SAVED_TOOLS.indexOf(raw.tool as SavedTool) === -1) return null;
  const scope = readScope(raw.scope);
  if (!scope) return null;
  const last = raw.lastRun;
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : 'Export',
    scope,
    order: raw.order === 'name' ? 'name' : 'canvas',
    arranged: ids(raw.arranged),
    skip: ids(raw.skip),
    tool: raw.tool as SavedTool,
    options: isObject(raw.options) ? raw.options : {},
    runs: typeof raw.runs === 'number' ? raw.runs : 0,
    lastRun: isObject(last) && typeof last.at === 'number' && typeof last.files === 'number' && typeof last.size === 'number' ? { at: last.at, files: last.files, size: last.size } : null,
    seen: Array.isArray(raw.seen) ? raw.seen.filter(isSeen) : [],
  };
}

/** Bytes of a text in UTF-8, which is what Figma counts. The sandbox has no TextEncoder. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Both halves of a surrogate pair count 2, together the 4 bytes of the character.
    bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xd800 && code < 0xe000) ? 2 : 3;
  }
  return bytes;
}

/** Figma allows 100 kB for one entry, its key included. */
export const SAVED_LIMIT = 95000;

/** One saved export as text. What it remembers of the last run goes first when it is too long, and null means it cannot fit. */
export function writeSaved(entry: SavedExport): string | null {
  const short = entry.seen.map(([id, width, height, name]): Seen => [id, width, height, name.slice(0, 24)]);
  for (const seen of [entry.seen, short, []]) {
    const text = JSON.stringify({ ...entry, seen });
    if (utf8Length(text) <= SAVED_LIMIT) return text;
  }
  return null;
}

/** The frames of a set in the order they are exported, without the ones left out. */
export function framesOf<T extends LayerInfo>(layers: ReadonlyArray<T>, entry: Pick<SavedExport, 'order' | 'arranged' | 'skip'>): T[] {
  return byIds(sortPages(layers, entry.order), entry.arranged).filter((layer) => entry.skip.indexOf(layer.id) === -1);
}

/** Items in the order of a saved id list. Items the list does not know keep their own order at the end. */
export function byIds<T extends { id: string }>(items: ReadonlyArray<T>, order: ReadonlyArray<string>): T[] {
  const rank = new Map(order.map((id, i): [string, number] => [id, i]));
  const known = items.filter((item) => rank.has(item.id)).sort((a, b) => (rank.get(a.id) as number) - (rank.get(b.id) as number));
  return known.concat(items.filter((item) => !rank.has(item.id)));
}

export interface Since {
  /** Frames the last run did not have. */
  added: number;
  /** Names of the frames it had that are deleted, hidden or outside the rule now. */
  gone: string[];
  resized: number;
}

/** What changed in the set of frames since the export was last saved or run. */
export function sinceLastRun(layers: ReadonlyArray<LayerInfo>, seen: ReadonlyArray<Seen>): Since {
  if (seen.length === 0) return { added: 0, gone: [], resized: 0 };
  const before = new Map(seen.map(([id, width, height, name]) => [id, { width, height, name }]));
  let added = 0;
  let resized = 0;
  for (const layer of layers) {
    const old = before.get(layer.id);
    if (!old) added++;
    else if (Math.abs(old.width - layer.width) > 0.5 || Math.abs(old.height - layer.height) > 0.5) resized++;
    before.delete(layer.id);
  }
  return { added, gone: Array.from(before.values()).map((old) => old.name), resized };
}

/** "2 new, 1 gone, 1 resized", or ''. */
export function sinceText(since: Since): string {
  const parts: string[] = [];
  if (since.added > 0) parts.push(`${since.added} new`);
  if (since.gone.length > 0) parts.push(`${since.gone.length} gone`);
  if (since.resized > 0) parts.push(`${since.resized} resized`);
  return parts.join(', ');
}

/** Picked frames the next run cannot export because they are deleted or hidden, by name where it is known. */
export function lostFrames(entry: SavedExport, layers: ReadonlyArray<LayerInfo>): string[] {
  if (entry.scope.kind !== 'picked') return [];
  const names = new Map(entry.seen.map(([id, , , name]) => [id, name]));
  return entry.scope.ids.filter((id) => entry.skip.indexOf(id) === -1 && !layers.some((l) => l.id === id)).map((id) => names.get(id) || 'A frame without a known name');
}

/** Cover, Prices and 3 more */
export function nameList(names: ReadonlyArray<string>, most = 4): string {
  if (names.length <= 1) return names.join('');
  const shown = names.slice(0, names.length > most ? most - 1 : names.length);
  const rest = names.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} and ${rest} more` : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/** What a result says about frames that were asked for and are gone. */
export const lostNote = (names: ReadonlyArray<string>): string => `Not in it, because deleted or hidden: ${nameList(names, 8)}.`;

/** What a run changes about a saved export. */
export interface Ran {
  id: string;
  lastRun: LastRun;
  /** The frames it exported. */
  seen: Seen[];
  /** Picked frames that no longer exist. */
  missing: string[];
}

/** The export as it is after a run: the run counted, and picked frames that no longer exist taken off its list. */
export function afterRun(entry: SavedExport, ran: Ran): SavedExport {
  const { lastRun, seen, missing } = ran;
  const still = (id: string) => missing.indexOf(id) === -1;
  const scope: Scope = entry.scope.kind === 'picked' ? { kind: 'picked', ids: entry.scope.ids.filter(still) } : entry.scope;
  return { ...entry, scope, arranged: entry.arranged.filter(still), runs: entry.runs + 1, lastRun, seen };
}

/** "just now", "3 hours ago", "yesterday", "12 Dec", "12 Dec 2025". */
export function whenText(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  if (hours < 48) return 'yesterday';
  const then = new Date(at);
  const day = `${then.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][then.getMonth()]}`;
  return then.getFullYear() === new Date(now).getFullYear() ? day : `${day} ${then.getFullYear()}`;
}

/** A name for a new saved export that is not taken: "Proposal", "Proposal 2". */
export function freeName(wanted: string, taken: ReadonlyArray<string>): string {
  const base = wanted.trim() || 'Export';
  const used = taken.map((name) => name.trim().toLowerCase());
  if (used.indexOf(base.toLowerCase()) === -1) return base;
  for (let n = 2; ; n++) if (used.indexOf(`${base} ${n}`.toLowerCase()) === -1) return `${base} ${n}`;
}
