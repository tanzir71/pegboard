// Montro, the icon library the Icons panel opens on: its index, its drawings and how a drawing becomes an SVG.
// https://github.com/tanzir71/montro (MIT). Pure functions only. The UI does the fetching (see net/montro.ts).

export const MONTRO_BASE = 'https://tanzir71.github.io/montro/lib';

export type MontroStyle = 'line' | 'duotone' | 'twotone' | 'bulk' | 'solid';
export type MontroCorners = 'rounded' | 'standard' | 'sharp';

export interface MontroLook {
  style: MontroStyle;
  corners: MontroCorners;
}

export const MONTRO_STYLES: ReadonlyArray<{ value: MontroStyle; label: string }> = [
  { value: 'line', label: 'Line' },
  { value: 'duotone', label: 'Duotone' },
  { value: 'twotone', label: 'Two tone' },
  { value: 'bulk', label: 'Bulk' },
  { value: 'solid', label: 'Solid' },
];

export const MONTRO_CORNERS: ReadonlyArray<{ value: MontroCorners; label: string }> = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'standard', label: 'Standard' },
  { value: 'sharp', label: 'Sharp' },
];

export const MONTRO_STROKE = 1.5;

/** Bulk and solid icons are filled shapes, so a stroke width would change nothing. */
export const styleHasStroke = (style: MontroStyle): boolean => style !== 'bulk' && style !== 'solid';

export interface MontroCategory {
  id: string;
  title: string;
  /** Drawn one by one. */
  drawn: string[];
  /** Made from a drawn icon and a badge or a frame: "file-check", "bell-circle". */
  made: string[];
}

export interface MontroIndex {
  categories: MontroCategory[];
  /** Which file of drawings holds an icon. */
  file: Map<string, string>;
  /** Icons in all. */
  total: number;
}

// Language versions end in a language code after an underscore: "bold_ar".
const NAME = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string' && NAME.test(n)) : []);
const UNREADABLE = 'Montro sent an answer this plugin cannot read.';

export function parseMontroIndex(json: unknown): MontroIndex {
  if (!isRecord(json) || !Array.isArray(json.cats)) throw new Error(UNREADABLE);
  const categories: MontroCategory[] = [];
  const file = new Map<string, string>();
  for (const cat of json.cats) {
    if (!isRecord(cat) || typeof cat.id !== 'string' || !NAME.test(cat.id) || typeof cat.title !== 'string') continue;
    const entry = { id: cat.id, title: cat.title, drawn: names(cat.drawn), made: names(cat.made) };
    for (const name of entry.drawn) file.set(name, entry.id);
    for (const name of entry.made) file.set(name, `${entry.id}.more`);
    if (entry.drawn.length + entry.made.length > 0) categories.push(entry);
  }
  if (file.size === 0) throw new Error(UNREADABLE);
  return { categories, file, total: file.size };
}

export const montroFileUrl = (look: MontroLook, file: string): string => `${MONTRO_BASE}/i/${look.corners}/${look.style}/${file}.json`;

/** One part of an icon: a stroke ("s") or a filled shape ("f"), its opacity, and its path. */
export type MontroPart = readonly ['s' | 'f', number, string];

// Path commands and numbers only. What passes can sit in an attribute without escaping.
const PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s.,+\-eE]+$/;

/** A file of drawings: icon name to parts. An entry that is not a clean drawing is left out. */
export function readDrawings(json: unknown): Record<string, MontroPart[]> {
  if (!isRecord(json)) throw new Error(UNREADABLE);
  const out: Record<string, MontroPart[]> = {};
  for (const name of Object.keys(json)) {
    const entry = json[name];
    const layers = Array.isArray(entry) ? entry[1] : null;
    if (!NAME.test(name) || !Array.isArray(layers) || layers.length === 0) continue;
    const parts: MontroPart[] = [];
    for (const layer of layers) {
      if (!Array.isArray(layer)) break;
      const [kind, opacity, d] = layer as unknown[];
      if ((kind !== 's' && kind !== 'f') || typeof opacity !== 'number' || !(opacity > 0 && opacity <= 1) || typeof d !== 'string' || !PATH.test(d)) break;
      parts.push([kind, opacity, d]);
    }
    if (parts.length === layers.length) out[name] = parts;
  }
  return out;
}

