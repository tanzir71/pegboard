// Rename: every transform is a pure function of the layer and the options, so the preview is exactly what gets applied.
import { camelCase, escapeRegExp, kebabCase, num, pascalCase, sentenceCase, snakeCase, titleCase } from '@ofp/shared';
import { typeLabel } from './labels';
import { columnOrder, readingOrder } from './order';

/** What the sandbox reports about one selected layer. */
export interface RenameLayer {
  id: string;
  name: string;
  type: string;
  w: number;
  h: number;
  /** Name of the parent layer, or of the page for a top-level layer. */
  parent: string;
  /** Position on the canvas, in page coordinates. */
  x: number;
  y: number;
  /** Rank in the layers panel, 0 at the top. For styles, variables and pages, the place in their own list. */
  z: number;
  /** Where the name has to be the only one: the parent layer, the variable collection, the component. */
  group?: string;
  /** The first text in the layer. Only read when a pattern asks for it. */
  text?: string;
  /** Name of the main component, for an instance. */
  main?: string;
  /** Hex of the first visible fill. */
  color?: string;
  /** A CSS colour to show the row by. */
  swatch?: string;
  /** Which characters the name may not hold. */
  rule?: 'variable' | 'variant';
}

/** What is being renamed. */
export type RenameSubject = 'layers' | 'components' | 'properties' | 'styles' | 'variables' | 'pages';
export type RenameMode = 'pattern' | 'replace' | 'case' | 'affix';
export type RenameOrder = 'rows' | 'columns' | 'layers';
export type CaseStyle = 'none' | 'kebab' | 'snake' | 'constant' | 'camel' | 'pascal' | 'title' | 'sentence' | 'upper' | 'lower';

/** Names that must differ inside their group, or Figma refuses them. Everywhere else a double is only worth a warning. */
export const UNIQUE_SUBJECTS: Record<RenameSubject, boolean> = { layers: false, components: false, properties: true, styles: false, variables: true, pages: false };

export interface RenameOptions {
  mode: RenameMode;
  // Pattern
  pattern: string;
  start: number;
  step: number;
  descending: boolean;
  order: RenameOrder;
  // Find and replace
  find: string;
  replace: string;
  regex: boolean;
  matchCase: boolean;
  // Case
  caseStyle: CaseStyle;
  keepSlashes: boolean;
  stripNumbers: boolean;
  trim: boolean;
  // Add and trim
  prefix: string;
  suffix: string;
  /** Characters to cut from the start and the end before anything is added. */
  cutStart: number;
  cutEnd: number;
  /** Start counting again in every parent. */
  restart: boolean;
}

export const DEFAULT_RENAME: RenameOptions = {
  mode: 'pattern',
  pattern: '$name $nn',
  start: 1,
  step: 1,
  descending: false,
  order: 'rows',
  find: '',
  replace: '',
  regex: false,
  matchCase: false,
  caseStyle: 'kebab',
  keepSlashes: true,
  stripNumbers: false,
  trim: true,
  prefix: '',
  suffix: '',
  cutStart: 0,
  cutEnd: 0,
  restart: false,
};

/** Zero-pad to a width: padNumber(7, 3) -> "007". A minus sign stays in front. */
export function padNumber(n: number, width: number): string {
  const digits = String(Math.abs(Math.round(n)));
  return (n < 0 ? '-' : '') + digits.padStart(width, '0');
}

/**
 * The numbers handed to the layers, in order. Descending uses the same numbers the other way round,
 * so the last layer gets `start`.
 */
export function sequence(count: number, start: number, step: number, descending: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(start + step * (descending ? count - 1 - i : i));
  return out;
}

// "$$" is a literal dollar. Longer tokens come first so "$name" is never read as "$n" plus "ame".
// Tokens may touch other text, which is what makes "$wx$h" give "320x240".
const TOKEN = /\$\$|\$(name|parent|type|text|main|color|n{1,6}|A|w|h)/g;

export type PatternSource = Pick<RenameLayer, 'name' | 'type' | 'w' | 'h' | 'parent' | 'text' | 'main' | 'color'>;

/** 1 is A, 26 is Z, 27 is AA, as in a spreadsheet. */
export function letters(n: number): string {
  let rest = Math.max(1, Math.round(n));
  let out = '';
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    out = String.fromCharCode(65 + digit) + out;
    rest = (rest - 1 - digit) / 26;
  }
  return out;
}

const TEXT_LENGTH = 40;

