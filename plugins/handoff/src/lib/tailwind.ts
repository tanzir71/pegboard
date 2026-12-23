// Translates the CSS declarations from css.ts into Tailwind utility classes.
// A value that sits on Tailwind's default scale gets the scale class (16px padding is p-4);
// anything else gets an arbitrary value (w-[325px]). Colours are always written as arbitrary values,
// because a design's palette is not Tailwind's.
import { num } from '@ofp/shared';
import type { Decl } from './css';

export interface TailwindOptions {
  /** Unit used inside arbitrary values. Scale classes are rem-based in Tailwind either way. */
  units: 'px' | 'rem';
}

/** Tailwind's default spacing scale: pixels to step. */
export const SPACING: Record<string, string> = {
  0: '0', 1: 'px', 2: '0.5', 4: '1', 6: '1.5', 8: '2', 10: '2.5', 12: '3', 14: '3.5', 16: '4', 20: '5', 24: '6', 28: '7', 32: '8', 36: '9', 40: '10', 44: '11', 48: '12',
  56: '14', 64: '16', 80: '20', 96: '24', 112: '28', 128: '32', 144: '36', 160: '40', 176: '44', 192: '48', 208: '52', 224: '56', 240: '60', 256: '64', 288: '72', 320: '80', 384: '96',
};
export const FONT_SIZE: Record<string, string> = { 12: 'xs', 14: 'sm', 16: 'base', 18: 'lg', 20: 'xl', 24: '2xl', 30: '3xl', 36: '4xl', 48: '5xl', 60: '6xl', 72: '7xl', 96: '8xl', 128: '9xl' };
export const FONT_WEIGHT: Record<string, string> = { 100: 'thin', 200: 'extralight', 300: 'light', 400: 'normal', 500: 'medium', 600: 'semibold', 700: 'bold', 800: 'extrabold', 900: 'black' };
export const LEADING_PX: Record<string, string> = { 12: '3', 16: '4', 20: '5', 24: '6', 28: '7', 32: '8', 36: '9', 40: '10' };
export const LEADING_RATIO: Record<string, string> = { 1: 'none', 1.25: 'tight', 1.375: 'snug', 1.5: 'normal', 1.625: 'relaxed', 2: 'loose' };
export const TRACKING: Record<string, string> = { '-0.05em': 'tighter', '-0.025em': 'tight', '0.025em': 'wide', '0.05em': 'wider', '0.1em': 'widest' };
// Only the radius names that mean the same size in Tailwind 3 and 4.
export const RADIUS: Record<string, string> = { 6: 'md', 8: 'lg', 12: 'xl', 16: '2xl', 24: '3xl' };
const BORDER_WIDTH: Record<string, string> = { 1: '', 2: '-2', 4: '-4', 8: '-8' };

/** Pixels from "12px", "0" or "-4px"; null when the value is not a pixel length. */
function pixels(value: string): number | null {
  if (value === '0') return 0;
  const m = /^(-?\d*\.?\d+)px$/.exec(value);
  return m ? parseFloat(m[1]) : null;
}

/** Spaces are not allowed inside a class name: Tailwind reads an underscore as a space. */
function arbitrary(value: string): string {
  return value.replace(/,\s+/g, ',').replace(/\s+/g, '_');
}

function arbitraryLength(pxValue: number, units: 'px' | 'rem'): string {
  if (pxValue === 0) return '0px';
  return units === 'rem' ? `${num(pxValue / 16, 4)}rem` : `${num(pxValue, 2)}px`;
}

/** A spacing utility: space('w', 320) is "w-80", space('w', 325) is "w-[325px]", space('left', -4) is "-left-1". */
export function space(prefix: string, pxValue: number, units: 'px' | 'rem' = 'px'): string {
  const step = SPACING[String(Math.abs(pxValue))];
  if (step !== undefined) return pxValue < 0 ? `-${prefix}-${step}` : `${prefix}-${step}`;
  return `${prefix}-[${arbitraryLength(pxValue, units)}]`;
}

function lengthClass(prefix: string, value: string, units: 'px' | 'rem'): string {
  if (value === '100%') return `${prefix}-full`;
  const p = pixels(value);
  return p === null ? `${prefix}-[${arbitrary(value)}]` : space(prefix, p, units);
}

