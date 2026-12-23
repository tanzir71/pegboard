// Turns a TokenSet into file text: design-token JSON, CSS custom properties, SCSS or a Tailwind theme.
// Pure functions only, so every format is covered by unit tests.
import { camelCase, kebabCase, num, rgbToHex, rgbToHsl, snakeCase, type RGBA } from '@ofp/shared';
import type { TextStyleToken, Token, TokenCollection, TokenSet, TokenValue } from './model';
import { rgbToOklch } from './oklch';

export type OutputFormat = 'dtcg' | 'css' | 'scss' | 'tailwind';
export type ColorFormat = 'hex' | 'rgb' | 'hsl' | 'oklch';
export type NameCase = 'kebab' | 'camel' | 'snake';

export interface FormatOptions {
  format: OutputFormat;
  colorFormat: ColorFormat;
  nameCase: NameCase;
  units: 'px' | 'rem';
  /** Write references to other variables as var() or {alias} instead of the resolved value. */
  keepAliases: boolean;
}

export interface FormattedFile {
  name: string;
  text: string;
  /** Tokens that could not be written, with the reason. Shown to the user, never dropped silently. */
  skipped: string[];
}

export const DEFAULT_OPTIONS: FormatOptions = { format: 'css', colorFormat: 'hex', nameCase: 'kebab', units: 'px', keepAliases: true };

const CASE: Record<NameCase, (s: string) => string> = { kebab: kebabCase, camel: camelCase, snake: snakeCase };

export function countTokens(set: TokenSet): number {
  return set.collections.reduce((sum, c) => sum + c.tokens.length, 0) + set.textStyles.length;
}

export function formatColor(color: RGBA, format: ColorFormat): string {
  const alpha = color.a < 1 ? num(color.a, 3) : '';
  if (format === 'hex') return rgbToHex(color);
  if (format === 'rgb') {
    const c = [color.r, color.g, color.b].map((v) => Math.round(v * 255)).join(' ');
    return alpha ? `rgb(${c} / ${alpha})` : `rgb(${c})`;
  }
  if (format === 'hsl') {
    const hsl = rgbToHsl(color);
    const c = `${num(hsl.h, 1)} ${num(hsl.s * 100, 1)}% ${num(hsl.l * 100, 1)}%`;
    return alpha ? `hsl(${c} / ${alpha})` : `hsl(${c})`;
  }
  const lch = rgbToOklch(color);
  const c = `${num(lch.l * 100, 2)}% ${num(lch.c, 4)} ${num(lch.h, 2)}`;
  return alpha ? `oklch(${c} / ${alpha})` : `oklch(${c})`;
}

type NumberKind = 'opacity' | 'unitless' | 'length';

function numberKind(token: Token): NumberKind {
  const scopes = token.scopes;
  if (scopes.length > 0 && scopes.every((s) => s === 'OPACITY')) return 'opacity';
  if (scopes.length > 0 && scopes.every((s) => s === 'FONT_WEIGHT')) return 'unitless';
  return 'length';
}

function formatNumber(token: Token, value: number, units: 'px' | 'rem'): string {
  const kind = numberKind(token);
  if (kind === 'opacity') return num(value / 100, 3);
  if (kind === 'unitless' || value === 0) return num(value, 3);
  return units === 'rem' ? `${num(value / 16, 4)}rem` : `${num(value, 3)}px`;
}

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function findToken(set: TokenSet, collection: string, name: string): { collection: TokenCollection; token: Token } | null {
  for (const c of set.collections) {
    if (collection && c.name !== collection) continue;
    const token = c.tokens.find((t) => t.name === name);
    if (token) return { collection: c, token };
  }
  return null;
}

/** Follows aliases to a concrete value. Uses the mode with the same name in the target collection, or its default. */
export function resolveValue(set: TokenSet, value: TokenValue | undefined, modeName: string, depth = 0): TokenValue | null {
  if (!value) return null;
  if (value.kind !== 'alias') return value;
  if (depth > 12) return null;
  const hit = findToken(set, value.collection, value.name);
  if (!hit) return null;
  const mode = hit.collection.modes.find((m) => m.name === modeName);
  const modeId = mode ? mode.id : hit.collection.defaultModeId;
  return resolveValue(set, hit.token.values[modeId], modeName, depth + 1);
}

/** Names that appear in more than one collection get the collection name in front so nothing overwrites anything. */
function clashingNames(set: TokenSet): Set<string> {
  const seen = new Set<string>();
  const clash = new Set<string>();
  for (const c of set.collections) {
    for (const t of c.tokens) {
      if (seen.has(t.name)) clash.add(t.name);
      seen.add(t.name);
    }
  }
  return clash;
}

interface Namer {
  (collection: string, name: string): string;
}

function makeNamer(set: TokenSet, nameCase: NameCase): Namer {
  const clash = clashingNames(set);
  return (collection, name) => CASE[nameCase](clash.has(name) ? `${collection} ${name}` : name);
}

