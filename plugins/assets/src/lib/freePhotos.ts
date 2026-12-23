// Free photos: the search addresses of the two sources, their answers turned into one kind of record, the credit line, and
// what is remembered on this computer (answers already paid for, and how many searches were made today).

export type PhotoSource = 'openverse' | 'pexels';
export type Orientation = 'any' | 'wide' | 'tall' | 'square';

export interface FreePhoto {
  id: string;
  source: PhotoSource;
  title: string;
  /** Empty when the source does not name anyone. */
  creator: string;
  /** The site the photo comes from, as people know it. */
  site: string;
  license: string;
  /** The photo's own page. */
  page: string;
  /** The listed size. Openverse often serves a smaller file than this. */
  width: number;
  height: number;
  /** Address of the picture, without a size. Only Pexels needs it: Openverse pictures are found by id. */
  file: string;
}

export interface PhotoQuery {
  source: PhotoSource;
  text: string;
  orientation: Orientation;
  /** Pexels only: a colour name, or '' for any. */
  colour: string;
}

export interface PhotoAnswer {
  photos: FreePhoto[];
  total: number;
  /** True when there is another page. */
  more: boolean;
}

export const ORIENTATIONS: ReadonlyArray<{ id: Orientation; label: string }> = [
  { id: 'any', label: 'Any shape' },
  { id: 'wide', label: 'Landscape' },
  { id: 'tall', label: 'Portrait' },
  { id: 'square', label: 'Square' },
];

/** The colour names Pexels understands. */
export const COLOURS: ReadonlyArray<string> = ['red', 'orange', 'yellow', 'green', 'turquoise', 'blue', 'violet', 'pink', 'brown', 'black', 'gray', 'white'];

export const OPENVERSE = 'https://api.openverse.org/v1/images/';
const PEXELS = 'https://api.pexels.com/v1/search';
const PEXELS_FILES = 'https://images.pexels.com/';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Results in one answer. Openverse gives no more than 20 without an account. */
export const PAGE_SIZE = 20;
/** Searches Openverse allows in a day without an account. */
export const DAY_LIMIT = 10;
const DAY = 86400000;

export const cleanQuery = (text: string) => text.trim().replace(/\s+/g, ' ').slice(0, 200);

