// Compares a collection's variables across its modes: which values are missing and which are the same everywhere.
import { num, rgbToHex } from '@ofp/shared';
import { resolveValue } from './format';
import type { Token, TokenCollection, TokenSet, TokenType, TokenValue } from './model';
import { sameColor } from './plan';

export interface ModeCell {
  kind: TokenValue['kind'] | 'missing';
  /** What to show: a hex code, a number, text, or the name of the variable an alias points to. */
  text: string;
  /** A CSS colour for the swatch. For an alias this is what it resolves to in that mode, when that is known. */
  swatch: string | null;
}

export interface ModeRow {
  name: string;
  type: TokenType;
  /** One cell per mode id. */
  cells: Record<string, ModeCell>;
  /** Names of the modes that have no value. */
  missing: string[];
  /** True when the collection has two or more modes and every one resolves to the same value. */
  identical: boolean;
}

export interface ModeReport {
  rows: ModeRow[];
  /** Variables with at least one missing value. */
  missing: number;
  /** Variables that are the same in every mode. */
  identical: number;
}

function sameConcrete(a: TokenValue, b: TokenValue): boolean {
  if (a.kind === 'color') return b.kind === 'color' && sameColor(a.color, b.color);
  if (a.kind === 'number') return b.kind === 'number' && Math.abs(a.value - b.value) < 1e-6;
  if (a.kind === 'string') return b.kind === 'string' && a.value === b.value;
  if (a.kind === 'boolean') return b.kind === 'boolean' && a.value === b.value;
  return false;
}

function cell(set: TokenSet, value: TokenValue | undefined, modeName: string): ModeCell {
  if (!value) return { kind: 'missing', text: 'No value', swatch: null };
  if (value.kind === 'color') return { kind: 'color', text: rgbToHex(value.color), swatch: rgbToHex(value.color) };
  if (value.kind === 'number') return { kind: 'number', text: num(value.value, 3), swatch: null };
  if (value.kind === 'string') return { kind: 'string', text: value.value, swatch: null };
  if (value.kind === 'boolean') return { kind: 'boolean', text: value.value ? 'true' : 'false', swatch: null };
  const concrete = resolveValue(set, value, modeName);
  return { kind: 'alias', text: value.name, swatch: concrete && concrete.kind === 'color' ? rgbToHex(concrete.color) : null };
}

function rowFor(set: TokenSet, collection: TokenCollection, token: Token): ModeRow {
  const cells: Record<string, ModeCell> = {};
  const missing: string[] = [];
  const concrete: Array<TokenValue | null> = [];
  for (const mode of collection.modes) {
    const value = token.values[mode.id];
    cells[mode.id] = cell(set, value, mode.name);
    if (!value) missing.push(mode.name);
    // An alias counts as what it resolves to in this mode, so "text/kicker -> text/primary" is not flagged
    // when text/primary itself differs between modes.
    concrete.push(value ? resolveValue(set, value, mode.name) : null);
  }
  const first = concrete[0];
  const identical = collection.modes.length > 1 && !!first && concrete.every((v) => !!v && sameConcrete(first, v));
  return { name: token.name, type: token.type, cells, missing, identical };
}

/** The table behind the Modes tool. `set` is needed to follow aliases into other collections. */
export function compareModes(set: TokenSet, collection: TokenCollection): ModeReport {
  const rows = collection.tokens.map((t) => rowFor(set, collection, t));
  return {
    rows,
    missing: rows.filter((r) => r.missing.length > 0).length,
    identical: rows.filter((r) => r.identical).length,
  };
}

/**
 * Figma refuses a new mode when the file's plan has no room for it ("in addMode: Limited to 4 modes only").
 * This turns that, and any other refusal, into a sentence a person can act on.
 */
export function explainModeError(message: string, modeName: string): string {
  const limit = /limited to (\d+) modes?/i.exec(message);
  if (limit) {
    const n = Number(limit[1]);
    const allowed = n === 1 ? 'one mode' : `${n} modes`;
    return `Could not add the mode "${modeName}". This file's Figma plan allows ${allowed} in a collection. Remove a mode or move the file to a plan with more modes, then try again.`;
  }
  const detail = message.replace(/^in \w+:\s*/i, '').trim();
  return `Could not add the mode "${modeName}".${detail ? ` Figma said: ${detail}` : ''}`;
}