interface Line {
  name: string;
  value: string;
  token: Token;
}

/** One list of name/value lines per mode. Non-default modes only carry the tokens whose value differs. */
function linesByMode(set: TokenSet, options: FormatOptions, ref: (name: string) => string, skipped: string[]) {
  const namer = makeNamer(set, options.nameCase);
  const base: Line[] = [];
  const overrides = new Map<string, Line[]>();

  const render = (collection: TokenCollection, token: Token, modeId: string, modeName: string): string | null => {
    const raw = token.values[modeId];
    if (!raw) return null;
    if (raw.kind === 'alias' && options.keepAliases && findToken(set, raw.collection, raw.name)) {
      const target = findToken(set, raw.collection, raw.name);
      return ref(namer(target ? target.collection.name : raw.collection, raw.name));
    }
    const value = resolveValue(set, raw, modeName);
    if (!value || value.kind === 'alias') return null;
    if (value.kind === 'color') return formatColor(value.color, options.colorFormat);
    if (value.kind === 'number') return formatNumber(token, value.value, options.units);
    if (value.kind === 'string') return quote(value.value);
    return null;
  };

  for (const collection of set.collections) {
    const defaultMode = collection.modes.find((m) => m.id === collection.defaultModeId) || collection.modes[0];
    if (!defaultMode) continue;
    for (const token of collection.tokens) {
      const name = namer(collection.name, token.name);
      if (token.type === 'boolean') {
        skipped.push(`${token.name}: boolean variables have no CSS value`);
        continue;
      }
      const value = render(collection, token, defaultMode.id, defaultMode.name);
      if (value === null) {
        skipped.push(`${token.name}: the variable it points to is not in this export`);
        continue;
      }
      base.push({ name, value, token });
      for (const mode of collection.modes) {
        if (mode.id === defaultMode.id) continue;
        const other = render(collection, token, mode.id, mode.name);
        if (other === null || other === value) continue;
        const list = overrides.get(mode.name) || [];
        list.push({ name, value: other, token });
        overrides.set(mode.name, list);
      }
    }
  }
  return { base, overrides };
}

function textStyleDecls(style: TextStyleToken, units: 'px' | 'rem'): string[] {
  const size = units === 'rem' ? `${num(style.fontSize / 16, 4)}rem` : `${num(style.fontSize, 2)}px`;
  return [
    `font-family: ${quote(style.fontFamily)}`,
    `font-size: ${size}`,
    `font-weight: ${style.fontWeight}`,
    `line-height: ${style.lineHeight}`,
    `letter-spacing: ${style.letterSpacing}`,
  ];
}

function toCss(set: TokenSet, options: FormatOptions): FormattedFile {
  const skipped: string[] = [];
  const { base, overrides } = linesByMode(set, options, (n) => `var(--${n})`, skipped);
  const out: string[] = [];
  if (base.length > 0) out.push(':root {', ...base.map((l) => `  --${l.name}: ${l.value};`), '}');
  overrides.forEach((lines, mode) => {
    out.push('', `[data-theme="${kebabCase(mode)}"] {`, ...lines.map((l) => `  --${l.name}: ${l.value};`), '}');
  });
  for (const style of set.textStyles) {
    out.push('', `.text-${kebabCase(style.name)} {`, ...textStyleDecls(style, options.units).map((d) => `  ${d};`), '}');
  }
  return { name: 'tokens.css', text: out.join('\n').trim() + '\n', skipped };
}

function toScss(set: TokenSet, options: FormatOptions): FormattedFile {
  const skipped: string[] = [];
  const { base, overrides } = linesByMode(set, options, (n) => `$${n}`, skipped);
  const out: string[] = base.map((l) => `$${l.name}: ${l.value};`);
  overrides.forEach((lines, mode) => {
    out.push('', `$${CASE[options.nameCase](`mode ${mode}`)}: (`, ...lines.map((l) => `  ${quote(l.name)}: ${l.value},`), ');');
  });
  for (const style of set.textStyles) {
    out.push('', `@mixin text-${kebabCase(style.name)} {`, ...textStyleDecls(style, options.units).map((d) => `  ${d};`), '}');
  }
  return { name: '_tokens.scss', text: out.join('\n').trim() + '\n', skipped };
}

const TAILWIND_SCOPES: Array<[string, string]> = [
  ['CORNER_RADIUS', 'radius'],
  ['FONT_SIZE', 'text'],
  ['FONT_WEIGHT', 'font-weight'],
  ['LINE_HEIGHT', 'leading'],
  ['LETTER_SPACING', 'tracking'],
  ['OPACITY', 'opacity'],
  ['FONT_FAMILY', 'font'],
];

/** The Tailwind v4 theme namespace a token belongs to: --color-*, --spacing-*, --radius-* and so on. */
export function tailwindNamespace(token: Token): string {
  if (token.type === 'color') return 'color';
  for (const [scope, namespace] of TAILWIND_SCOPES) {
    if (token.scopes.length > 0 && token.scopes.every((s) => s === scope)) return namespace;
  }
  return token.type === 'string' ? 'font' : 'spacing';
}