/** A colour utility: "bg-white", "text-[#12181F]", "border-[color:var(--line)]". */
export function colorClass(prefix: string, value: string): string {
  const v = value.toUpperCase();
  if (v === '#FFFFFF') return `${prefix}-white`;
  if (v === '#000000') return `${prefix}-black`;
  if (value === 'transparent') return `${prefix}-transparent`;
  if (/^#[0-9A-F]{6,8}$/.test(v)) return `${prefix}-[${v}]`;
  if (/^rgba?\(/.test(value)) return `${prefix}-[${value.replace(/\s+/g, '')}]`;
  // var() and color-mix() could be a colour or a length. The hint tells Tailwind which.
  return `${prefix}-[color:${arbitrary(value)}]`;
}

function radiusClass(prefix: string, value: string, units: 'px' | 'rem'): string | null {
  if (value === '50%') return `${prefix}-full`;
  const p = pixels(value);
  if (p === null) return `${prefix}-[${arbitrary(value)}]`;
  if (p === 0) return null;
  if (p >= 9999) return `${prefix}-full`;
  const named = RADIUS[String(p)];
  return named ? `${prefix}-${named}` : `${prefix}-[${arbitraryLength(p, units)}]`;
}

function paddingClasses(value: string, units: 'px' | 'rem'): string[] {
  const v = value.split(/\s+/);
  const top = v[0];
  const right = v.length > 1 ? v[1] : top;
  const bottom = v.length > 2 ? v[2] : top;
  const left = v.length > 3 ? v[3] : right;
  const side = (prefix: string, length: string) => (length === '0' ? [] : [lengthClass(prefix, length, units)]);
  if (top === right && right === bottom && bottom === left) return [lengthClass('p', top, units)];
  const across = left === right ? side('px', left) : side('pl', left).concat(side('pr', right));
  return across.concat(top === bottom ? side('py', top) : side('pt', top).concat(side('pb', bottom)));
}

/** "1px solid #D8DDE3" into width class suffix, dashed flag and colour. */
function borderParts(value: string): { width: number | null; dashed: boolean; color: string } {
  const m = /^(\S+)\s+(solid|dashed)\s+(.+)$/.exec(value);
  if (!m) return { width: null, dashed: false, color: value };
  return { width: pixels(m[1]), dashed: m[2] === 'dashed', color: m[3] };
}

function widthSuffix(width: number | null): string {
  if (width === null) return '';
  const named = BORDER_WIDTH[String(width)];
  return named !== undefined ? named : `-[${num(width, 2)}px]`;
}

/** Values with a utility of their own. tailwindCss.ts reads the same table backwards. */
export const SIMPLE: Record<string, Record<string, string>> = {
  position: { absolute: 'absolute', relative: 'relative' },
  display: { flex: 'flex', 'inline-flex': 'inline-flex', grid: 'grid', 'inline-grid': 'inline-grid', block: 'block', contents: 'contents' },
  'flex-direction': { column: 'flex-col' },
  inset: { 0: 'inset-0' },
  'z-index': { '-1': 'z-[-1]' },
  isolation: { isolate: 'isolate' },
  'object-fit': { cover: 'object-cover', contain: 'object-contain' },
  cursor: { pointer: 'cursor-pointer' },
  'list-style': { none: 'list-none', disc: 'list-disc', decimal: 'list-decimal' },
  'flex-wrap': { wrap: 'flex-wrap' },
  'justify-content': { center: 'justify-center', 'flex-end': 'justify-end', 'space-between': 'justify-between' },
  'align-items': { 'flex-start': 'items-start', center: 'items-center', 'flex-end': 'items-end', baseline: 'items-baseline', stretch: 'items-stretch' },
  'align-content': { 'space-between': 'content-between', center: 'content-center', end: 'content-end' },
  'align-self': { stretch: 'self-stretch', start: 'self-start', center: 'self-center', end: 'self-end' },
  'justify-self': { start: 'justify-self-start', center: 'justify-self-center', end: 'justify-self-end' },
  flex: { '1 1 0%': 'flex-1' },
  'flex-shrink': { 0: 'shrink-0' },
  'min-width': { 0: 'min-w-0' },
  'min-height': { 0: 'min-h-0' },
  overflow: { hidden: 'overflow-hidden' },
  'background-size': { cover: 'bg-cover', contain: 'bg-contain' },
  'background-position': { center: 'bg-center' },
  'background-repeat': { 'no-repeat': 'bg-no-repeat', repeat: 'bg-repeat' },
  'background-clip': { text: 'bg-clip-text' },
  'font-style': { italic: 'italic', normal: 'not-italic' },
  'text-align': { left: 'text-left', center: 'text-center', right: 'text-right', justify: 'text-justify' },
  'text-transform': { uppercase: 'uppercase', lowercase: 'lowercase', capitalize: 'capitalize', none: 'normal-case' },
  'text-decoration': { underline: 'underline', 'line-through': 'line-through', none: 'no-underline' },
  'white-space': { nowrap: 'whitespace-nowrap', pre: 'whitespace-pre', 'pre-line': 'whitespace-pre-line' },
  'transform-origin': { '0 0': 'origin-top-left' },
};

function one(prop: string, value: string, o: TailwindOptions): string[] {
  const simple = SIMPLE[prop];
  if (simple && simple[value] !== undefined) return [simple[value]];
  switch (prop) {
    case 'left':
    case 'top':
    case 'right':
    case 'bottom':
      return [lengthClass(prop, value, o.units)];
    case 'width':
      return [lengthClass('w', value, o.units)];
    case 'height':
      return [lengthClass('h', value, o.units)];
    case 'min-width':
    case 'max-width':
    case 'min-height':
    case 'max-height':
      return [lengthClass(`${prop.slice(0, 3)}-${prop.charAt(4)}`, value, o.units)];
    case 'margin-left':
      return [lengthClass('ml', value, o.units)];
    case 'margin-top':
      return [lengthClass('mt', value, o.units)];
    case 'margin-right':
      return [lengthClass('mr', value, o.units)];
    case 'margin-bottom':
      return [lengthClass('mb', value, o.units)];
    case 'gap': {
      const parts = value.split(/\s+/);
      if (parts.length === 1) return [lengthClass('gap', value, o.units)];
      // CSS writes the row gap first.
      return [lengthClass('gap-x', parts[1], o.units), lengthClass('gap-y', parts[0], o.units)];
    }
    case 'padding':
      return paddingClasses(value, o.units);
    case 'grid-template-columns': {
      const m = /^repeat\((\d+), minmax\(0, 1fr\)\)$/.exec(value);
      return m && Number(m[1]) <= 12 ? [`grid-cols-${m[1]}`] : [`grid-cols-[${arbitrary(value)}]`];
    }
    case 'background-image':
      return [`bg-[${arbitrary(value.replace(/"/g, "'"))}]`];
    case 'background-size':
      return [`bg-[length:${arbitrary(value)}]`];
    case 'background':
    case 'background-color':
      // bg-[…] only sets the picture, which cannot say how far it reaches.
      if (/ (border|padding)-box/.test(value)) return [`[background:${arbitrary(value)}]`];
      return /gradient\(/.test(value) ? [`bg-[${arbitrary(value)}]`] : [colorClass('bg', value)];
    case 'color':
      return [colorClass('text', value)];
    case 'border':
    case 'border-top':
    case 'border-right':
    case 'border-bottom':
    case 'border-left': {
      const side = prop === 'border' ? '' : `-${prop.charAt(7)}`;
      if (value === '0') return [`border${side}-0`];
      const b = borderParts(value);
      const out = [`border${side}${widthSuffix(b.width)}`];
      if (b.dashed) out.push('border-dashed');
      out.push(colorClass('border', b.color));
      return out;
    }
    case 'outline': {
      const b = borderParts(value);
      const out = ['outline', `outline${widthSuffix(b.width) || '-1'}`];
      if (b.dashed) out.push('outline-dashed');
      out.push(colorClass('outline', b.color));
      return out;
    }
    case 'border-radius': {
      const parts = value.split(/\s+/);
      if (parts.length === 1) {
        const c = radiusClass('rounded', value, o.units);
        return c ? [c] : [];
      }
      const corners = ['rounded-tl', 'rounded-tr', 'rounded-br', 'rounded-bl'];
      const out: string[] = [];
      parts.forEach((p, i) => {
        const c = radiusClass(corners[i], p, o.units);
        if (c) out.push(c);
      });
      return out;
    }
    case 'opacity': {
      const pct = Math.round(parseFloat(value) * 100);
      return [pct % 5 === 0 ? `opacity-${pct}` : `opacity-[${value}]`];
    }
    case 'box-shadow':
      return [`shadow-[${arbitrary(value.replace(/rgba?\([^)]*\)/g, (c) => c.replace(/\s+/g, '')))}]`];
    case 'filter': {
      const m = /^blur\((.+)\)$/.exec(value);
      return m ? [`blur-[${m[1]}]`] : [`[filter:${arbitrary(value)}]`];
    }
    case 'backdrop-filter': {
      const m = /^blur\((.+)\)$/.exec(value);
      return m ? [`backdrop-blur-[${m[1]}]`] : [`[backdrop-filter:${arbitrary(value)}]`];
    }
    case 'mix-blend-mode':
      return [`mix-blend-${value}`];
    case 'transform': {
      const m = /^rotate\((.+)\)$/.exec(value);
      return m ? [`rotate-[${m[1]}]`] : [`[transform:${arbitrary(value)}]`];
    }
    case 'font-family':
      if (/^var\(/.test(value)) return [`[font-family:${value}]`];
      return [`font-[${arbitrary(value.replace(/"/g, "'"))}]`];
    case 'font-size': {
      const p = pixels(value);
      // A variable could be a colour or a size. The hint tells Tailwind which.
      if (/^var\(/.test(value)) return [`text-[length:${value}]`];
      const named = p === null ? undefined : FONT_SIZE[String(p)];
      return [named ? `text-${named}` : `text-[${p === null ? arbitrary(value) : arbitraryLength(p, o.units)}]`];
    }
    case 'font-weight':
      if (/^var\(/.test(value)) return [`[font-weight:${value}]`];
      return [FONT_WEIGHT[value] ? `font-${FONT_WEIGHT[value]}` : `font-[${value}]`];
    case 'line-height': {
      const p = pixels(value);
      if (p !== null) return [LEADING_PX[String(p)] ? `leading-${LEADING_PX[String(p)]}` : `leading-[${arbitraryLength(p, o.units)}]`];
      // Tailwind's leading-normal is 1.5, not the font's own line height, so "normal" stays arbitrary.
      return [LEADING_RATIO[value] ? `leading-${LEADING_RATIO[value]}` : `leading-[${value}]`];
    }
    case 'letter-spacing':
      return [TRACKING[value] ? `tracking-${TRACKING[value]}` : `tracking-[${value}]`];
    case '-webkit-background-clip':
      return [];
    default:
      // Anything without a utility keeps working as an arbitrary property.
      return [`[${prop}:${arbitrary(value)}]`];
  }
}

/** Utility classes for a list of declarations written in pixels. */
export function declsToClasses(input: ReadonlyArray<Decl>, o: TailwindOptions = { units: 'px' }): string[] {
  let decls = input.slice();
  const get = (prop: string) => decls.filter((d) => d[0] === prop)[0];
  const drop = (...props: string[]) => {
    decls = decls.filter((d) => props.indexOf(d[0]) === -1);
  };
  const out: string[] = [];
  const after: string[] = [];

  // Three declarations that Tailwind writes as one class.
  const ellipsis = get('text-overflow');
  if (ellipsis && ellipsis[1] === 'ellipsis') {
    drop('text-overflow', 'overflow', 'white-space');
    after.push('truncate');
  }
  const clamp = get('-webkit-line-clamp');
  if (clamp) {
    decls = decls.filter((d) => !(d[0] === 'display' && d[1] === '-webkit-box'));
    drop('-webkit-line-clamp', '-webkit-box-orient', 'overflow');
    after.push(Number(clamp[1]) <= 6 ? `line-clamp-${clamp[1]}` : `line-clamp-[${clamp[1]}]`);
  }
  // A square gets one size class.
  const w = get('width');
  const h = get('height');
  const square = w && h && w[1] === h[1] ? lengthClass('size', w[1], o.units) : null;

  for (const [prop, value] of decls) {
    if (square && prop === 'width') {
      out.push(square);
      continue;
    }
    if (square && prop === 'height') continue;
    for (const c of one(prop, value, o)) if (out.indexOf(c) === -1) out.push(c);
  }
  return out.concat(after);
}