export interface MontroSvgOptions {
  corners: MontroCorners;
  stroke?: number;
  /** Height in px. Left out, the icon is 1em tall. */
  height?: number;
  /** Hex. Left out, the icon keeps currentColor. */
  color?: string;
}

/** The icon as Montro's own packages draw it: a 24 grid, round ends except in the sharp set. */
export function montroSvg(parts: ReadonlyArray<MontroPart>, options: MontroSvgOptions): string {
  const color = options.color || 'currentColor';
  const size = options.height === undefined ? '1em' : String(options.height);
  const ends = options.corners === 'sharp' ? 'stroke-linejoin="miter"' : 'stroke-linecap="round" stroke-linejoin="round"';
  const body = parts
    .map(([kind, opacity, d]) => {
      const paint = kind === 's' ? `fill="none" stroke="${color}" stroke-width="${options.stroke ?? MONTRO_STROKE}" ${ends}` : `fill="${color}"`;
      return `<path d="${d}" ${paint}${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none">${body}</svg>`;
}

// ---- Logos ----

export interface MontroLogo {
  slug: string;
  title: string;
  /** The owner's colour. */
  hex: string;
  /** The licence of the drawing, when the owner gives one. */
  licence: string;
}

export interface MontroLogoGroup {
  id: string;
  title: string;
  logos: MontroLogo[];
}

const SLUG = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

export function parseMontroLogos(json: unknown): MontroLogoGroup[] {
  if (!isRecord(json) || !isRecord(json.groups) || !Array.isArray(json.logos)) throw new Error(UNREADABLE);
  const titles = json.groups;
  const groups = Object.keys(titles)
    .filter((id) => NAME.test(id) && typeof titles[id] === 'string')
    .map((id): MontroLogoGroup => ({ id, title: String(titles[id]), logos: [] }));
  for (const raw of json.logos) {
    if (!isRecord(raw) || typeof raw.slug !== 'string' || !SLUG.test(raw.slug) || typeof raw.title !== 'string') continue;
    const hex = typeof raw.hex === 'string' && /^[0-9A-Fa-f]{6}$/.test(raw.hex) ? `#${raw.hex.toUpperCase()}` : '#000000';
    const logo = { slug: raw.slug, title: raw.title, hex, licence: typeof raw.license === 'string' ? raw.license : '' };
    // A logo in two groups is listed under the first, so a search never shows it twice.
    const home = groups.find((g) => Array.isArray(raw.groups) && raw.groups[0] === g.id);
    if (home) home.logos.push(logo);
  }
  return groups.filter((g) => g.logos.length > 0);
}

export const montroLogoUrl = (group: string): string => `${MONTRO_BASE}/logos/${group}.json`;

export function readLogoPaths(json: unknown): Record<string, string> {
  if (!isRecord(json)) throw new Error(UNREADABLE);
  const out: Record<string, string> = {};
  for (const slug of Object.keys(json)) {
    const d = json[slug];
    if (SLUG.test(slug) && typeof d === 'string' && PATH.test(d)) out[slug] = d;
  }
  return out;
}

/** A logo is one shape in one colour. It is never redrawn or coloured in parts. */
export const logoSvg = (d: string, options: { height?: number; color?: string } = {}): string =>
  montroSvg([['f', 1, d]], { corners: 'rounded', height: options.height, color: options.color });

/** Logos whose name has every typed word, those that start with it first. */
export function searchLogos(groups: ReadonlyArray<MontroLogoGroup>, query: string): MontroLogo[] {
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const joined = words.join('');
  const hits: Array<{ logo: MontroLogo; rank: number }> = [];
  for (const group of groups) {
    for (const logo of group.logos) {
      const title = plain(logo.title);
      if (words.every((w) => title.indexOf(w) !== -1)) hits.push({ logo, rank: title === words.join(' ') ? 0 : title.indexOf(words[0]) === 0 ? 1 : 2 });
      else if (logo.slug.indexOf(joined) !== -1) hits.push({ logo, rank: 3 });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank || a.logo.title.length - b.logo.title.length).map((h) => h.logo);
}
