// Copying values and whole collections: what goes where, matched by name, before anything is written.
import type { Problem } from './plan';
import { sameValue } from './bulk';
import { indexVars, leadsBack, type VarCollection, type VarFile, type VarInfo, type VarValue } from './vars';

export interface ModeRef {
  collection: string;
  mode: string;
}

export interface ValueMove {
  id: string;
  name: string;
  mode: string;
  from: VarValue | undefined;
  to: VarValue;
}

export interface ModeCopyPlan {
  moves: ValueMove[];
  same: number;
  /** Names in the source that the target does not have. */
  unmatched: string[];
  skipped: Problem[];
}

export const variablesIn = (file: VarFile, collection: string): VarInfo[] => file.variables.filter((v) => v.collectionId === collection);

/** Copies one mode's values onto another, in the same collection or a different one, matching variables by name. */
export function planModeCopy(file: VarFile, from: ModeRef, to: ModeRef): ModeCopyPlan {
  const ix = indexVars(file);
  const plan: ModeCopyPlan = { moves: [], same: 0, unmatched: [], skipped: [] };
  const targets = new Map<string, VarInfo>();
  for (const v of variablesIn(file, to.collection)) targets.set(v.name, v);
  for (const source of variablesIn(file, from.collection)) {
    const target = targets.get(source.name);
    const value = source.values[from.mode];
    if (!target) plan.unmatched.push(source.name);
    else if (!value || value.kind === 'other') plan.skipped.push({ name: source.name, reason: 'Has a value this tool cannot copy' });
    else if (target.type !== source.type) plan.skipped.push({ name: source.name, reason: 'Is a different kind of variable in the other collection' });
    else if (value.kind === 'alias' && (value.id === target.id || leadsBack(ix, value.id, target.id))) plan.skipped.push({ name: source.name, reason: 'Would point back to itself' });
    else if (sameValue(target.values[to.mode], value)) plan.same++;
    else plan.moves.push({ id: target.id, name: target.name, mode: to.mode, from: target.values[to.mode], to: value });
  }
  return plan;
}

/** Trades the values of two modes of one collection. Names stay where they are. */
export function planModeSwap(file: VarFile, collection: string, a: string, b: string): ModeCopyPlan {
  const plan: ModeCopyPlan = { moves: [], same: 0, unmatched: [], skipped: [] };
  for (const v of variablesIn(file, collection)) {
    const x = v.values[a];
    const y = v.values[b];
    if (!x || !y) continue;
    if (x.kind === 'other' || y.kind === 'other') plan.skipped.push({ name: v.name, reason: 'Has a value this tool cannot copy' });
    else if (sameValue(x, y)) plan.same++;
    else plan.moves.push({ id: v.id, name: v.name, mode: a, from: x, to: y }, { id: v.id, name: v.name, mode: b, from: y, to: x });
  }
  return plan;
}

export interface CollectionCopyPlan {
  /** Source mode id for each target mode id. A target mode with no namesake takes the source's default. */
  modes: Array<{ target: string; targetName: string; source: string; sourceName: string; byName: boolean }>;
  /** Source modes that the target has no room for by name. */
  lostModes: string[];
  create: VarInfo[];
  /** Same name and type already there: values are overwritten. */
  update: Array<{ source: VarInfo; target: VarInfo }>;
  /** Already there and left alone. */
  kept: number;
  skipped: Problem[];
}

/** Copies a collection's variables into another one. Modes are paired by name; none are added. */
export function planCollectionCopy(file: VarFile, from: string, to: string, skipExisting: boolean): CollectionCopyPlan | null {
  const ix = indexVars(file);
  const source = ix.collections.get(from);
  const target = ix.collections.get(to);
  if (!source || !target || from === to) return null;
  const key = (s: string) => s.trim().toLowerCase();
  const plan: CollectionCopyPlan = { modes: [], lostModes: [], create: [], update: [], kept: 0, skipped: [] };
  for (const m of target.modes) {
    const hit = source.modes.find((s) => key(s.name) === key(m.name));
    const use = hit || (source.modes.find((s) => s.id === source.defaultModeId) as VarCollection['modes'][number]);
    plan.modes.push({ target: m.id, targetName: m.name, source: use.id, sourceName: use.name, byName: hit !== undefined });
  }
  // With nothing in common, the first mode still carries over, so only the rest is lost.
  const carried = new Set(plan.modes.map((m) => m.source));
  plan.lostModes = source.modes.filter((m) => !carried.has(m.id)).map((m) => m.name);
  const there = new Map<string, VarInfo>();
  for (const v of variablesIn(file, to)) there.set(v.name, v);
  for (const v of variablesIn(file, from)) {
    const hit = there.get(v.name);
    if (v.type === 'other') plan.skipped.push({ name: v.name, reason: 'Is a kind of variable this tool cannot copy yet' });
    else if (!hit) plan.create.push(v);
    else if (hit.type !== v.type) plan.skipped.push({ name: v.name, reason: 'Is a different kind of variable in the other collection' });
    else if (skipExisting) plan.kept++;
    else plan.update.push({ source: v, target: hit });
  }
  return plan;
}

/** "Brand copy", or "Brand copy 2" when that is taken. */
export function copyName(name: string, taken: ReadonlyArray<string>): string {
  const base = `${name} copy`;
  if (taken.indexOf(base) === -1) return base;
  let i = 2;
  while (taken.indexOf(`${base} ${i}`) !== -1) i++;
  return `${base} ${i}`;
}