/** The start of a text on one line, cut at a word when it is long. */
export function textName(text: string): string {
  const line = trimSpaces(text);
  if (line.length <= TEXT_LENGTH) return line;
  const cut = line.slice(0, TEXT_LENGTH + 1);
  const space = cut.lastIndexOf(' ');
  return space > TEXT_LENGTH / 2 ? cut.slice(0, space) : line.slice(0, TEXT_LENGTH);
}

/** Fill a template: $name, $n $nn $nnn (number, padded to the count of n), $A (letter), $type, $w, $h, $parent, $text, $main, $color. */
export function applyPattern(pattern: string, layer: PatternSource, n: number): string {
  return pattern.replace(TOKEN, (_whole: string, token: string | undefined) => {
    if (!token) return '$';
    if (token === 'name') return layer.name;
    if (token === 'parent') return layer.parent;
    if (token === 'type') return typeLabel(layer.type);
    if (token === 'w') return num(layer.w);
    if (token === 'h') return num(layer.h);
    if (token === 'text') return textName(layer.text || '');
    if (token === 'main') return layer.main || '';
    if (token === 'color') return layer.color || '';
    if (token === 'A') return letters(n);
    return padNumber(n, token.length);
  });
}

/** Whether a template numbers the layers, which is when order, start and step matter. */
export function usesNumbers(pattern: string): boolean {
  let found = false;
  pattern.replace(TOKEN, (whole: string, token: string | undefined) => {
    if (token && (token === 'A' || (token.charAt(0) === 'n' && token !== 'name'))) found = true;
    return whole;
  });
  return found;
}

export interface ContentNeeds {
  text: boolean;
  main: boolean;
  color: boolean;
}

/** What a template takes from inside a layer. Reading it costs time, so the sandbox is only asked for what is used. */
export function contentNeeds(options: Pick<RenameOptions, 'mode' | 'pattern'>): ContentNeeds {
  const needs: ContentNeeds = { text: false, main: false, color: false };
  if (options.mode !== 'pattern') return needs;
  options.pattern.replace(TOKEN, (whole: string, token: string | undefined) => {
    if (token === 'text' || token === 'main' || token === 'color') needs[token] = true;
    return whole;
  });
  return needs;
}

export interface Finder {
  re: RegExp | null;
  /** Why the search text cannot be used, in plain words. Empty when it can. */
  error: string;
}

export function buildFinder(find: string, regex: boolean, matchCase: boolean): Finder {
  if (find === '') return { re: null, error: '' };
  try {
    return { re: new RegExp(regex ? find : escapeRegExp(find), matchCase ? 'g' : 'gi'), error: '' };
  } catch (err) {
    const detail = err instanceof Error ? err.message.replace(/^Invalid regular expression:\s*/, '') : '';
    return { re: null, error: detail ? `This regular expression does not work: ${detail}` : 'This regular expression does not work.' };
  }
}

/** Replace every match. With a regular expression, $1 $2 and $& in the replacement insert what was matched. */
export function findReplace(name: string, re: RegExp, replacement: string, regex: boolean): string {
  re.lastIndex = 0;
  return regex ? name.replace(re, replacement) : name.replace(re, () => replacement);
}

const CASES: Record<Exclude<CaseStyle, 'none'>, (s: string) => string> = {
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  constant: (s) => snakeCase(s).toUpperCase(),
  kebab: kebabCase,
  snake: snakeCase,
  camel: camelCase,
  pascal: pascalCase,
  title: titleCase,
  sentence: sentenceCase,
};

// Punctuation and symbols outside ASCII that are safe to treat as separators: Latin-1 signs, dashes, quotes, arrows.
const SAFE_SYMBOLS = /[\u00A0-\u00BF\u00D7\u00F7\u2000-\u206F\u2190-\u21FF]/g;

/**
 * Case conversion splits names into ASCII words. A name with letters from another script (é, 日本, বাংলা)
 * would lose them, so those names are left as they are.
 */
export function caseSafe(name: string): boolean {
  return !/[^\x00-\x7F]/.test(name.replace(SAFE_SYMBOLS, ''));
}

/** Convert case. With keepSlashes each part between slashes is converted on its own, so "Button / Primary" keeps its groups. */
export function applyCase(name: string, style: CaseStyle, keepSlashes: boolean): string {
  if (style === 'none') return name;
  const convert = CASES[style];
  if (!keepSlashes) return convert(name);
  return name
    .split(/(\s*\/\s*)/)
    .map((part, i) => (i % 2 === 1 ? part : convert(part)))
    .join('');
}

