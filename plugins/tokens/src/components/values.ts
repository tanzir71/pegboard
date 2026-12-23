// How a variable's value is written out and compared in rows. Pure helpers shared by the panels.
import { num, rgbToHex, type RGBA } from '@ofp/shared';
import { resolveValue } from '../lib/format';
import type { TokenSet, TokenValue } from '../lib/model';
import { sameColor, type PlannedValue } from '../lib/plan';

/** "#6A4366", or "#000000 40%" for a translucent colour. */
export function colorText(color: RGBA): string {
  const hex = rgbToHex({ r: color.r, g: color.g, b: color.b });
  return color.a < 0.999 ? `${hex} ${Math.round(color.a * 100)}%` : hex;
}

/** A value as one short piece of text. A reference is written the way token files write it: {text/primary}. */
export function valueText(value: TokenValue | PlannedValue | undefined): string {
  if (!value) return 'No value';
  if (value.kind === 'color') return colorText(value.color);
  if (value.kind === 'number') return num(value.value, 3);
  if (value.kind === 'string') return value.value === '' ? '(empty)' : value.value;
  if (value.kind === 'boolean') return value.value ? 'true' : 'false';
  return `{${value.name}}`;
}

/** What goes in a value tile for a value that is not a colour. */
export function tileText(value: TokenValue | PlannedValue | undefined): string {
  if (!value) return '';
  if (value.kind === 'number') return num(value.value, 1);
  if (value.kind === 'string') return 'Aa';
  if (value.kind === 'boolean') return value.value ? 'on' : 'off';
  return '';
}

/** The CSS colour a value shows as in a mode, following references. Null when it is not a colour. */
export function valueSwatch(set: TokenSet, value: TokenValue | undefined, modeName: string): string | null {
  if (!value) return null;
  const concrete = resolveValue(set, value, modeName);
  return concrete && concrete.kind === 'color' ? rgbToHex(concrete.color) : null;
}

/** True when two values come to the same thing once references are followed in their own modes. */
export function sameResolved(set: TokenSet, a: TokenValue | undefined, aMode: string, b: TokenValue | undefined, bMode: string): boolean {
  if (!a || !b) return false;
  const x = resolveValue(set, a, aMode);
  const y = resolveValue(set, b, bMode);
  if (!x || !y) return false;
  if (x.kind === 'color') return y.kind === 'color' && sameColor(x.color, y.color);
  if (x.kind === 'number') return y.kind === 'number' && Math.abs(x.value - y.value) < 1e-6;
  if (x.kind === 'string') return y.kind === 'string' && x.value === y.value;
  if (x.kind === 'boolean') return y.kind === 'boolean' && x.value === y.value;
  return false;
}

/** True when the stored values are the same thing: the same reference, or the same plain value exactly. */
export function sameStored(a: TokenValue | undefined, b: TokenValue | undefined): boolean {
  if (!a || !b) return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}