function toTailwind(set: TokenSet, options: FormatOptions): FormattedFile {
  const skipped: string[] = [];
  const kebab: FormatOptions = { ...options, nameCase: 'kebab' };
  const byName = new Map<string, Token>();
  for (const c of set.collections) for (const t of c.tokens) byName.set(t.name, t);
  const prefixed = (line: Line) => {
    const ns = tailwindNamespace(line.token);
    // "color/red/500" already says colour; do not write --color-color-red-500.
    return line.name.indexOf(`${ns}-`) === 0 ? line.name : `${ns}-${line.name}`;
  };
  // References need the namespace of the variable they point to, so resolve names after the first pass.
  const marker = (n: string) => `var(--@@${n}@@)`;
  const { base, overrides } = linesByMode(set, kebab, marker, skipped);
  const names = new Map<string, string>();
  for (const line of base) names.set(line.name, prefixed(line));
  const fix = (value: string) => value.replace(/@@(.+?)@@/g, (_m, n: string) => names.get(n) || n);
  const out: string[] = ['@theme {', ...base.map((l) => `  --${prefixed(l)}: ${fix(l.value)};`), '}'];
  overrides.forEach((lines, mode) => {
    out.push('', '@layer base {', `  [data-theme="${kebabCase(mode)}"] {`, ...lines.map((l) => `    --${prefixed(l)}: ${fix(l.value)};`), '  }', '}');
  });
  for (const style of set.textStyles) {
    out.push('', `@utility text-${kebabCase(style.name)} {`, ...textStyleDecls(style, options.units).map((d) => `  ${d};`), '}');
  }
  return { name: 'theme.css', text: out.join('\n').trim() + '\n', skipped };
}

type Json = { [key: string]: Json | string | number | boolean };

function setPath(root: Json, path: string[], leaf: Json): void {
  let node = root;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const next = node[key];
    if (typeof next !== 'object' || next === null || '$value' in next) node[key] = {};
    node = node[key] as Json;
  }
  node[path[path.length - 1]] = leaf;
}

function toDtcg(set: TokenSet, options: FormatOptions): FormattedFile {
  const skipped: string[] = [];
  const root: Json = {};
  const dtcgValue = (token: Token, raw: TokenValue | undefined, modeName: string): string | number | boolean | null => {
    if (!raw) return null;
    if (raw.kind === 'alias' && options.keepAliases) {
      const target = findToken(set, raw.collection, raw.name);
      if (target) return `{${[target.collection.name, ...raw.name.split('/')].join('.')}}`;
    }
    const value = resolveValue(set, raw, modeName);
    if (!value || value.kind === 'alias') return null;
    if (value.kind === 'color') return formatColor(value.color, options.colorFormat);
    if (value.kind === 'number') return numberKind(token) === 'length' ? formatNumber(token, value.value, options.units) : Number(formatNumber(token, value.value, options.units));
    return value.value;
  };
  const dtcgType = (token: Token): string => {
    if (token.type === 'color') return 'color';
    if (token.type === 'number') return numberKind(token) === 'length' ? 'dimension' : 'number';
    if (token.type === 'string') return token.scopes.indexOf('FONT_FAMILY') !== -1 ? 'fontFamily' : 'string';
    return 'boolean';
  };
  for (const collection of set.collections) {
    const defaultMode = collection.modes.find((m) => m.id === collection.defaultModeId) || collection.modes[0];
    if (!defaultMode) continue;
    for (const token of collection.tokens) {
      const value = dtcgValue(token, token.values[defaultMode.id], defaultMode.name);
      if (value === null) {
        skipped.push(`${token.name}: the variable it points to is not in this export`);
        continue;
      }
      const leaf: Json = { $type: dtcgType(token), $value: value };
      if (token.description) leaf.$description = token.description;
      const modes: Json = {};
      for (const mode of collection.modes) {
        if (mode.id === defaultMode.id) continue;
        const other = dtcgValue(token, token.values[mode.id], mode.name);
        if (other !== null) modes[mode.name] = other;
      }
      if (Object.keys(modes).length > 0) leaf.$extensions = { mode: modes };
      setPath(root, [collection.name, ...token.name.split('/')], leaf);
    }
  }
  for (const style of set.textStyles) {
    setPath(root, ['typography', ...style.name.split('/')], {
      $type: 'typography',
      $value: {
        fontFamily: style.fontFamily,
        fontWeight: style.fontWeight,
        fontSize: `${num(style.fontSize, 2)}px`,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
      },
    });
  }
  return { name: 'tokens.json', text: JSON.stringify(root, null, 2) + '\n', skipped };
}

export function formatTokens(set: TokenSet, options: FormatOptions): FormattedFile {
  if (options.format === 'dtcg') return toDtcg(set, options);
  if (options.format === 'scss') return toScss(set, options);
  if (options.format === 'tailwind') return toTailwind(set, options);
  return toCss(set, options);
}
