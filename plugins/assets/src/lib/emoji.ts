// Emoji sets as shelves: which sets are offered, their groups in the usual order, skin tones and a small search.
// Pure functions only. The sets are served by the same icon service as the other icon sets.
import type { IconSet } from './iconify';

export const EMOJI_SETS: ReadonlyArray<IconSet> = [
  { prefix: 'fluent-emoji', name: 'Fluent', licence: 'MIT', spdx: 'MIT', palette: true },
  { prefix: 'fluent-emoji-flat', name: 'Fluent flat', licence: 'MIT', spdx: 'MIT', palette: true },
  { prefix: 'noto', name: 'Noto', licence: 'Apache 2.0', spdx: 'Apache-2.0', palette: true },
  { prefix: 'fluent-emoji-high-contrast', name: 'Fluent one colour', licence: 'MIT', spdx: 'MIT', palette: false },
];

/** The set whose groups are used for a set the service lists without any. The names are the same. */
export const GROUPS_FROM: Record<string, string> = { 'fluent-emoji': 'fluent-emoji-flat' };

export type SkinTone = 'none' | 'light' | 'medium-light' | 'medium' | 'medium-dark' | 'dark';
export const SKIN_TONES: ReadonlyArray<SkinTone> = ['none', 'light', 'medium-light', 'medium', 'medium-dark', 'dark'];

export interface EmojiGroup {
  id: string;
  title: string;
  names: string[];
}

export interface EmojiSet {
  prefix: string;
  groups: EmojiGroup[];
  /** Every name the set has, skin tones included. */
  all: Set<string>;
}

/** The order people know from every emoji keyboard. */
const ORDER = ['Smileys & Emotion', 'People & Body', 'Animals & Nature', 'Food & Drink', 'Travel & Places', 'Activities', 'Objects', 'Symbols', 'Flags'];
const TITLES: Record<string, string> = { 'Smileys & Emotion': 'Smileys', 'People & Body': 'People', 'Animals & Nature': 'Animals and nature', 'Food & Drink': 'Food and drink', 'Travel & Places': 'Travel and places' };

/** The emoji that stands for a group on the group bar, by a name all the sets share. */
const FACES: Record<string, string> = {
  'Smileys & Emotion': 'grinning-face', 'People & Body': 'waving-hand', 'Animals & Nature': 'dog-face', 'Food & Drink': 'hamburger', 'Travel & Places': 'airplane',
  Activities: 'soccer-ball', Objects: 'light-bulb', Symbols: 'check-mark-button', Flags: 'triangular-flag',
};

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string' && NAME.test(n)) : []);

const TONED = /-(?:light|medium-light|medium|medium-dark|dark)(?:-skin-tone)?$/;

/** The name without its skin tone, or null when it has none. "flashlight" and "sun-behind-dark-cloud" have none. */
function baseOf(name: string, all: Set<string>): string | null {
  if (/-skin-tone/.test(name)) return name.replace(/-(?:light|medium-light|medium|medium-dark|dark)-skin-tone.*$/, '');
  if (!TONED.test(name)) return null;
  // "-medium-light" ends in "-light" too, so the longest ending is tried first.
  const base = name.replace(/-(?:medium-light|medium-dark)$/, '');
  const cut = base !== name ? base : name.replace(TONED, '');
  return all.has(cut) && all.has(`${cut}-medium-dark`) ? cut : null;
}

/** Reads a /collection answer. `groupsFrom` is the answer of the set that has the groups, when this one has none. */
export function parseEmojiSet(prefix: string, json: unknown, groupsFrom?: unknown): EmojiSet {
  if (!isRecord(json)) throw new Error('The icon service sent an answer this plugin cannot read.');
  const own = isRecord(json.categories) ? json.categories : null;
  const categories = own || (isRecord(groupsFrom) && isRecord(groupsFrom.categories) ? groupsFrom.categories : {});
  const all = new Set(names(json.uncategorized));
  if (own) for (const key of Object.keys(own)) for (const name of names(own[key])) all.add(name);
  const place = (title: string) => (ORDER.indexOf(title) === -1 ? ORDER.length : ORDER.indexOf(title));
  const groups = Object.keys(categories)
    .sort((a, b) => place(a) - place(b))
    .map((title): EmojiGroup => ({
      id: title,
      title: TITLES[title] || title,
      names: names(categories[title]).filter((name) => all.has(name) && baseOf(name, all) === null),
    }))
    .filter((g) => g.names.length > 0);
  if (groups.length === 0) throw new Error('The icon service sent an answer this plugin cannot read.');
  return { prefix, groups, all };
}

