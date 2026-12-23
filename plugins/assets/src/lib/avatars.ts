// Avatars: the styles on offer, how names become seeds, and the numbers both halves of the tool agree on.
// No drawing here. The drawing is in avatar-art.ts, which only the UI loads.

export type AvatarStyleId = 'initials' | 'shapes' | 'thumbs' | 'open-peeps' | 'lorelei';

export interface AvatarStyleInfo {
  id: AvatarStyleId;
  /** Short label for the style switch. */
  label: string;
  title: string;
  by: string;
}

/** The DiceBear styles this suite ships. All five designs are CC0 1.0. */
export const AVATAR_STYLES: ReadonlyArray<AvatarStyleInfo> = [
  { id: 'initials', label: 'Initials', title: 'Initials', by: 'DiceBear' },
  { id: 'shapes', label: 'Shapes', title: 'Shapes', by: 'DiceBear' },
  { id: 'thumbs', label: 'Thumbs', title: 'Thumbs', by: 'DiceBear' },
  { id: 'open-peeps', label: 'Peeps', title: 'Open Peeps', by: 'Pablo Stanley' },
  { id: 'lorelei', label: 'Lorelei', title: 'Lorelei', by: 'Lisa Wischofsky' },
];

export function styleInfo(id: AvatarStyleId): AvatarStyleInfo {
  for (const style of AVATAR_STYLES) if (style.id === id) return style;
  return AVATAR_STYLES[0];
}

/** "Open Peeps by Pablo Stanley · CC0 1.0" */
export function styleCredit(id: AvatarStyleId): string {
  const style = styleInfo(id);
  return `${style.title} by ${style.by} · CC0 1.0`;
}

/** auto: the style's own colours. none: transparent. solid: one colour for every avatar. */
export type BackgroundMode = 'auto' | 'none' | 'solid';

export const MAX_SEEDS = 120;

/** One seed per non-empty line, trimmed, at most `max`. Repeats are kept: the same name is the same person. */
export function parseSeeds(text: string, max = MAX_SEEDS): string[] {
  const seeds: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const seed = line.replace(/\s+/g, ' ').trim();
    if (seed === '') continue;
    seeds.push(seed);
    if (seeds.length >= max) break;
  }
  return seeds;
}

/** A seed for each of `count` layers, in order. A shorter list starts again from the top. */
export function seedsForLayers(seeds: ReadonlyArray<string>, count: number): string[] {
  if (seeds.length === 0 || count <= 0) return [];
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(seeds[i % seeds.length]);
  return out;
}

/**
 * What to pass to DiceBear as backgroundColor: undefined keeps the style's own choice,
 * ["transparent"] draws none, and one six-digit hex (no hash) paints every avatar the same.
 */
export function backgroundColors(mode: BackgroundMode, hex: string): string[] | undefined {
  if (mode === 'none') return ['transparent'];
  if (mode === 'solid') {
    let h = hex.trim().replace(/^#/, '').toLowerCase();
    if (/^[0-9a-f]{3}$/.test(h)) h = h.split('').map((ch) => ch + ch).join('');
    if (/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return [h.slice(0, 6)];
  }
  return undefined;
}

/** Pixel size to draw an avatar at before it becomes an image fill: twice the layer's longer side, within 64 to 1024. */
export function rasterSize(layerSide: number): number {
  const side = isFinite(layerSide) && layerSide > 0 ? layerSide : 64;
  return Math.min(1024, Math.max(64, Math.ceil(side * 2)));
}

/** How many avatars a group shows, and the number on the counter behind them (0 for none). */
export function stackOf(total: number, most: number): { shown: number; more: number } {
  const shown = Math.min(total, Math.max(1, Math.round(most)));
  return { shown, more: total - shown };
}

/** Overlap and white edge of the avatars in a group, for their size. Letters need more of the circle than a face does. */
export function stackLook(size: number, letters = false): { overlap: number; ring: number } {
  return { overlap: Math.round(size * (letters ? 0.18 : 0.28)), ring: Math.max(1, Math.round(size / 20)) };
}

/** Height of the letters as a share of the avatar. In a group the next avatar must not cover them. */
export const LETTERS = 0.42;
export const GROUP_LETTERS = 0.3;

/** Font size of the counter, smaller for longer numbers so they stay inside it. */
export function counterFont(size: number, text: string): number {
  return Math.max(1, Math.round(size * 0.36 * Math.min(1, 3.2 / Math.max(1, text.length))));
}

/** Grid columns for `count` avatars: one row up to eight, then rows of eight. */
export function gridColumns(count: number): number {
  return Math.max(1, Math.min(8, count));
}

const FIRST = [
  'Ada', 'Amara', 'Anders', 'Aiko', 'Bruno', 'Carmen', 'Chidi', 'Dara', 'Elif', 'Emeka', 'Farah', 'Felix', 'Gwen', 'Hana', 'Idris', 'Ines',
  'Jonas', 'Kavya', 'Leila', 'Mateo', 'Mina', 'Nora', 'Omar', 'Priya', 'Quinn', 'Rafael', 'Sana', 'Tomas', 'Uma', 'Viktor', 'Wen', 'Yara',
];
const LAST = [
  'Abbasi', 'Bergstrom', 'Castillo', 'Dubois', 'Eze', 'Fischer', 'Garcia', 'Haddad', 'Ito', 'Jensen', 'Kaplan', 'Lindqvist', 'Mbeki', 'Nakamura',
  'Okafor', 'Petrov', 'Quispe', 'Rossi', 'Sato', 'Tanaka', 'Usman', 'Varga', 'Walker', 'Xu', 'Yilmaz', 'Zhou', 'Ahmed', 'Bianchi', 'Cohen', 'Diaz',
  'Novak', 'Silva',
];

/** `count` made-up full names for trying styles out. `rng` returns numbers in [0, 1), like Math.random. */
export function randomNames(count: number, rng: () => number): string[] {
  const pick = (list: string[]) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
  const names: string[] = [];
  const seen = new Set<string>();
  let tries = 0;
  while (names.length < count && tries < count * 20) {
    tries++;
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

/** A small repeatable generator (mulberry32), so tests and "same seed, same list" both hold. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What the sandbox needs to draw one avatar as vector layers. */
export type AvatarItem =
  | { kind: 'svg'; name: string; svg: string }
  | { kind: 'initials'; name: string; text: string; color: string; background: string | null };

/** The background offered when the person asks for one colour behind every avatar. Canvas content, not a UI colour. */
export const DEFAULT_BACKGROUND = '#EBCE87';
