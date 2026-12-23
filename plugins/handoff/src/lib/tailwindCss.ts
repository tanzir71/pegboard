// The utilities that tailwind.ts writes, as plain CSS. The preview has no network and a downloaded page should open
// without a build, so both use this small stylesheet. It knows our own vocabulary and nothing more.
import { num } from '@ofp/shared';
import type { Decl } from './css';
import { FONT_SIZE, FONT_WEIGHT, LEADING_PX, LEADING_RATIO, RADIUS, SIMPLE, SPACING, TRACKING } from './tailwind';

const invert = (table: Record<string, string>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const key of Object.keys(table)) out[table[key]] = key;
  return out;
};
const STEPS = invert(SPACING);
const SIZES = invert(FONT_SIZE);
const WEIGHTS = invert(FONT_WEIGHT);
const LEADINGS = { ...invert(LEADING_RATIO) };
const LEADINGS_PX = invert(LEADING_PX);
const TRACKINGS = invert(TRACKING);
const RADII = invert(RADIUS);
const SIMPLE_CLASSES: Record<string, Decl> = {};
for (const prop of Object.keys(SIMPLE)) for (const value of Object.keys(SIMPLE[prop])) SIMPLE_CLASSES[SIMPLE[prop][value]] = [prop, value];

const LENGTHS: Record<string, string[]> = {
  w: ['width'],
  h: ['height'],
  size: ['width', 'height'],
  'min-w': ['min-width'],
  'max-w': ['max-width'],
  'min-h': ['min-height'],
  'max-h': ['max-height'],
  left: ['left'],
  top: ['top'],
  right: ['right'],
  bottom: ['bottom'],
  ml: ['margin-left'],
  mt: ['margin-top'],
  mr: ['margin-right'],
  mb: ['margin-bottom'],
  gap: ['gap'],
  'gap-x': ['column-gap'],
  'gap-y': ['row-gap'],
  p: ['padding'],
  px: ['padding-left', 'padding-right'],
  py: ['padding-top', 'padding-bottom'],
  pt: ['padding-top'],
  pr: ['padding-right'],
  pb: ['padding-bottom'],
  pl: ['padding-left'],
};
const CORNERS: Record<string, string> = { rounded: 'border-radius', 'rounded-tl': 'border-top-left-radius', 'rounded-tr': 'border-top-right-radius', 'rounded-br': 'border-bottom-right-radius', 'rounded-bl': 'border-bottom-left-radius' };
const EDGES: Record<string, string> = { border: 'border', 'border-t': 'border-top', 'border-r': 'border-right', 'border-b': 'border-bottom', 'border-l': 'border-left', outline: 'outline' };

/** Tailwind reads an underscore as a space, except inside url(). */
const spaced = (value: string) => value.replace(/url\([^)]*\)|_/g, (m) => (m === '_' ? ' ' : m));
const rem = (px: number) => (px === 0 ? '0' : `${num(px / 16, 4)}rem`);

function colour(value: string): string | null {
  if (value === 'white') return '#FFFFFF';
  if (value === 'black') return '#000000';
  if (value === 'transparent') return 'transparent';
  const m = /^\[(?:color:)?(.+)\]$/.exec(value);
  return m && !/^(length|url)/.test(m[1]) && !/^-?\d/.test(m[1]) ? spaced(m[1]) : null;
}

