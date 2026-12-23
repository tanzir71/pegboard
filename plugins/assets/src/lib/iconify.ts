// The Iconify API as this suite uses it: which sets are allowed, URL builders and response parsing.
// Pure functions only. The UI does the fetching (see net/iconify.ts).
import { hexToRgb, rgbToHex } from '@ofp/shared';

export const ICONIFY_HOST = 'https://api.iconify.design';

export interface IconSet {
  prefix: string;
  name: string;
  /** Licence as people read it: "Apache 2.0". */
  licence: string;
  /** The SPDX id the service is expected to report for this set. */
  spdx: string;
  /** True when the icons carry their own colours, so no colour is applied on insert. */
  palette: boolean;
}

/** Icon sets under licences that ask for nothing in the finished design. Nothing outside this list is searched. */
export const ICON_SETS: ReadonlyArray<IconSet> = [
  { prefix: 'lucide', name: 'Lucide', licence: 'ISC', spdx: 'ISC', palette: false },
  { prefix: 'material-symbols', name: 'Material Symbols', licence: 'Apache 2.0', spdx: 'Apache-2.0', palette: false },
  { prefix: 'ph', name: 'Phosphor', licence: 'MIT', spdx: 'MIT', palette: false },
  { prefix: 'tabler', name: 'Tabler', licence: 'MIT', spdx: 'MIT', palette: false },
  { prefix: 'heroicons', name: 'Heroicons', licence: 'MIT', spdx: 'MIT', palette: false },
  { prefix: 'mdi', name: 'Material Design Icons', licence: 'Apache 2.0', spdx: 'Apache-2.0', palette: false },
  { prefix: 'carbon', name: 'Carbon', licence: 'Apache 2.0', spdx: 'Apache-2.0', palette: false },
  { prefix: 'ri', name: 'Remix', licence: 'Apache 2.0', spdx: 'Apache-2.0', palette: false },
  { prefix: 'bi', name: 'Bootstrap', licence: 'MIT', spdx: 'MIT', palette: false },
  { prefix: 'feather', name: 'Feather', licence: 'MIT', spdx: 'MIT', palette: false },
];

export const FLAG_SETS: ReadonlyArray<IconSet> = [
  { prefix: 'flag', name: 'Flag Icons', licence: 'MIT', spdx: 'MIT', palette: true },
  { prefix: 'circle-flags', name: 'Circle Flags', licence: 'MIT', spdx: 'MIT', palette: true },
];

export const BRAND_SETS: ReadonlyArray<IconSet> = [
  { prefix: 'simple-icons', name: 'Simple Icons', licence: 'CC0 1.0', spdx: 'CC0-1.0', palette: false },
  { prefix: 'logos', name: 'SVG Logos', licence: 'CC0 1.0', spdx: 'CC0-1.0', palette: true },
];

/** Licences that need no credit line in a design that uses the icons. */
const OPEN_SPDX = ['ISC', 'MIT', 'Apache-2.0', 'CC0-1.0'];

// Iconify's own rule for prefixes and icon names: lower-case words joined by single hyphens.
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The smallest and largest page the search endpoint accepts. */
export const MIN_LIMIT = 32;
export const MAX_LIMIT = 999;

export interface IconRef {
  /** "lucide:arrow-up-right" */
  id: string;
  prefix: string;
  name: string;
}

export function parseIconId(id: string): IconRef | null {
  const at = id.indexOf(':');
  if (at <= 0) return null;
  const prefix = id.slice(0, at);
  const name = id.slice(at + 1);
  if (!NAME.test(prefix) || !NAME.test(name)) return null;
  return { id, prefix, name };
}

export function findSet(sets: ReadonlyArray<IconSet>, prefix: string): IconSet | null {
  for (const set of sets) if (set.prefix === prefix) return set;
  return null;
}

/** Keeps only the prefixes that are on the given allowlist, in allowlist order and without repeats. */
export function allowedPrefixes(prefixes: ReadonlyArray<string>, sets: ReadonlyArray<IconSet>): string[] {
  return sets.filter((set) => prefixes.indexOf(set.prefix) !== -1).map((set) => set.prefix);
}

function clampLimit(limit: number): number {
  if (!isFinite(limit)) return MIN_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.round(limit)));
}

/** GET /search. Returns null when there is nothing to ask: an empty query or no usable prefix. */
export function searchUrl(query: string, prefixes: ReadonlyArray<string>, limit = 48): string | null {
  const q = query.trim().replace(/\s+/g, ' ');
  const safe = prefixes.filter((p) => NAME.test(p));
  if (q === '' || safe.length === 0) return null;
  return `${ICONIFY_HOST}/search?query=${encodeURIComponent(q)}&limit=${clampLimit(limit)}&prefixes=${safe.join(',')}`;
}

export interface SvgOptions {
  /** Height in px. The service scales the width to match. */
  height?: number;
  /** A hex colour that replaces currentColor. Leave out to keep currentColor or the icon's own colours. */
  color?: string;
}