/** The emoji in a skin tone, or as it is when the set has no such version. */
export function toned(set: EmojiSet, name: string, tone: SkinTone): string {
  if (tone === 'none') return name;
  for (const candidate of [`${name}-${tone}-skin-tone`, `${name}-${tone}`]) if (set.all.has(candidate) && baseOf(candidate, set.all) === name) return candidate;
  return name;
}

export const groupFace = (group: EmojiGroup): string => (group.names.indexOf(FACES[group.id]) !== -1 ? FACES[group.id] : group.names[0]);

/** Shown first: what is typed most, by the names all the sets share. */
export const POPULAR_EMOJI: ReadonlyArray<string> =
  'grinning-face beaming-face-with-smiling-eyes face-with-tears-of-joy smiling-face-with-heart-eyes smiling-face-with-sunglasses winking-face thinking-face partying-face star-struck melting-face loudly-crying-face exploding-head waving-hand thumbs-up clapping-hands folded-hands raising-hands flexed-biceps red-heart fire sparkles rocket party-popper check-mark-button light-bulb eyes hundred-points trophy bullseye gem-stone'.split(' ');

/** Words people type for emoji whose names say it another way. */
const MEANS: Record<string, string> = {
  happy: 'grinning smiling beaming', smile: 'smiling grinning', laugh: 'joy laughing grinning-squinting', lol: 'joy laughing', sad: 'crying frowning disappointed pensive', cry: 'crying', angry: 'angry enraged pouting', mad: 'angry enraged',
  love: 'heart kiss', kiss: 'kissing kiss', like: 'thumbs-up', yes: 'thumbs-up check', ok: 'ok-hand thumbs-up check', no: 'thumbs-down cross-mark prohibited', bye: 'waving', hello: 'waving', hi: 'waving', thanks: 'folded-hands', please: 'folded-hands', pray: 'folded-hands',
  party: 'party partying confetti balloon', birthday: 'birthday party balloon wrapped', celebrate: 'party confetti clinking', congrats: 'party clapping trophy', money: 'money dollar coin banknote', cash: 'money dollar', idea: 'light-bulb', win: 'trophy medal', goal: 'bullseye goal',
  hot: 'fire hot', lit: 'fire', cool: 'sunglasses cool', shock: 'exploding astonished', wow: 'astonished star-struck', sleep: 'sleeping sleepy zzz', tired: 'weary tired yawning', sick: 'nauseated thermometer medical-mask', strong: 'biceps', muscle: 'biceps',
  computer: 'laptop desktop', phone: 'mobile telephone', mail: 'envelope e-mail', email: 'envelope e-mail', time: 'clock watch hourglass', warning: 'warning', stop: 'stop prohibited', done: 'check', tick: 'check', car: 'automobile car', plane: 'airplane', world: 'globe', earth: 'globe', coffee: 'hot-beverage', beer: 'beer', food: 'hamburger pizza spaghetti', new: 'new sparkles', magic: 'sparkles wand', robot: 'robot',
};

/** Emoji whose name holds every typed word, or a word that means the same. Whole words come first. */
export function searchEmoji(set: EmojiSet, query: string): string[] {
  const typed = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (typed.length === 0) return [];
  const hits: Array<{ name: string; rank: number; order: number }> = [];
  let order = 0;
  for (const group of set.groups) {
    for (const name of group.names) {
      order++;
      const parts = name.split('-');
      let rank = 0;
      const fits = typed.every((word) => {
        // "raised-hand" is a hand; "face-with-hand-over-mouth" only has one in it.
        if (parts[0] === word || parts[parts.length - 1] === word) return true;
        if (parts.indexOf(word) !== -1) return ((rank += 0.5), true);
        if (parts.some((p) => p.indexOf(word) === 0)) return ((rank += 1), true);
        const also = MEANS[word] ? MEANS[word].split(' ') : [];
        const at = also.findIndex((other) => `-${name}-`.indexOf(`-${other}`) !== -1);
        if (at !== -1) return ((rank += 1 + at * 0.1), true);
        return word.length > 2 && name.indexOf(word) !== -1 ? ((rank += 3), true) : false;
      });
      if (fits) hits.push({ name, rank, order });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank || a.order - b.order).map((h) => h.name);
}

/** The words `searchEmoji` knows another name for. */
export const MEANS_WORDS: ReadonlyArray<string> = Object.keys(MEANS);