/** The declarations behind one utility, or null for a class this file does not know. */
export function classCss(cls: string): Decl[] | null {
  if (SIMPLE_CLASSES[cls]) return [SIMPLE_CLASSES[cls]];
  if (cls === 'truncate') return [['overflow', 'hidden'], ['text-overflow', 'ellipsis'], ['white-space', 'nowrap']];
  const free = /^\[([a-z-]+):(.+)\]$/.exec(cls);
  if (free) return [[free[1], spaced(free[2])]];
  const clamp = /^line-clamp-\[?(\d+)\]?$/.exec(cls);
  if (clamp) return [['display', '-webkit-box'], ['-webkit-box-orient', 'vertical'], ['-webkit-line-clamp', clamp[1]], ['overflow', 'hidden']];

  // "-ml-2" is "ml" and minus 2.
  const minus = cls.charAt(0) === '-';
  const split = (prefix: string): string | null => {
    const body = minus ? cls.slice(1) : cls;
    return body === prefix ? '' : body.indexOf(`${prefix}-`) === 0 ? body.slice(prefix.length + 1) : null;
  };

  for (const prefix of ['min-w', 'max-w', 'min-h', 'max-h', 'gap-x', 'gap-y', ...Object.keys(LENGTHS)]) {
    const rest = split(prefix);
    if (!rest) continue;
    const value = rest === 'full' ? '100%' : STEPS[rest] !== undefined ? (rest === 'px' ? '1px' : rem(Number(STEPS[rest]) * (minus ? -1 : 1))) : /^\[.+\]$/.test(rest) ? spaced(rest.slice(1, -1)) : null;
    if (value !== null) return LENGTHS[prefix].map((p): Decl => [p, value]);
  }
  for (const prefix of ['rounded-tl', 'rounded-tr', 'rounded-br', 'rounded-bl', 'rounded']) {
    const rest = split(prefix);
    if (!rest) continue;
    const value = rest === 'full' ? '9999px' : RADII[rest] ? rem(Number(RADII[rest])) : /^\[.+\]$/.test(rest) ? spaced(rest.slice(1, -1)) : null;
    if (value) return [[CORNERS[prefix], value]];
  }
  for (const prefix of ['border-t', 'border-r', 'border-b', 'border-l', 'border', 'outline']) {
    const rest = split(prefix);
    if (rest === null) continue;
    const prop = EDGES[prefix];
    if (rest === 'dashed') return [[`${prop}-style`, 'dashed']];
    const width = rest === '' ? '1px' : /^\d+$/.test(rest) ? `${rest}px` : (/^\[(\d[\d.]*px)\]$/.exec(rest) || [])[1];
    if (width) return prop === 'outline' ? [['outline-width', width], ['outline-style', 'solid']] : [[`${prop}-width`, width]];
    const c = colour(rest);
    if (c) return [[`${prop}-color`, c]];
  }
  const bg = split('bg');
  if (bg) {
    const image = /^\[(url\(.+\)|.*gradient\(.+)\]$/.exec(bg);
    if (image) return [[/^url/.test(image[1]) ? 'background-image' : 'background', spaced(image[1])]];
    const size = /^\[length:(.+)\]$/.exec(bg);
    if (size) return [['background-size', spaced(size[1])]];
    const c = colour(bg);
    if (c) return [['background-color', c]];
  }
  const text = split('text');
  if (text) {
    if (SIZES[text]) return [['font-size', rem(Number(SIZES[text]))]];
    const size = /^\[(?:length:)?((?:\d|var).*)\]$/.exec(text);
    if (size && (/^\d/.test(size[1]) || /length:/.test(text))) return [['font-size', size[1]]];
    const c = colour(text);
    if (c) return [['color', c]];
  }
  const font = split('font');
  if (font) {
    if (WEIGHTS[font]) return [['font-weight', WEIGHTS[font]]];
    const value = /^\[(.+)\]$/.exec(font);
    if (value) return [/^\d+$/.test(value[1]) ? ['font-weight', value[1]] : ['font-family', spaced(value[1]).replace(/,/g, ', ')]];
  }
  const leading = split('leading');
  if (leading) {
    const value = LEADINGS_PX[leading] ? rem(Number(LEADINGS_PX[leading])) : LEADINGS[leading] || (/^\[(.+)\]$/.exec(leading) || [])[1];
    if (value) return [['line-height', value]];
  }
  const tracking = split('tracking');
  if (tracking) {
    const value = TRACKINGS[tracking] || (/^\[(.+)\]$/.exec(tracking) || [])[1];
    if (value) return [['letter-spacing', value]];
  }
  const cols = split('grid-cols');
  if (cols) return [['grid-template-columns', /^\d+$/.test(cols) ? `repeat(${cols}, minmax(0, 1fr))` : spaced(cols.slice(1, -1))]];
  const opacity = split('opacity');
  if (opacity) return [['opacity', /^\d+$/.test(opacity) ? num(Number(opacity) / 100, 2) : opacity.slice(1, -1)]];
  const blend = split('mix-blend');
  if (blend) return [['mix-blend-mode', blend]];
  for (const [prefix, prop, wrap] of [
    ['backdrop-blur', 'backdrop-filter', 'blur'],
    ['blur', 'filter', 'blur'],
    ['rotate', 'transform', 'rotate'],
  ]) {
    const rest = split(prefix);
    if (rest) return [[prop, `${wrap}(${spaced(rest.slice(1, -1))})`]];
  }
  const shadow = split('shadow');
  if (shadow) return [['box-shadow', spaced(shadow.slice(1, -1))]];
  return null;
}

/** What Tailwind resets on every page, as far as our markup needs it. */
const BASE = `*, ::before, ::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid; }
h1, h2, h3, h4, h5, h6 { font-size: inherit; font-weight: inherit; }
a { color: inherit; text-decoration: inherit; }
ol, ul { list-style: none; }
img, svg { display: block; }
button, input, textarea { font: inherit; letter-spacing: inherit; color: inherit; background: transparent; border-radius: 0; }`;

const selector = (cls: string) => `.${cls.replace(/^-?\d/, (m) => m.replace(/\d/, (n) => `\\3${n} `)).replace(/[^A-Za-z0-9_\-\\ ]/g, (c) => `\\${c}`)}`;

/** A stylesheet for these classes, and the ones it could not write. */
export function utilitiesCss(classes: ReadonlyArray<string>): { css: string; unknown: string[] } {
  const unknown: string[] = [];
  const rules: Array<{ weight: number; text: string }> = [];
  for (const cls of classes) {
    const decls = classCss(cls);
    if (!decls) {
      unknown.push(cls);
      continue;
    }
    // A side has to come after the shorthand it refines, whatever order the classes were met in.
    const weight = /^-?(p[xytrbl]|gap-[xy]|rounded-[tb][lr]|border-[trbl])(-|$)/.test(cls) ? 1 : 0;
    rules.push({ weight, text: `${selector(cls)} { ${decls.map(([p, v]) => `${p}: ${v};`).join(' ')} }` });
  }
  const sorted = rules.filter((r) => r.weight === 0).concat(rules.filter((r) => r.weight === 1));
  return { css: `${BASE}\n${sorted.map((r) => r.text).join('\n')}\n`, unknown };
}
