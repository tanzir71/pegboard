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
  /** Rank in the layers panel, 0 at the top. */
  z: number;
}

export type RenameMode = 'pattern' | 'replace' | 'case';
export type RenameOrder = 'rows' | 'columns' | 'layers';
export type CaseStyle = 'none' | 'kebab' | 'snake' | 'camel' | 'pascal' | 'title' | 'sentence';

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
const TOKEN = /\$\$|\$(name|parent|type|n{1,6}|w|h)/g;

export type PatternSource = Pick<RenameLayer, 'name' | 'type' | 'w' | 'h' | 'parent'>;

/** Fill a template: $name, $n $nn $nnn (number, padded to the count of n), $type, $w, $h, $parent. */
export function applyPattern(pattern: string, layer: PatternSource, n: number): string {
  return pattern.replace(TOKEN, (_whole: string, token: string | undefined) => {
    if (!token) return '$';
    if (token === 'name') return layer.name;
    if (token === 'parent') return layer.parent;
    if (token === 'type') return typeLabel(layer.type);
    if (token === 'w') return num(layer.w);
    if (token === 'h') return num(layer.h);
    return padNumber(n, token.length);
  });
}

/** Whether a template numbers the layers, which is when order, start and step matter. */
export function usesNumbers(pattern: string): boolean {
  let found = false;
  pattern.replace(TOKEN, (whole: string, token: string | undefined) => {
    if (token && token.charAt(0) === 'n' && token !== 'name') found = true;
    return whole;
  });
  return found;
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

export interface RenameRow {
  id: string;
  from: string;
  to: string;
  changed: boolean;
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
}

export function planRename(layers: ReadonlyArray<RenameLayer>, options: RenameOptions): RenamePlan {
  const ordered = orderLayers(layers, options.order);
  const plan: RenamePlan = { rows: [], changed: 0, unchanged: 0, empty: 0, kept: 0, error: '' };
  const finder = options.mode === 'replace' ? buildFinder(options.find, options.regex, options.matchCase) : { re: null, error: '' };
  plan.error = finder.error;
  const numbers = sequence(ordered.length, options.start, Math.max(1, options.step), options.descending);

  ordered.forEach((layer, i) => {
    let to = layer.name;
    if (options.mode === 'pattern') {
      to = applyPattern(options.pattern, layer, numbers[i]);
    } else if (options.mode === 'replace') {
      if (finder.re) to = findReplace(layer.name, finder.re, options.replace, options.regex);
    } else {
      if (options.trim) to = trimSpaces(to);
      if (options.stripNumbers) to = stripTrailingNumbers(to);
      if (options.caseStyle !== 'none') {
        if (caseSafe(to)) to = applyCase(to, options.caseStyle, options.keepSlashes);
        else plan.kept++;
      }
    }
    let changed = to !== layer.name;
    if (changed && to === '') {
      plan.empty++;
      to = layer.name;
      changed = false;
    }
    if (changed) plan.changed++;
    else plan.unchanged++;
    plan.rows.push({ id: layer.id, from: layer.name, to, changed });
  });
  return plan;
}