export function searchUrl(q: PhotoQuery, page: number): string {
  const text = encodeURIComponent(cleanQuery(q.text));
  if (q.source === 'openverse') {
    const shape = q.orientation === 'any' ? '' : `&aspect_ratio=${q.orientation}`;
    return `${OPENVERSE}?q=${text}&license=cc0,pdm&category=photograph${shape}&page_size=${PAGE_SIZE}&page=${page}`;
  }
  const shapes = { any: '', wide: '&orientation=landscape', tall: '&orientation=portrait', square: '&orientation=square' };
  const colour = COLOURS.indexOf(q.colour) !== -1 ? `&color=${q.colour}` : '';
  return `${PEXELS}?query=${text}${shapes[q.orientation]}${colour}&per_page=${PAGE_SIZE}&page=${page}`;
}

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '');
const side = (v: unknown) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v) : 0);
const link = (v: unknown) => (typeof v === 'string' && /^https?:\/\//.test(v) ? v : '');

/** How the sites behind Openverse write their own names. Others are shown as they come, with a capital. */
const SITES: Record<string, string> = {
  stocksnap: 'StockSnap',
  flickr: 'Flickr',
  rawpixel: 'rawpixel',
  wikimedia: 'Wikimedia Commons',
  nasa: 'NASA',
  smithsonian_american_art_museum: 'Smithsonian American Art Museum',
  met: 'The Met',
};

const siteName = (id: string) => SITES[id] || (id ? id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ') : 'Openverse');

/** "File:Lake view.jpg" is a file name, not a title. */
const cleanTitle = (v: unknown) => text(v).replace(/^File:/i, '').replace(/\.(jpe?g|png|tiff?|webp|gif)$/i, '').slice(0, 120) || 'Untitled photo';

/** One Openverse result, or null when it cannot be shown or is not free of rights. */
export function openversePhoto(raw: unknown): FreePhoto | null {
  if (!isRaw(raw) || typeof raw.id !== 'string' || !UUID.test(raw.id)) return null;
  // Only these two are asked for. Anything else in the answer needs terms this tool does not handle.
  const license = raw.license === 'cc0' ? 'CC0' : raw.license === 'pdm' ? 'Public domain' : '';
  if (!license) return null;
  return {
    id: raw.id,
    source: 'openverse',
    title: cleanTitle(raw.title),
    creator: text(raw.creator),
    site: siteName(text(raw.source) || text(raw.provider)),
    license,
    page: link(raw.foreign_landing_url),
    width: side(raw.width) || 4,
    height: side(raw.height) || 3,
    file: '',
  };
}

export function pexelsPhoto(raw: unknown): FreePhoto | null {
  if (!isRaw(raw) || typeof raw.id !== 'number' || !isRaw(raw.src)) return null;
  const file = typeof raw.src.original === 'string' ? raw.src.original.split('?')[0] : '';
  // Pictures are only ever loaded from the one host the manifest names.
  if (file.indexOf(PEXELS_FILES) !== 0) return null;
  return {
    id: String(raw.id),
    source: 'pexels',
    title: cleanTitle(raw.alt),
    creator: text(raw.photographer),
    site: 'Pexels',
    license: 'Pexels licence',
    page: link(raw.url),
    width: side(raw.width) || 4,
    height: side(raw.height) || 3,
    file,
  };
}

/** Reads an answer. Null when it is not one. */
export function readAnswer(source: PhotoSource, raw: unknown): PhotoAnswer | null {
  if (!isRaw(raw)) return null;
  const list = source === 'openverse' ? raw.results : raw.photos;
  if (!Array.isArray(list)) return null;
  const read = source === 'openverse' ? openversePhoto : pexelsPhoto;
  const photos: FreePhoto[] = [];
  for (const one of list) {
    const photo = read(one);
    if (photo && !photos.some((p) => p.id === photo.id)) photos.push(photo);
  }
  const more = source === 'openverse' ? side(raw.page) < side(raw.page_count) : typeof raw.next_page === 'string';
  return { photos, total: side(source === 'openverse' ? raw.result_count : raw.total_results), more };
}

export function thumbUrl(p: FreePhoto): string {
  return p.source === 'openverse' ? `${OPENVERSE}${p.id}/thumb/` : `${p.file}?auto=compress&cs=tinysrgb&h=350`;
}

/** Address of a picture at least `width` pixels wide, or as large as the source has it. */
export function pictureUrl(p: FreePhoto, width: number): string {
  if (p.source === 'openverse') return `${OPENVERSE}${p.id}/thumb/?full_size=true&compressed=false`;
  return `${p.file}?auto=compress&cs=tinysrgb&w=${Math.min(p.width, Math.ceil(width))}`;
}

/** Pixels a picture needs to cover a layer sharply on a 2x screen, with some room to scale it up. Figma takes 4096 a side. */
export function neededSize(photo: { width: number; height: number }, layer: { width: number; height: number }): { width: number; height: number } {
  const cover = Math.max((layer.width * 2) / photo.width, (layer.height * 2) / photo.height);
  const room = 1920 / Math.max(photo.width, photo.height);
  const k = Math.min(Math.max(cover, room), 4096 / Math.max(photo.width, photo.height));
  return { width: Math.max(1, Math.round(photo.width * k)), height: Math.max(1, Math.round(photo.height * k)) };
}

/** True when a picture has to be scaled up to cover the layer, so it will look soft. */
export function isSmall(picture: { width: number; height: number }, layer: { width: number; height: number }): boolean {
  return Math.max(layer.width / picture.width, layer.height / picture.height) > 1.02;
}

/** The size a photo gets as a new layer. */
export function placedSize(p: { width: number; height: number }, longest = 640): { width: number; height: number } {
  const k = longest / Math.max(p.width, p.height);
  return { width: Math.max(1, Math.round(p.width * k)), height: Math.max(1, Math.round(p.height * k)) };
}

type Named = Pick<FreePhoto, 'title' | 'creator' | 'site' | 'license'>;

/** "Photo: Nadia Berg, StockSnap, CC0" */
export const creditLine = (p: Named) => `Photo: ${p.creator ? `${p.creator}, ` : ''}${p.site}, ${p.license}`;
/** "Mountain Lake by Nadia Berg (StockSnap, CC0)" */
export const creditName = (p: Named) => `${p.title}${p.creator ? ` by ${p.creator}` : ''} (${p.site}, ${p.license})`;

/** An answer kept on this computer. */
export interface Kept {
  key: string;
  at: number;
  text: string;
  answer: PhotoAnswer;
}

const KEEP = 30;
const KEEP_FOR = 14 * DAY;

export function answerKey(q: PhotoQuery, page: number): string {
  return [q.source, cleanQuery(q.text).toLowerCase(), q.orientation, q.source === 'pexels' ? q.colour : '', page].join('|');
}

export function findAnswer(kept: ReadonlyArray<Kept>, key: string, now: number): PhotoAnswer | null {
  for (const k of kept) if (k.key === key && now - k.at < KEEP_FOR) return k.answer;
  return null;
}

export function keepAnswer(kept: ReadonlyArray<Kept>, key: string, words: string, answer: PhotoAnswer, now: number): Kept[] {
  const rest = kept.filter((k) => k.key !== key && now - k.at < KEEP_FOR);
  return [{ key, at: now, text: cleanQuery(words), answer }].concat(rest).slice(0, KEEP);
}

/** What was searched lately in a source, newest first, each once. Opening one again costs nothing. */
export function recentWords(kept: ReadonlyArray<Kept>, source: PhotoSource, now: number, count = 6): string[] {
  const out: string[] = [];
  for (const k of kept) {
    if (k.key.indexOf(`${source}|`) !== 0 || now - k.at >= KEEP_FOR) continue;
    if (!out.some((w) => w.toLowerCase() === k.text.toLowerCase())) out.push(k.text);
  }
  return out.slice(0, count);
}

/** Times of the Openverse searches made in the last day. */
export const lastDay = (times: ReadonlyArray<number>, now: number) => times.filter((t) => now - t < DAY && t <= now);

/** A key, so that it can be told from another one but not read. */
export const maskKey = (key: string) => `Key ending in ${key.slice(-4)}`;
