// Reads token files into a neutral list: W3C design-token JSON, Tokens Studio JSON and CSS custom properties.
// Pure text in, plain data out. Anything that cannot become a Figma variable is listed as a problem, never dropped.
import { oklchToRgb } from './oklch';
import { parseColor, parseNumber } from './colorparse';
import { ExprError, parseExpr, type Modifier } from './expr';
import type { TokenType } from './model';
import { safeVariableName, type ImportExtra, type ImportGroup, type ImportLiteral, type ImportStyle, type ImportToken, type ImportValue, type Problem } from './plan';
import { gradientFromCss, looksLikeGradient, readBorder, readStyle, shadowFromCss, type ParsedStyle } from './stylespec';

export type SourceFormat = 'dtcg' | 'studio' | 'css';

export interface ParsedToken {
  /** JSON: the keys from the root down. CSS: one item, the property name with its two dashes. */
  path: string[];
  type: TokenType | null;
  hint: string;
  description: string;
  /** One value per mode name; '' is the default mode. */
  values: Record<string, ImportValue>;
}

/** A composite token that becomes a style: typography, a shadow or a gradient. */
export interface ParsedStyleToken {
  path: string[];
  description: string;
  style: ParsedStyle;
}

/** One theme of a Tokens Studio file: which token sets it turns on. */
export interface ParsedTheme {
  name: string;
  /** Themes of one group are alternatives to each other, so they become the modes of one collection. */
  group: string;
  sets: Record<string, 'enabled' | 'source'>;
}

export interface ParsedFile {
  format: SourceFormat;
  tokens: ParsedToken[];
  styles: ParsedStyleToken[];
  /** Values a variable cannot hold, such as "0.02em", kept so that a style or a formula can still use them. */
  extras: ImportExtra[];
  themes: ParsedTheme[];
  /** Token sets in the order the file applies them. Later sets win. */
  setOrder: string[];
  /** How many border tokens were split into a colour and a width. */
  borders: number;
  /** Mode names found in the file, without the default mode. */
  modes: string[];
  /** Top-level JSON group names, in file order. Empty for CSS. */
  groups: string[];
  problems: Problem[];
}

export const FORMAT_LABEL: Record<SourceFormat, string> = {
  dtcg: 'W3C design tokens',
  studio: 'Tokens Studio JSON',
  css: 'CSS custom properties',
};

type Obj = { [key: string]: unknown };
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: Obj, key: string) => Object.prototype.hasOwnProperty.call(o, key);

const setOf = (...items: string[]) => {
  const s = new Set<string>();
  for (const i of items) s.add(i);
  return s;
};

const NUMBER_HINTS = setOf(
  'dimension', 'number', 'spacing', 'sizing', 'borderradius', 'borderwidth', 'opacity', 'fontsizes', 'fontsize',
  'lineheights', 'lineheight', 'letterspacing', 'paragraphspacing', 'paragraphindent', 'fontweights', 'fontweight',
);
const STRING_HINTS = setOf('fontfamilies', 'fontfamily', 'string', 'text', 'other', 'fontstyle', 'textcase', 'textdecoration');
const STYLE_HINTS = setOf('typography', 'shadow', 'boxshadow', 'gradient');
const COMPOSITE_HINTS = setOf('transition', 'strokestyle', 'cubicbezier', 'composition');

function hintType(hint: string): TokenType | null {
  if (hint === 'color') return 'color';
  if (hint === 'boolean') return 'boolean';
  if (NUMBER_HINTS.has(hint)) return 'number';
  if (STRING_HINTS.has(hint)) return 'string';
  return null;
}

type Read = { value: ImportValue } | { problem: string };

