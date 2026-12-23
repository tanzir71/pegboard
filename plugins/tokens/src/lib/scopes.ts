// Picks Figma variable scopes from a token's type, its declared type in the file and the words in its name.
// Scopes only decide which pickers show a variable, so an unsure guess falls back to ALL_SCOPES.
import { words } from '@ofp/shared';
import type { TokenType } from './model';

const ALL = ['ALL_SCOPES'];

const set = (...items: string[]) => {
  const s = new Set<string>();
  for (const i of items) s.add(i);
  return s;
};

/** Declared types (DTCG $type or Tokens Studio type, lower case) that say exactly where a number belongs. */
const NUMBER_HINTS = new Map<string, string>([
  ['borderradius', 'CORNER_RADIUS'],
  ['spacing', 'GAP'],
  ['sizing', 'WIDTH_HEIGHT'],
  ['borderwidth', 'STROKE_FLOAT'],
  ['opacity', 'OPACITY'],
  ['fontsizes', 'FONT_SIZE'],
  ['fontsize', 'FONT_SIZE'],
  ['fontweights', 'FONT_WEIGHT'],
  ['fontweight', 'FONT_WEIGHT'],
  ['lineheights', 'LINE_HEIGHT'],
  ['lineheight', 'LINE_HEIGHT'],
  ['letterspacing', 'LETTER_SPACING'],
  ['paragraphspacing', 'PARAGRAPH_SPACING'],
  ['paragraphindent', 'PARAGRAPH_INDENT'],
]);

const STRING_HINTS = new Map<string, string>([
  ['fontfamilies', 'FONT_FAMILY'],
  ['fontfamily', 'FONT_FAMILY'],
  ['fontweights', 'FONT_STYLE'],
  ['fontweight', 'FONT_STYLE'],
  ['fontstyle', 'FONT_STYLE'],
]);

const COLOR_WORDS: Array<[Set<string>, string[]]> = [
  [set('border', 'borders', 'stroke', 'outline', 'divider', 'separator', 'ring'), ['STROKE_COLOR']],
  [set('text', 'fg', 'foreground', 'label', 'heading', 'link', 'placeholder', 'caption'), ['TEXT_FILL']],
  [set('bg', 'background', 'surface', 'canvas', 'backdrop', 'overlay', 'fill'), ['FRAME_FILL', 'SHAPE_FILL']],
  [set('icon', 'icons'), ['SHAPE_FILL', 'STROKE_COLOR']],
  [set('shadow', 'shadows', 'glow'), ['EFFECT_COLOR']],
];

const STROKE = set('border', 'borders', 'stroke', 'outline', 'divider');
const RADIUS = set('radius', 'radii', 'rounded', 'corner', 'corners');
const EFFECT = set('blur', 'shadow', 'shadows', 'elevation', 'spread');
const GAP = set('space', 'spacing', 'gap', 'gaps', 'padding', 'pad', 'margin', 'inset', 'gutter');
const SIZE = set('size', 'sizes', 'sizing', 'width', 'height', 'w', 'h');

function numberScopes(w: string[]): string[] {
  const has = (...names: string[]) => names.some((n) => w.indexOf(n) !== -1);
  const any = (group: Set<string>) => w.some((x) => group.has(x));
  // Compound names first, so "letter-spacing" is not read as spacing and "font-size" not as size.
  if (has('font', 'text', 'type') && has('size', 'sizes')) return ['FONT_SIZE'];
  if ((has('line') && has('height')) || has('leading')) return ['LINE_HEIGHT'];
  if ((has('letter') && has('spacing')) || has('tracking')) return ['LETTER_SPACING'];
  if (has('paragraph') && has('spacing')) return ['PARAGRAPH_SPACING'];
  if (has('paragraph') && has('indent')) return ['PARAGRAPH_INDENT'];
  // "border-radius" is a radius, so radius is checked before stroke.
  if (any(RADIUS)) return ['CORNER_RADIUS'];
  if (has('opacity', 'alpha')) return ['OPACITY'];
  if (any(STROKE)) return ['STROKE_FLOAT'];
  if (has('weight', 'weights')) return ['FONT_WEIGHT'];
  if (any(EFFECT)) return ['EFFECT_FLOAT'];
  if (any(GAP)) return ['GAP'];
  if (any(SIZE)) return ['WIDTH_HEIGHT'];
  return ALL;
}

/** Scopes for a new variable. `hint` is the type written in the token file, if any. */
export function scopesFor(type: TokenType, name: string, hint = ''): string[] {
  const w = words(name);
  const key = hint.toLowerCase();
  if (type === 'color') {
    // The first word that names a role decides: "text/on-surface" is a text colour.
    for (const word of w) {
      for (const [group, scopes] of COLOR_WORDS) if (group.has(word)) return scopes.slice();
    }
    return ALL.slice();
  }
  if (type === 'number') {
    const hinted = NUMBER_HINTS.get(key);
    return hinted ? [hinted] : numberScopes(w).slice();
  }
  if (type === 'string') {
    const hinted = STRING_HINTS.get(key);
    if (hinted) return [hinted];
    const has = (...names: string[]) => names.some((n) => w.indexOf(n) !== -1);
    if (has('font', 'text', 'type') && has('style', 'weight')) return ['FONT_STYLE'];
    if (has('family', 'families', 'typeface', 'font', 'fonts')) return ['FONT_FAMILY'];
    return ALL.slice();
  }
  return ALL.slice();
}

/** True when a number variable only ever sets opacity. Figma keeps those as 0 to 100; token files write 0 to 1. */
export function isOpacityOnly(scopes: ReadonlyArray<string>): boolean {
  return scopes.length > 0 && scopes.every((s) => s === 'OPACITY');
}