/** "Frame 2041" -> "Frame", "Icon-24" -> "Icon". A number glued to the word ("H1") or standing alone stays. */
export function stripTrailingNumbers(name: string): string {
  return name.replace(/[\s_-]+\d+$/, '');
}

/** Remove spaces at both ends and collapse runs of spaces inside. */
export function trimSpaces(name: string): string {
  return name.replace(/\s+/g, ' ').replace(/^ | $/g, '');
}

export function orderLayers(layers: ReadonlyArray<RenameLayer>, order: RenameOrder): RenameLayer[] {
  if (order === 'rows') return readingOrder(layers);
  if (order === 'columns') return columnOrder(layers);
  return layers.slice().sort((a, b) => a.z - b.z);
}

/** Cut characters from both ends, then put text before and after. */
export function applyAffix(name: string, options: Pick<RenameOptions, 'prefix' | 'suffix' | 'cutStart' | 'cutEnd' | 'trim'>): string {
  const chars = Array.from(name);
  const start = Math.max(0, options.cutStart);
  const end = Math.max(start, chars.length - Math.max(0, options.cutEnd));
  const middle = chars.slice(start, end).join('');
  return options.prefix + (options.trim ? trimSpaces(middle) : middle) + options.suffix;
}

/** twin: another layer gets the same name. taken: a layer that stays as it is has it. invalid: Figma does not allow it. */
export type RenameFlag = 'twin' | 'taken' | 'invalid';

export interface RenameRow {
  id: string;
  from: string;
  to: string;
  changed: boolean;
  flag?: RenameFlag;
}

export interface RenamePlan {
  /** Every layer in the chosen order. */
  rows: RenameRow[];
  changed: number;
  unchanged: number;
  /** New names that would be empty. Those layers keep their name. */
  empty: number;
  /** Names with letters outside ASCII that case conversion leaves alone. */
  kept: number;
  /** A problem with the options that stops the whole rename. */
  error: string;
  /** Rows whose new name is not the only one of its kind. */
  clashes: number;
  /** Rows that are not renamed because Figma would refuse the name. Not part of `changed`. */
  blocked: number;
}

export interface RenameLimits {
  /** Layers the person left out. They keep their name and still count as taken. */
  skip?: { has(id: string): boolean };
  /** Two equal names in a group are refused instead of only flagged. */
  unique?: boolean;
}

const NOT_ALLOWED: Record<'variable' | 'variant', RegExp> = { variable: /[.{}]/, variant: /[=,]/ };

export function planRename(layers: ReadonlyArray<RenameLayer>, options: RenameOptions, limits: RenameLimits = {}): RenamePlan {
  const ordered = orderLayers(layers, options.order);
  const plan: RenamePlan = { rows: [], changed: 0, unchanged: 0, empty: 0, kept: 0, error: '', clashes: 0, blocked: 0 };
  const finder = options.mode === 'replace' ? buildFinder(options.find, options.regex, options.matchCase) : { re: null, error: '' };
  plan.error = finder.error;
  const needs = contentNeeds(options);
  const isOut = (id: string) => !!limits.skip && limits.skip.has(id);

  // Layers that are left out take no number. With restart, every parent counts for itself.
  const counts: Record<string, number> = {};
  const seriesOf = (layer: RenameLayer) => (options.restart ? layer.group || layer.parent : '');
  for (const layer of ordered) if (!isOut(layer.id)) counts[seriesOf(layer)] = (counts[seriesOf(layer)] || 0) + 1;
  const used: Record<string, number> = {};
  const step = Math.max(1, options.step);

  const groups: string[] = [];
  ordered.forEach((layer) => {
    let to = layer.name;
    if (!isOut(layer.id)) {
      const series = seriesOf(layer);
      const at = used[series] || 0;
      used[series] = at + 1;
      if (options.mode === 'pattern') {
        const nothing = (needs.text && !layer.text) || (needs.main && !layer.main) || (needs.color && !layer.color);
        to = nothing ? '' : applyPattern(options.pattern, layer, options.start + step * (options.descending ? counts[series] - 1 - at : at));
      } else if (options.mode === 'replace') {
        if (finder.re) to = findReplace(layer.name, finder.re, options.replace, options.regex);
      } else if (options.mode === 'affix') {
        to = applyAffix(layer.name, options);
      } else {
        if (options.trim) to = trimSpaces(to);
        if (options.stripNumbers) to = stripTrailingNumbers(to);
        if (options.caseStyle !== 'none') {
          if (options.caseStyle === 'upper' || options.caseStyle === 'lower' || caseSafe(to)) to = applyCase(to, options.caseStyle, options.keepSlashes);
          else plan.kept++;
        }
      }
    }
    let changed = to !== layer.name;
    if (changed && to === '') {
      plan.empty++;
      to = layer.name;
      changed = false;
    }
    groups.push(`${layer.group || ''}\n${to}`);
    plan.rows.push({ id: layer.id, from: layer.name, to, changed });
  });

  const holders: Record<string, { all: number; staying: number }> = {};
  plan.rows.forEach((row, i) => {
    const holder = holders[groups[i]] || (holders[groups[i]] = { all: 0, staying: 0 });
    holder.all++;
    if (!row.changed) holder.staying++;
  });
  plan.rows.forEach((row, i) => {
    if (!row.changed) {
      plan.unchanged++;
      return;
    }
    const rule = ordered[i].rule;
    const holder = holders[groups[i]];
    if (rule && NOT_ALLOWED[rule].test(row.to)) row.flag = 'invalid';
    else if (holder.staying > 0) row.flag = 'taken';
    else if (holder.all > 1) row.flag = 'twin';
    if (row.flag === 'taken' || row.flag === 'twin') plan.clashes++;
    if (row.flag === 'invalid' || (limits.unique && row.flag)) plan.blocked++;
    else plan.changed++;
  });
  return plan;
}