/** GET /<prefix>/<name>.svg. Returns null when the id is not a valid icon name. */
export function iconSvgUrl(id: string, options: SvgOptions = {}): string | null {
  const ref = parseIconId(id);
  if (!ref) return null;
  const query: string[] = [];
  if (options.height !== undefined && isFinite(options.height) && options.height > 0) {
    query.push(`height=${Math.round(options.height)}`);
  }
  const rgb = options.color ? hexToRgb(options.color) : null;
  if (rgb) query.push(`color=${encodeURIComponent(rgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b }).toLowerCase())}`);
  return `${ICONIFY_HOST}/${ref.prefix}/${ref.name}.svg${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

/** GET /collections. Returns null when no prefix is usable. */
export function collectionsUrl(prefixes: ReadonlyArray<string>): string | null {
  const safe = prefixes.filter((p) => NAME.test(p));
  if (safe.length === 0) return null;
  return `${ICONIFY_HOST}/collections?prefixes=${safe.join(',')}`;
}

export interface SearchResult {
  icons: IconRef[];
  total: number;
  /** True when the service filled the whole page, so asking for more may find more. */
  more: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads a /search answer. Icons from sets outside `allowed` are dropped even if the service returns them,
 * so the allowlist holds whatever the answer says.
 */
export function parseSearch(json: unknown, allowed: ReadonlyArray<string>): SearchResult {
  if (!isRecord(json) || !Array.isArray(json.icons)) throw new Error('The icon service sent an answer this plugin cannot read.');
  const seen = new Set<string>();
  const icons: IconRef[] = [];
  for (const raw of json.icons) {
    if (typeof raw !== 'string' || seen.has(raw)) continue;
    const ref = parseIconId(raw);
    if (!ref || allowed.indexOf(ref.prefix) === -1) continue;
    seen.add(raw);
    icons.push(ref);
  }
  const total = typeof json.total === 'number' ? json.total : json.icons.length;
  const limit = typeof json.limit === 'number' ? json.limit : 0;
  return { icons, total, more: limit > 0 && total >= limit };
}

export interface CollectionInfo {
  prefix: string;
  name: string;
  total: number;
  /** Licence title as the service reports it today. */
  licence: string;
  spdx: string;
  licenceUrl: string;
  author: string;
  palette: boolean;
}

/** Reads a /collections answer into one record per allowed prefix. Unknown or malformed entries are left out. */
export function parseCollections(json: unknown, allowed: ReadonlyArray<string>): Record<string, CollectionInfo> {
  if (!isRecord(json)) throw new Error('The icon service sent an answer this plugin cannot read.');
  const out: Record<string, CollectionInfo> = {};
  for (const prefix of allowed) {
    const entry = json[prefix];
    if (!isRecord(entry) || typeof entry.name !== 'string') continue;
    const licence = isRecord(entry.license) ? entry.license : {};
    const author = isRecord(entry.author) ? entry.author : {};
    out[prefix] = {
      prefix,
      name: entry.name,
      total: typeof entry.total === 'number' ? entry.total : 0,
      licence: typeof licence.title === 'string' ? licence.title : '',
      spdx: typeof licence.spdx === 'string' ? licence.spdx : '',
      licenceUrl: typeof licence.url === 'string' ? licence.url : '',
      author: typeof author.name === 'string' ? author.name : '',
      palette: entry.palette === true,
    };
  }
  return out;
}

export function isOpenLicence(spdx: string): boolean {
  return OPEN_SPDX.indexOf(spdx) !== -1;
}

/** True when the service now reports a different licence from the one this plugin lists for the set. */
export function licenceChanged(set: IconSet, live?: CollectionInfo | null): boolean {
  return !!live && live.spdx !== '' && live.spdx !== set.spdx;
}

/** "Lucide · ISC licence". Uses the live licence title when it differs from the expected one. */
export function licenceLabel(set: IconSet, live?: CollectionInfo | null): string {
  const licence = licenceChanged(set, live) && live ? live.licence || live.spdx : set.licence;
  return `${set.name} · ${licence} licence`;
}

export function creditNote(set: IconSet, live?: CollectionInfo | null): string {
  if (licenceChanged(set, live) && live) return isOpenLicence(live.spdx) ? 'No credit needed' : 'Check the licence';
  return 'No credit needed';
}

/** "10 open sets · ISC, Apache 2.0 and MIT", for when no single set is in focus. */
export function describeSets(sets: ReadonlyArray<IconSet>): string {
  const licences: string[] = [];
  for (const set of sets) if (licences.indexOf(set.licence) === -1) licences.push(set.licence);
  const list = licences.length > 1 ? `${licences.slice(0, -1).join(', ')} and ${licences[licences.length - 1]}` : licences[0] || '';
  return `${sets.length} open ${sets.length === 1 ? 'set' : 'sets'} · ${list}`;
}

/** "arrow-up-right" -> "Arrow up right", for tooltips. */
export function iconTitle(name: string): string {
  const text = name.replace(/-/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "2204" -> "2,204" without relying on the runtime's locale data. */
export function groupThousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The colour one-colour icons are inserted in until the person picks another. Canvas content, not a UI colour. */
export const DEFAULT_ICON_COLOR = '#000000';
