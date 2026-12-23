// Reads token files into a neutral list: W3C design-token JSON, Tokens Studio JSON and CSS custom properties.
// Pure text in, plain data out. Anything that cannot become a Figma variable is listed as a problem, never dropped.
import { oklchToRgb } from './oklch';
import { parseColor, parseNumber } from './colorparse';
import type { TokenType } from './model';
import { safeVariableName, type ImportGroup, type ImportLiteral, type ImportToken, type ImportValue, type Problem } from './plan';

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

export interface ParsedFile {
  format: SourceFormat;
  tokens: ParsedToken[];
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
const COMPOSITE_HINTS = setOf('typography', 'shadow', 'boxshadow', 'border', 'gradient', 'transition', 'strokestyle', 'cubicbezier', 'composition');

function hintType(hint: string): TokenType | null {
  if (hint === 'color') return 'color';
  if (hint === 'boolean') return 'boolean';
  if (NUMBER_HINTS.has(hint)) return 'number';
  if (STRING_HINTS.has(hint)) return 'string';
  return null;
}

type Read = { value: ImportValue } | { problem: string };

const COMPOSITE = 'Holds several values at once; a Figma variable holds one';
const MIXED_REF = 'Mixes a reference with other text; only a whole-value reference can become an alias';

function readNumberText(text: string, hint: string): Read {
  const n = parseNumber(text);
  if (n && n.ok) return { value: n.percent ? { kind: 'number', value: n.value, percent: true } : { kind: 'number', value: n.value } };
  // Font weights may be names ("Bold"); those become text variables.
  if (!n && (hint === 'fontweights' || hint === 'fontweight') && text !== '') return { value: { kind: 'string', value: text } };
  if (n) return { problem: `Uses the unit "${n.unit}", which has no fixed pixel value` };
  return { problem: `Not a number: ${text}` };
}

/** One JSON value, read according to the declared type. */
function readJsonValue(raw: unknown, hint: string): Read {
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
  const ref = /^\{([^{}]+)\}$/.exec(text);
  if (ref) return { value: { kind: 'ref', ref: ref[1].trim() } };
  if (/\{[^{}]+\}/.test(text)) return { problem: MIXED_REF };
  if (hint === 'color') {
    const color = parseColor(text);
    return color ? { value: { kind: 'color', color } } : { problem: `Not a colour this tool can read: ${text}` };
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
    return first && first.kind !== 'ref' && first.kind !== declared ? first.kind : declared;
  }
  for (const mode of Object.keys(values)) {
    const v = values[mode];
    if (v.kind !== 'ref') return v.kind;
  }
  return null;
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
  const problems: Problem[] = [];
  const modes: string[] = [];
  let dtcg = 0;
  let studio = 0;

  const add = (path: string[], raw: unknown, hint: string, description: unknown, modeValues: Obj | null) => {
    const name = path.join('/');
    const base = readJsonValue(raw, hint);
    if ('problem' in base) {
      problems.push({ name, reason: base.problem });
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
    tokens.push({ path, type: tokenType(hint, values), hint, description: typeof description === 'string' ? description : '', values });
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
        add(here, child.$value, typeof child.$type === 'string' ? child.$type.toLowerCase() : inherited, child.$description, ext);
      } else if (own(child, 'value') && (!isObj(child.value) || typeof child.type === 'string')) {
        studio++;
        add(here, child.value, typeof child.type === 'string' ? child.type.toLowerCase() : inherited, child.description, null);
      } else {
        walk(child, here, typeof child.$type === 'string' ? child.$type.toLowerCase() : inherited);
      }
    }
  };
  walk(root, [], '');

  const groups: string[] = [];
  for (const t of tokens) if (t.path.length > 1 && groups.indexOf(t.path[0]) === -1) groups.push(t.path[0]);
  return { format: studio > 0 && dtcg === 0 ? 'studio' : 'dtcg', tokens, modes, groups, problems };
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
  if (/var\(/.test(text)) return { problem: MIXED_REF };
  if (/^(?:calc|min|max|clamp)\(/i.test(text)) return { problem: 'Is a formula; a Figma variable holds a plain value' };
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

  const visit = (rule: CssRule, outer: string) => {
    const self = cssMode(rule.prelude);
    const custom = rule.declarations.filter((d) => d.name.indexOf('--') === 0);
    // A wrapper that names no mode keeps the mode of whatever it sits in.
    const mode = self === '' ? outer : self;
    if (mode === null) {
      if (custom.length > 0) problems.push({ name: rule.prelude, reason: 'Custom properties outside :root and [data-theme] blocks are not read' });
    } else {
      for (const decl of custom) {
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
  return { format: 'css', tokens, modes, groups: [], problems };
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

export type GroupLayout = 'name' | 'collections' | 'modes';
export type CssSplit = 'every' | 'first' | 'none';

export interface ArrangeOptions {
  /** What the top-level JSON groups turn into: part of each name, one collection each, or one mode each. */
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

/** Turns a parsed file into named tokens grouped by the collection they will be written to. */
export function arrange(file: ParsedFile, options: ArrangeOptions): { groups: ImportGroup[]; problems: Problem[] } {
  const problems: Problem[] = [];
  const fallback: ImportGroup = { collectionId: options.collection.id, collection: options.collection.name, tokens: [] };
  const named = new Map<string, ImportGroup>();
  const groups: ImportGroup[] = [];
  const merged = new Map<string, ImportToken>();
  const renamed = new Set<string>();
  const css = file.format === 'css';
  const layout: GroupLayout = css ? 'name' : options.layout;

  const groupFor = (collection: string): ImportGroup => {
    let group = named.get(collection);
    if (!group) {
      group = { collection, tokens: [] };
      named.set(collection, group);
      groups.push(group);
    }
    return group;
  };

  for (const token of file.tokens) {
    const ref = css ? token.path[0] : token.path.join('.');
    const split = layout !== 'name' && token.path.length > 1;
    const written = css ? cssVariableName(token.path[0], options.cssSplit) : (split ? token.path.slice(1) : token.path).join('/');
    const name = safeVariableName(written);
    if (name !== written && name !== '' && !renamed.has(name)) {
      renamed.add(name);
      problems.push({ name, reason: 'Renamed: Figma names cannot hold dots or braces' });
    }

    if (layout === 'modes' && split) {
      // Every top-level group is a mode: "light.color.bg" and "dark.color.bg" are one variable with two values.
      const mode = token.path[0];
      const existing = merged.get(name);
      const target = existing || { name, refs: [], type: token.type, hint: token.hint, description: token.description, values: {}, loose: false };
      if (!existing) {
        merged.set(name, target);
        fallback.tokens.push(target);
      }
      target.refs.push(ref);
      if (target.type === null) target.type = token.type;
      if (target.description === '') target.description = token.description;
      for (const key of Object.keys(token.values)) {
        const slot = key === '' ? mode : key;
        if (key === '' || !(slot in target.values)) target.values[slot] = token.values[key];
      }
      continue;
    }
    const item: ImportToken = { name, refs: [ref], type: token.type, hint: token.hint, description: token.description, values: token.values, loose: css };
    if (layout === 'collections' && split) groupFor(token.path[0]).tokens.push(item);
    else fallback.tokens.push(item);
  }
  if (fallback.tokens.length > 0) groups.unshift(fallback);
  return { groups, problems };
}