/** Whether a row will be renamed: it changes, and Figma will take the name. */
export function willRename(row: RenameRow, unique: boolean): boolean {
  return row.changed && row.flag !== 'invalid' && !(unique && row.flag);
}

export interface RenameStep {
  id: string;
  name: string;
}

/**
 * The renames in an order that never gives two things the same name on the way. When a new name is still in use by
 * something that will be renamed too, that one steps aside to a name nobody has first.
 */
export function renameSteps(items: ReadonlyArray<{ id: string; from: string; to: string; group?: string }>): RenameStep[] {
  const wanted: Record<string, string> = {};
  const key = (item: { group?: string }, name: string) => `${item.group || ''}\n${name}`;
  for (const item of items) wanted[key(item, item.to)] = item.id;
  const aside: RenameStep[] = [];
  const final: RenameStep[] = [];
  items.forEach((item, i) => {
    const by = wanted[key(item, item.from)];
    if (by !== undefined && by !== item.id) aside.push({ id: item.id, name: `renaming ${i + 1} ${item.from}` });
    final.push({ id: item.id, name: item.to });
  });
  return aside.concat(final);
}

/** A set of rename settings under a name. */
export interface RenameRecipe {
  name: string;
  options: Partial<RenameOptions>;
}

/** The recipes everybody has. */
export const RECIPES: ReadonlyArray<RenameRecipe> = [
  { name: 'Parent and number', options: { mode: 'pattern', pattern: '$parent / $nn' } },
  { name: 'Name and number', options: { mode: 'pattern', pattern: '$name $nn' } },
  { name: 'After its text', options: { mode: 'pattern', pattern: '$text' } },
  { name: 'After the main component', options: { mode: 'pattern', pattern: '$main' } },
  { name: 'After its size', options: { mode: 'pattern', pattern: '$type $w×$h' } },
  { name: 'After its colour', options: { mode: 'pattern', pattern: '$type $color' } },
  { name: 'Letters', options: { mode: 'pattern', pattern: 'Option $A' } },
  { name: 'Drop copy numbers', options: { mode: 'replace', find: '\\s+(copy\\s*)?\\d+$|\\s+copy$', replace: '', regex: true, matchCase: false } },
  { name: 'Dashes to slashes', options: { mode: 'replace', find: '\\s*[-–_]\\s*', replace: ' / ', regex: true, matchCase: false } },
  { name: 'Swap both sides of a slash', options: { mode: 'replace', find: '^(.+?)\\s*/\\s*(.+)$', replace: '$2 / $1', regex: true, matchCase: false } },
  { name: 'Title Case, spaces trimmed', options: { mode: 'case', caseStyle: 'title', keepSlashes: true, stripNumbers: false, trim: true } },
  { name: 'kebab-case for code', options: { mode: 'case', caseStyle: 'kebab', keepSlashes: true, stripNumbers: false, trim: true } },
];