const COMPOSITE = 'Holds several values at once; a Figma variable holds one';
const HAS_REF = /\{[^{}]+\}|var\(\s*--|(?:^|[\s(,*/+-])\$[a-z]/i;

/** A value to work out later, once its references are known. Checked here, so a typo is reported against its own token. */
function readFormula(text: string, modify?: Modifier): Read {
  try {
    parseExpr(text);
  } catch (err) {
    if (err instanceof ExprError) return { problem: `Cannot be worked out: ${err.message.charAt(0).toLowerCase()}${err.message.slice(1)}` };
    throw err;
  }
  return { value: modify ? { kind: 'formula', text, modify } : { kind: 'formula', text } };
}

function readNumberText(text: string, hint: string): Read {
  const n = parseNumber(text);
  if (n && n.ok) return { value: n.percent ? { kind: 'number', value: n.value, percent: true } : { kind: 'number', value: n.value } };
  // Font weights may be names ("Bold"); those become text variables.
  if (!n && (hint === 'fontweights' || hint === 'fontweight') && text !== '') return { value: { kind: 'string', value: text } };
  if (n) return { problem: `Uses the unit "${n.unit}", which has no fixed pixel value` };
  // "4 * 2" has no reference in it, but is still a sum.
  if (/[-+*/^(]/.test(text)) return readFormula(text);
  return { problem: `Not a number: ${text}` };
}

/** One JSON value, read according to the declared type. */
function readJsonValue(raw: unknown, hint: string, modify?: Modifier): Read {
  if (typeof raw === 'boolean') return { value: { kind: 'boolean', value: raw } };
  if (typeof raw === 'number') {
    if (!isFinite(raw)) return { problem: 'Not a number' };
    if (hint === 'color') return { problem: `Not a colour: ${raw}` };
    if (STRING_HINTS.has(hint)) return { value: { kind: 'string', value: String(raw) } };
    return { value: { kind: 'number', value: raw } };
  }
  if (Array.isArray(raw)) {
    // A font stack: Figma takes one family.
    if ((hint === 'fontfamily' || hint === 'fontfamilies') && typeof raw[0] === 'string') return { value: { kind: 'string', value: raw[0] } };
    return { problem: COMPOSITE };
  }
  if (isObj(raw)) {
    // The newer object forms: { colorSpace, components, alpha, hex } and { value, unit }.
    if (typeof raw.colorSpace === 'string' && Array.isArray(raw.components) && raw.components.length === 3) {
      const c = raw.components.map((v) => (typeof v === 'number' ? v : 0));
      const a = typeof raw.alpha === 'number' ? Math.min(1, Math.max(0, raw.alpha)) : 1;
      if (raw.colorSpace === 'srgb') return { value: { kind: 'color', color: { r: c[0], g: c[1], b: c[2], a } } };
      if (raw.colorSpace === 'oklch') {
        const rgb = oklchToRgb({ l: c[0], c: c[1], h: c[2] });
        return { value: { kind: 'color', color: { r: rgb.r, g: rgb.g, b: rgb.b, a } } };
      }
      const hex = typeof raw.hex === 'string' ? parseColor(raw.hex) : null;
      if (hex) return { value: { kind: 'color', color: { r: hex.r, g: hex.g, b: hex.b, a } } };
      return { problem: `Uses the colour space "${raw.colorSpace}", which this tool cannot convert` };
    }
    if (typeof raw.value === 'number' && typeof raw.unit === 'string') return readNumberText(`${raw.value}${raw.unit}`, hint);
    return { problem: COMPOSITE };
  }
  if (typeof raw !== 'string') return { problem: 'Has no value' };

  const text = raw.trim();
  if (modify) return readFormula(text, modify);
  const ref = /^\{([^{}]+)\}$/.exec(text) || /^\$([\w-]+(?:\.[\w-]+)*)$/.exec(text);
  if (ref) return { value: { kind: 'ref', ref: ref[1].trim() } };
  if (HAS_REF.test(text)) {
    // "{font.family.base}, sans-serif" is text with a reference in it, not a sum.
    if (STRING_HINTS.has(hint)) return { value: { kind: 'formula', text, as: 'text' } };
    return readFormula(text);
  }
  if (hint === 'color') {
    const color = parseColor(text);
    if (color) return { value: { kind: 'color', color } };
    return /^[a-z-]+\(/i.test(text) ? readFormula(text) : { problem: `Not a colour this tool can read: ${text}` };
  }
  if (hint === 'boolean') {
    if (text === 'true' || text === 'false') return { value: { kind: 'boolean', value: text === 'true' } };
    return { problem: `Not true or false: ${text}` };
  }
  if (NUMBER_HINTS.has(hint)) return readNumberText(text, hint);
  if (STRING_HINTS.has(hint)) return { value: { kind: 'string', value: text } };
  if (COMPOSITE_HINTS.has(hint)) return { problem: COMPOSITE };
  return { value: guessLiteral(text, false) };
}

/** No declared type: a colour if it reads as one, then a number, otherwise text. */
function guessLiteral(text: string, booleans: boolean): ImportLiteral {
  const color = parseColor(text);
  if (color) return { kind: 'color', color };
  const n = parseNumber(text);
  if (n && n.ok) return n.percent ? { kind: 'number', value: n.value, percent: true } : { kind: 'number', value: n.value };
  if (booleans && (text === 'true' || text === 'false')) return { kind: 'boolean', value: text === 'true' };
  return { kind: 'string', value: text };
}

function tokenType(hint: string, values: Record<string, ImportValue>): TokenType | null {
  const declared = hintType(hint);
  if (declared) {
    // "fontWeights: Bold" was read as text; trust the value over the name of the type.
    const first = values[''];
    return first && first.kind !== 'ref' && first.kind !== 'formula' && first.kind !== declared ? first.kind : declared;
  }
  for (const mode of Object.keys(values)) {
    const v = values[mode];
    if (v.kind !== 'ref' && v.kind !== 'formula') return v.kind;
  }
  return null;
}

/** The colour change a Tokens Studio token carries beside its value. */
function readModifier(token: Obj): Modifier | undefined {
  const ext = isObj(token.$extensions) ? token.$extensions : null;
  const studio = ext && isObj(ext['studio.tokens']) ? (ext['studio.tokens'] as Obj) : null;
  const modify = studio && isObj(studio.modify) ? studio.modify : null;
  if (!modify || (typeof modify.value !== 'string' && typeof modify.value !== 'number')) return undefined;
  const type = modify.type;
  if (type !== 'lighten' && type !== 'darken' && type !== 'mix' && type !== 'alpha') return undefined;
  const out: Modifier = { type, amount: String(modify.value), space: typeof modify.space === 'string' ? modify.space : 'lch' };
  if (typeof modify.color === 'string') out.color = modify.color;
  return out;
}

function readThemes(root: Obj): ParsedTheme[] {
  const out: ParsedTheme[] = [];
  if (!Array.isArray(root.$themes)) return out;
  for (const raw of root.$themes) {
    if (!isObj(raw) || typeof raw.name !== 'string' || !isObj(raw.selectedTokenSets)) continue;
    const sets: ParsedTheme['sets'] = {};
    for (const set of Object.keys(raw.selectedTokenSets)) {
      const state = raw.selectedTokenSets[set];
      if (state === 'enabled' || state === 'source') sets[set] = state;
    }
    out.push({ name: raw.name, group: typeof raw.group === 'string' ? raw.group : '', sets });
  }
  return out;
}

function parseJson(text: string): ParsedFile {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (err) {
    throw new Error(`This is not valid JSON. ${err instanceof Error ? err.message : ''}`.trim());
  }
  if (!isObj(root)) throw new Error('The JSON has to be an object with token groups in it.');

  const tokens: ParsedToken[] = [];
  const styles: ParsedStyleToken[] = [];
  const extras: ImportExtra[] = [];
  const problems: Problem[] = [];
  const modes: string[] = [];
  let borders = 0;
  let dtcg = 0;
  let studio = 0;

  const add = (path: string[], raw: unknown, hint: string, description: unknown, modeValues: Obj | null, modify?: Modifier) => {
    const name = path.join('/');
    const note = typeof description === 'string' ? description : '';
    if (STYLE_HINTS.has(hint) || (typeof raw === 'string' && looksLikeGradient(raw))) {
      const style = STYLE_HINTS.has(hint) ? readStyle(hint, raw) : gradientFromCss(raw as string) || 'Is a gradient this tool cannot read';
      if (typeof style === 'string') problems.push({ name, reason: style });
      else styles.push({ path, description: note, style });
      return;
    }
    if (hint === 'border' && !(typeof raw === 'string')) {
      const border = readBorder(raw);
      if (!border) {
        problems.push({ name, reason: 'Has neither a colour nor a width' });
        return;
      }
      // Figma has no border style, so a border becomes the two variables that describe it.
      borders++;
      if (border.color !== '') add(path.concat('color'), border.color, 'color', description, null);
      if (border.width !== '') add(path.concat('width'), border.width, 'borderwidth', description, null);
      return;
    }
    const base = readJsonValue(raw, hint, modify);
    if ('problem' in base) {
      problems.push({ name, reason: base.problem });
      if (/^Uses the unit/.test(base.problem)) extras.push({ ref: path.join('.'), text: isObj(raw) ? `${raw.value}${raw.unit}` : String(raw) });
      return;
    }
    const values: Record<string, ImportValue> = { '': base.value };
    if (modeValues) {
      for (const mode of Object.keys(modeValues)) {
        if (mode === '') continue;
        const other = readJsonValue(modeValues[mode], hint);
        if ('problem' in other) {
          problems.push({ name: `${name} (${mode})`, reason: other.problem });
          continue;
        }
        values[mode] = other.value;
        if (modes.indexOf(mode) === -1) modes.push(mode);
      }
    }
    tokens.push({ path, type: tokenType(hint, values), hint, description: note, values });
  };

  const walk = (node: Obj, path: string[], inherited: string) => {
    for (const key of Object.keys(node)) {
      if (key.charAt(0) === '$') continue;
      const child = node[key];
      const here = path.concat(key);
      if (!isObj(child)) {
        problems.push({ name: here.join('/'), reason: 'Not a token: it has no value field' });
        continue;
      }
      if (own(child, '$value')) {
        dtcg++;
        const ext = isObj(child.$extensions) && isObj(child.$extensions.mode) ? child.$extensions.mode : null;
        add(here, child.$value, typeof child.$type === 'string' ? child.$type.toLowerCase() : inherited, child.$description, ext, readModifier(child));
      } else if (own(child, 'value') && (!isObj(child.value) || typeof child.type === 'string')) {
        studio++;
        add(here, child.value, typeof child.type === 'string' ? child.type.toLowerCase() : inherited, child.description, null, readModifier(child));
      } else {
        walk(child, here, typeof child.$type === 'string' ? child.$type.toLowerCase() : inherited);
      }
    }
  };
  walk(root, [], '');

  const groups: string[] = [];
  for (const t of tokens) if (t.path.length > 1 && groups.indexOf(t.path[0]) === -1) groups.push(t.path[0]);
  const meta = isObj(root.$metadata) ? root.$metadata : {};
  const listed = Array.isArray(meta.tokenSetOrder) ? meta.tokenSetOrder.filter((x): x is string => typeof x === 'string') : [];
  const setOrder = listed.concat(Object.keys(root).filter((k) => k.charAt(0) !== '$' && listed.indexOf(k) === -1));
  const themes = readThemes(root);
  return { format: themes.length > 0 || (studio > 0 && dtcg === 0) ? 'studio' : 'dtcg', tokens, styles, extras, themes, setOrder, borders, modes, groups, problems };
}

interface CssRule {
  prelude: string;
  declarations: Array<{ name: string; value: string }>;
  rules: CssRule[];
}

/** Splits CSS into nested rules and their declarations. Knows about strings, comments and brackets, nothing more. */
function readCssRules(source: string): CssRule {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const root: CssRule = { prelude: '', declarations: [], rules: [] };
  const stack: CssRule[] = [root];
  let buf = '';
  let quote = '';
  let depth = 0;
  const flush = () => {
    const decl = buf.trim();
    buf = '';
    const colon = decl.indexOf(':');
    if (colon <= 0) return;
    stack[stack.length - 1].declarations.push({ name: decl.slice(0, colon).trim(), value: decl.slice(colon + 1).trim() });
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quote) {
      buf += ch;
      if (ch === '\\') buf += text.charAt(++i);
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === '(') {
      depth++;
      buf += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      buf += ch;
    } else if (depth > 0) {
      buf += ch;
    } else if (ch === '{') {
      const rule: CssRule = { prelude: buf.trim(), declarations: [], rules: [] };
      buf = '';
      stack[stack.length - 1].rules.push(rule);
      stack.push(rule);
    } else if (ch === '}') {
      flush();
      if (stack.length > 1) stack.pop();
    } else if (ch === ';') {
      flush();
    } else {
      buf += ch;
    }
  }
  flush();
  return root;
}

/** The mode a rule's custom properties belong to: '' for the default, a name, or null when the rule is not a theme. */
function cssMode(prelude: string): string | null {
  const p = prelude.trim();
  if (p === '') return '';
  if (p.charAt(0) === '@') {
    const scheme = /prefers-color-scheme\s*:\s*(dark|light)/i.exec(p);
    if (scheme) return scheme[1].toLowerCase();
    // @theme, @layer, @supports and other wrappers do not choose a mode.
    return '';
  }
  let found: string | null = null;
  for (const part of p.split(',')) {
    const sel = part.trim();
    const attr = /\[data-(?:theme|mode|color-scheme|color-mode)\s*[~|^$*]?=\s*["']?([^"'\]]+)["']?\s*\]/i.exec(sel);
    if (attr) return attr[1].trim();
    const cls = /^(?::root|html|body)?\.(dark|light)$/i.exec(sel);
    if (cls) return cls[1].toLowerCase();
    if (/^(?::root|html|body|\*|:host)$/i.test(sel)) found = '';
  }
  return found;
}

function readCssValue(raw: string): Read {
  const text = raw.replace(/\s*!important\s*$/i, '').trim();
  if (text === '') return { problem: 'Has no value' };
  const ref = /^var\(\s*(--[^\s,)]+)\s*(?:,[\s\S]*)?\)$/.exec(text);
  if (ref) return { value: { kind: 'ref', ref: ref[1] } };
  if (/^(?:calc|min|max|clamp|round|color-mix)\(/i.test(text)) return readFormula(text);
  if (/var\(/.test(text)) return /^[a-z-]+\(/i.test(text) ? readFormula(text) : { problem: 'Holds several values at once; a Figma variable holds one' };
  // One quoted string loses its quotes: "Geist" is the text Geist.
  const quoted = /^(["'])((?:\\[\s\S]|(?!\1)[^\\])*)\1$/.exec(text);
  if (quoted) return { value: { kind: 'string', value: quoted[2].replace(/\\([\s\S])/g, '$1') } };
  return { value: guessLiteral(text, true) };
}

function parseCss(text: string): ParsedFile {
  const problems: Problem[] = [];
  const modes: string[] = [];
  const byName = new Map<string, ParsedToken>();
  const tokens: ParsedToken[] = [];
  const styles: ParsedStyleToken[] = [];

  const visit = (rule: CssRule, outer: string) => {
    const self = cssMode(rule.prelude);
    const custom = rule.declarations.filter((d) => d.name.indexOf('--') === 0);
    // A wrapper that names no mode keeps the mode of whatever it sits in.
    const mode = self === '' ? outer : self;
    if (mode === null) {
      if (custom.length > 0) problems.push({ name: rule.prelude, reason: 'Custom properties outside :root and [data-theme] blocks are not read' });
    } else {
      for (const decl of custom) {
        // A shadow or a gradient holds more than a variable can, but Figma has a style for each.
        const shadows = /shadow|elevation/i.test(decl.name) ? shadowFromCss(decl.value) : null;
        const composite: ParsedStyle | null = shadows ? { kind: 'effect', shadows } : gradientFromCss(decl.value);
        if (composite) {
          if (mode === '') styles.push({ path: [decl.name], description: '', style: composite });
          else problems.push({ name: `${decl.name} (${mode})`, reason: 'A style holds one value, so only the one from :root is used' });
          continue;
        }
        const read = readCssValue(decl.value);
        if ('problem' in read) {
          problems.push({ name: mode === '' ? decl.name : `${decl.name} (${mode})`, reason: read.problem });
          continue;
        }
        let token = byName.get(decl.name);
        if (!token) {
          token = { path: [decl.name], type: null, hint: '', description: '', values: {} };
          byName.set(decl.name, token);
          tokens.push(token);
        }
        token.values[mode] = read.value;
        if (mode !== '' && modes.indexOf(mode) === -1) modes.push(mode);
      }
    }
    for (const child of rule.rules) visit(child, mode === null ? '' : mode);
  };
  visit(readCssRules(text), '');

  for (const token of tokens) token.type = tokenType('', token.values);
  return { format: 'css', tokens, styles, extras: [], themes: [], setOrder: [], borders: 0, modes, groups: [], problems };
}

/** Reads a token file. Throws a plain sentence when the text is neither JSON nor CSS with custom properties. */
export function parseTokens(input: string): ParsedFile {
  const text = input.replace(/^\uFEFF/, '').trim();
  if (text === '') throw new Error('There is nothing to read yet.');
  // CSS never opens with a brace, so one at the start means JSON.
  if (text.charAt(0) === '{' || text.charAt(0) === '[') return parseJson(text);
  if (/--[\w-]+\s*:/.test(text)) return parseCss(text);
  throw new Error('This is neither token JSON nor CSS with custom properties.');
}

export type GroupLayout = 'name' | 'collections' | 'modes' | 'themes';
export type CssSplit = 'every' | 'first' | 'none';

export interface ArrangeOptions {
  /**
   * What the top-level JSON groups turn into: part of each name, one collection each, or one mode each. "themes"
   * follows the file's own themes: each theme group is a collection and each of its themes a mode.
   */
  layout: GroupLayout;
  /** Where tokens go when the layout does not name a collection for them. */
  collection: { id?: string; name: string };
  /** How dashes in CSS names become Figma groups. */
  cssSplit: CssSplit;
}

/** "--color-brand-500" as a Figma name: "color/brand/500", "color/brand-500" or "color-brand-500". */
export function cssVariableName(property: string, split: CssSplit): string {
  const bare = property.replace(/^--/, '');
  if (split === 'none') return bare;
  if (split === 'first') {
    const dash = bare.indexOf('-');
    return dash > 0 ? `${bare.slice(0, dash)}/${bare.slice(dash + 1)}` : bare;
  }
  return bare.split('-').filter(Boolean).join('/');
}

export interface Arranged {
  groups: ImportGroup[];
  styles: ImportStyle[];
  problems: Problem[];
}

/** Turns a parsed file into named tokens grouped by the collection they will be written to. */
export function arrange(file: ParsedFile, options: ArrangeOptions): Arranged {
  const problems: Problem[] = [];
  const fallback: ImportGroup = { collectionId: options.collection.id, collection: options.collection.name, tokens: [] };
  const named = new Map<string, ImportGroup>();
  const groups: ImportGroup[] = [];
  const merged = new Map<string, ImportToken>();
  const renamed = new Set<string>();
  const css = file.format === 'css';
  const themed = options.layout === 'themes' && file.themes.length > 0;
  const layout: GroupLayout = css ? 'name' : options.layout === 'themes' && !themed ? 'collections' : options.layout;

  const groupFor = (collection: string): ImportGroup => {
    let group = named.get(collection);
    if (!group) {
      group = { collection, tokens: [] };
      named.set(collection, group);
      groups.push(group);
    }
    return group;
  };
  const splits = (path: string[]) => layout !== 'name' && path.length > 1;
  /** The Figma name for a token, without the group that turned into a collection or a mode. */
  const nameFor = (path: string[]): string => {
    const written = css ? cssVariableName(path[0], options.cssSplit) : (splits(path) ? path.slice(1) : path).join('/');
    const name = safeVariableName(written);
    if (name !== written && name !== '' && !renamed.has(name)) {
      renamed.add(name);
      problems.push({ name, reason: 'Renamed: Figma names cannot hold dots or braces' });
    }
    return name;
  };

  /** Adds one more mode to a token that several sets or groups share. A later set wins over an earlier one. */
  const addMode = (group: ImportGroup, token: ParsedToken, mode: string, ref: string) => {
    const name = nameFor(token.path);
    const key = `${group.collection}\n${name}`;
    const existing = merged.get(key);
    const target: ImportToken = existing || { name, refs: [], type: token.type, hint: token.hint, description: token.description, values: {}, loose: false };
    if (!existing) {
      merged.set(key, target);
      group.tokens.push(target);
    }
    if (target.refs.indexOf(ref) === -1) target.refs.push(ref);
    if (target.type === null) target.type = token.type;
    if (target.description === '') target.description = token.description;
    for (const from of Object.keys(token.values)) {
      const slot = from === '' ? mode : from;
      if (from === '' || !(slot in target.values)) target.values[slot] = token.values[from];
    }
  };

  if (themed) {
    const rank = (set: string) => (file.setOrder.indexOf(set) === -1 ? file.setOrder.length : file.setOrder.indexOf(set));
    const bySet = new Map<string, ParsedToken[]>();
    for (const token of file.tokens) {
      const list = bySet.get(token.path[0]);
      if (list) list.push(token);
      else bySet.set(token.path[0], [token]);
    }
    const used = new Set<string>();
    for (const theme of file.themes) for (const set of Object.keys(theme.sets)) if (theme.sets[set] === 'enabled') used.add(set);
    // Sets a theme only reads from hold the values underneath. They come first, one collection each.
    const sources = Array.from(bySet.keys())
      .filter((set) => !used.has(set) && file.themes.some((t) => t.sets[set] === 'source'))
      .sort((a, b) => rank(a) - rank(b));
    for (const set of sources) {
      for (const token of bySet.get(set) || []) {
        groupFor(set).tokens.push({ name: nameFor(token.path), refs: [token.path.join('.')], type: token.type, hint: token.hint, description: token.description, values: token.values, loose: false });
      }
    }
    for (const theme of file.themes) {
      const group = groupFor(theme.group || 'Theme');
      const sets = Object.keys(theme.sets)
        .filter((set) => theme.sets[set] === 'enabled' && bySet.has(set))
        .sort((a, b) => rank(a) - rank(b));
      for (const set of sets) for (const token of bySet.get(set) || []) addMode(group, token, theme.name, token.path.join('.'));
    }
    bySet.forEach((tokens, set) => {
      if (!used.has(set) && sources.indexOf(set) === -1) problems.push({ name: `${set} (${tokens.length})`, reason: 'No theme turns this token set on' });
    });
  } else {
    for (const token of file.tokens) {
      const ref = css ? token.path[0] : token.path.join('.');
      if (layout === 'modes' && splits(token.path)) {
        // Every top-level group is a mode: "light.color.bg" and "dark.color.bg" are one variable with two values.
        addMode(fallback, token, token.path[0], ref);
        continue;
      }
      const item: ImportToken = { name: nameFor(token.path), refs: [ref], type: token.type, hint: token.hint, description: token.description, values: token.values, loose: css };
      if (layout === 'collections' && splits(token.path)) groupFor(token.path[0]).tokens.push(item);
      else fallback.tokens.push(item);
    }
  }
  if (fallback.tokens.length > 0) groups.unshift(fallback);

  const styles: ImportStyle[] = [];
  const taken = new Map<string, ImportStyle>();
  for (const s of file.styles) {
    const name = nameFor(s.path);
    const key = `${s.style.kind === 'same' ? 'same' : s.style.kind}\n${name}`;
    const first = taken.get(key);
    const ref = css ? s.path[0] : s.path.join('.');
    if (first) {
      // The same style in a light and a dark group: a style has no modes, its variables do.
      first.refs.push(ref);
      problems.push({ name: s.path.join('/'), reason: `A style holds one value, so the one from ${first.from} is used` });
      continue;
    }
    const style: ImportStyle = { name, refs: [ref], from: s.path[0], description: s.description, style: s.style };
    taken.set(key, style);
    styles.push(style);
  }
  return { groups, styles, problems };
}
