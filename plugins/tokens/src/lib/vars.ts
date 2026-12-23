// Local variables with their ids. TokenSet (model.ts) names things so files can be written from it; this shape points
// at them, so Bulk edit, Usage, Modes and Rebind can follow a reference exactly and write back to the same variable.
import { num, rgbToHex, type RGBA } from '@ofp/shared';
import type { TokenMode, TokenType } from './model';

/** "other" is a type token files cannot hold yet, such as easing. It can be renamed or deleted, not edited. */
export type VarType = TokenType | 'other';

export type VarValue =
  | { kind: 'color'; color: RGBA }
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'alias'; id: string }
  /** A value this suite does not edit, such as a colour with its own opacity. `refs` are the variables inside it. */
  | { kind: 'other'; text: string; refs: string[] };

export type Platform = 'WEB' | 'ANDROID' | 'iOS';

export interface VarInfo {
  id: string;
  name: string;
  type: VarType;
  collectionId: string;
  description: string;
  scopes: string[];
  hidden: boolean;
  syntax: Partial<Record<Platform, string>>;
  /** One value per mode id. */
  values: Record<string, VarValue>;
}

export interface VarCollection {
  id: string;
  name: string;
  modes: TokenMode[];
  defaultModeId: string;
}

/** A library variable that something in this file points to. */
export interface OutsideVar {
  id: string;
  name: string;
  collection: string;
  type: VarType;
  /** Its value in the library collection's default mode, when that is a plain one. */
  value: VarValue | null;
}

export interface VarFile {
  collections: VarCollection[];
  variables: VarInfo[];
  outside: OutsideVar[];
  /** Variables used by a collection that extends another one, as overridden values. */
  overrideRefs: Array<{ collection: string; id: string }>;
}

export interface VarIndex {
  byId: Map<string, VarInfo>;
  collections: Map<string, VarCollection>;
  outside: Map<string, OutsideVar>;
}

export function indexVars(file: VarFile): VarIndex {
  const ix: VarIndex = { byId: new Map(), collections: new Map(), outside: new Map() };
  for (const v of file.variables) ix.byId.set(v.id, v);
  for (const c of file.collections) ix.collections.set(c.id, c);
  for (const o of file.outside) ix.outside.set(o.id, o);
  return ix;
}

/** Every variable a value points to. */
export function refsOf(value: VarValue | undefined): string[] {
  if (!value) return [];
  if (value.kind === 'alias') return [value.id];
  return value.kind === 'other' ? value.refs : [];
}

export const refName = (ix: VarIndex, id: string): string => {
  const hit = ix.byId.get(id) || ix.outside.get(id);
  return hit ? hit.name : 'a deleted variable';
};

/** Follows references to a plain value: the mode with the same name in the next collection, or its default. */
export function resolveVar(ix: VarIndex, value: VarValue | undefined, modeName: string, depth = 0): VarValue | null {
  if (!value) return null;
  if (value.kind !== 'alias') return value.kind === 'other' ? null : value;
  if (depth > 20) return null;
  const local = ix.byId.get(value.id);
  if (!local) {
    const outside = ix.outside.get(value.id);
    return outside && outside.value && outside.value.kind !== 'alias' ? outside.value : null;
  }
  const collection = ix.collections.get(local.collectionId);
  if (!collection) return null;
  const mode = collection.modes.find((m) => m.name === modeName);
  return resolveVar(ix, local.values[mode ? mode.id : collection.defaultModeId], modeName, depth + 1);
}

export type Fault = 'missing' | 'loop';

/** Whether any mode of a variable points at a deleted variable, or round in a circle. */
export function faultOf(ix: VarIndex, variable: VarInfo): Fault | null {
  for (const mode of Object.keys(variable.values)) for (const id of refsOf(variable.values[mode])) if (!ix.byId.has(id) && !ix.outside.has(id)) return 'missing';
  return leadsBack(ix, variable.id, variable.id) ? 'loop' : null;
}

/** True when following references from `from`, through any mode, arrives at `to`. */
export function leadsBack(ix: VarIndex, from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const variable = ix.byId.get(stack.pop() as string);
    if (!variable) continue;
    for (const mode of Object.keys(variable.values)) {
      for (const id of refsOf(variable.values[mode])) {
        if (id === to) return true;
        if (!seen.has(id)) {
          seen.add(id);
          stack.push(id);
        }
      }
    }
  }
  return false;
}

/** Which variables point at each variable, by id. A variable that does so in several modes is listed once. */
export function reverseRefs(file: VarFile): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const v of file.variables) {
    const seen = new Set<string>();
    for (const mode of Object.keys(v.values)) for (const id of refsOf(v.values[mode])) seen.add(id);
    seen.forEach((id) => {
      const list = out.get(id);
      if (list) list.push(v.id);
      else out.set(id, [v.id]);
    });
  }
  return out;
}

const literalKey = (value: VarValue): string => {
  if (value.kind === 'color') return rgbToHex(value.color);
  if (value.kind === 'number') return num(value.value, 4);
  if (value.kind === 'other') return `other ${value.text}`;
  return value.kind === 'alias' ? `ref ${value.id}` : JSON.stringify(value.value);
};

/**
 * A text that is equal for two variables exactly when they give the same value whatever modes a layer is set to.
 * A collection with several modes is written as mode ids, so two collections that both have a "Dark" are not mixed up:
 * a layer can be dark in one and light in the other. Null when a reference is broken.
 */
export function makeSignature(ix: VarIndex): (id: string) => string | null {
  const done = new Map<string, string | null>();
  const visit = (id: string): string | null => {
    const known = done.get(id);
    if (known !== undefined) return known;
    done.set(id, null); // A loop comes back here and finds no signature.
    const variable = ix.byId.get(id);
    const collection = variable ? ix.collections.get(variable.collectionId) : undefined;
    if (!variable || !collection) {
      const text = ix.outside.has(id) ? `library ${id}` : null;
      done.set(id, text);
      return text;
    }
    const parts: string[] = [];
    for (const mode of collection.modes) {
      const value = variable.values[mode.id];
      const part = !value ? null : value.kind === 'alias' ? visit(value.id) : `${variable.type} ${literalKey(value)}`;
      if (part === null) return null;
      parts.push(part);
    }
    if (parts.length === 0) return null;
    const flat = parts.every((p) => p === parts[0]);
    const text = flat ? parts[0] : `[${collection.modes.map((m, i) => `${m.id}=${parts[i]}`).join(';')}]`;
    done.set(id, text);
    return text;
  };
  return visit;
}

/** The last part of a slash path: "primary" for "text/primary". */
export const leafOf = (name: string): string => name.slice(name.lastIndexOf('/') + 1);
/** Everything before the last slash, or '' when there is none. */
export const groupOf = (name: string): string => (name.indexOf('/') === -1 ? '' : name.slice(0, name.lastIndexOf('/')));
