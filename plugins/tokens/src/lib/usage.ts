// Usage: which variables and styles are used, by what, and which of them say the same thing twice.
import { groupOf, indexVars, leadsBack, makeSignature, refsOf, reverseRefs, faultOf, type VarFile, type VarInfo, type VarValue } from './vars';

export type UsageKind = 'color' | 'number' | 'string' | 'boolean' | 'other' | 'paint' | 'text' | 'effect' | 'grid';

export interface UseCount {
  /** Layers of the page or file, without those inside instances. */
  layers: number;
  /** Layers inside component instances. */
  inInstances: number;
  /** Interactions and motion settings. */
  prototypes: number;
}
export const NO_USE: UseCount = { layers: 0, inInstances: 0, prototypes: 0 };

export interface StyleInfo {
  id: string;
  kind: 'paint' | 'text' | 'effect' | 'grid';
  name: string;
  description: string;
  /** Equal for two styles of one kind exactly when they look the same. */
  signature: string;
  /** What the panel draws: a CSS background or shadow, or a size for text. */
  preview: { css?: string; note: string };
  /** Variables it is bound to. */
  refs: string[];
}

export interface UsageItem {
  id: string;
  kind: UsageKind;
  name: string;
  /** The collection, or "Colour styles". */
  group: string;
  uses: UseCount;
  /** Names of the variables that point at it. */
  variables: string[];
  /** Names of the styles bound to it. */
  styles: string[];
  total: number;
  /** Why it is broken, or null. */
  broken: string | null;
  /** The set of duplicates it belongs to, or null. */
  twin: number | null;
}

export interface MissingItem {
  id: string;
  kind: 'variable' | 'style';
  layers: number;
}

export interface TwinSet {
  /** Ids, most used first. */
  ids: string[];
  kind: UsageKind;
}

const STYLE_GROUP: Record<StyleInfo['kind'], string> = { paint: 'Colour styles', text: 'Text styles', effect: 'Effect styles', grid: 'Grid styles' };

const isAliased = (v: VarInfo): boolean => Object.keys(v.values).some((m) => v.values[m].kind === 'alias');

/**
 * Sets of variables that give the same value in every mode. One that points straight at another of the set is a name
 * for it on purpose, not a copy, so primitives and the semantic names built on them are never put in one set.
 */
export function variableTwins(file: VarFile): string[][] {
  const ix = indexVars(file);
  const signature = makeSignature(ix);
  const groups = new Map<string, VarInfo[]>();
  for (const v of file.variables) {
    if (v.type === 'other') continue;
    const sign = signature(v.id);
    if (sign === null) continue;
    const key = `${v.type} ${isAliased(v) ? 'points' : 'holds'} ${sign}`;
    const list = groups.get(key);
    if (list) list.push(v);
    else groups.set(key, [v]);
  }
  const out: string[][] = [];
  groups.forEach((list) => {
    const members = new Set(list.map((v) => v.id));
    const free = list.filter((v) => !Object.keys(v.values).some((m) => refsOf(v.values[m]).some((id) => members.has(id))));
    if (free.length > 1) out.push(free.map((v) => v.id));
  });
  return out;
}

export function styleTwins(styles: ReadonlyArray<StyleInfo>): string[][] {
  const groups = new Map<string, string[]>();
  for (const s of styles) {
    const key = `${s.kind} ${s.signature}`;
    const list = groups.get(key);
    if (list) list.push(s.id);
    else groups.set(key, [s.id]);
  }
  const out: string[][] = [];
  groups.forEach((ids) => {
    if (ids.length > 1) out.push(ids);
  });
  return out;
}

export interface UsageReport {
  items: UsageItem[];
  twins: TwinSet[];
}

export function buildUsage(file: VarFile, styles: ReadonlyArray<StyleInfo>, counts: ReadonlyMap<string, UseCount>): UsageReport {
  const ix = indexVars(file);
  const back = reverseRefs(file);
  const boundBy = new Map<string, string[]>();
  for (const s of styles) for (const id of s.refs) boundBy.set(id, (boundBy.get(id) || []).concat(s.name));
  const extended = new Map<string, string[]>();
  for (const o of file.overrideRefs) extended.set(o.id, (extended.get(o.id) || []).concat(o.collection));

  const items: UsageItem[] = [];
  for (const v of file.variables) {
    const uses = counts.get(v.id) || NO_USE;
    const variables = (back.get(v.id) || []).filter((id) => id !== v.id).map((id) => (ix.byId.get(id) as VarInfo).name).concat(extended.get(v.id) || []);
    const bound = boundBy.get(v.id) || [];
    const fault = faultOf(ix, v);
    const collection = ix.collections.get(v.collectionId);
    items.push({
      id: v.id,
      kind: v.type,
      name: v.name,
      group: collection ? collection.name : '',
      uses,
      variables,
      styles: bound,
      total: uses.layers + uses.inInstances + uses.prototypes + variables.length + bound.length,
      broken: fault === 'missing' ? 'Points to a variable that was deleted' : fault === 'loop' ? 'Points back to itself' : null,
      twin: null,
    });
  }
  for (const s of styles) {
    const uses = counts.get(s.id) || NO_USE;
    const lost = s.refs.some((id) => !ix.byId.has(id) && !ix.outside.has(id));
    items.push({ id: s.id, kind: s.kind, name: s.name, group: STYLE_GROUP[s.kind], uses, variables: [], styles: [], total: uses.layers + uses.inInstances + uses.prototypes, broken: lost ? 'Bound to a variable that was deleted' : null, twin: null });
  }

  const byId = new Map<string, UsageItem>();
  for (const item of items) byId.set(item.id, item);
  const twins: TwinSet[] = [];
  for (const ids of variableTwins(file).concat(styleTwins(styles))) {
    const members = ids.map((id) => byId.get(id) as UsageItem);
    // The most used one is the natural one to keep; between equals, the shorter name.
    members.sort((a, b) => b.total - a.total || a.name.length - b.name.length);
    for (const m of members) m.twin = twins.length;
    twins.push({ ids: members.map((m) => m.id), kind: members[0].kind });
  }
  return { items, twins };
}

/** Whether anything in the file still depends on it, given that the picked ones go too. */
export function blockersOf(item: UsageItem): string | null {
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => {
    if (n > 0) parts.push(`${n} ${n === 1 ? one : many}`);
  };
  add(item.uses.layers + item.uses.inInstances, 'layer', 'layers');
  add(item.variables.length, 'variable', 'variables');
  add(item.styles.length, 'style', 'styles');
  add(item.uses.prototypes, 'interaction', 'interactions');
  return parts.length === 0 ? null : parts.join(', ');
}

export interface MergePlan {
  keep: string;
  drop: string[];
  /** Values that move over to the kept variable. */
  values: Array<{ id: string; mode: string }>;
  /** Why it cannot be done, or null. */
  problem: string | null;
}

/** What merging some variables into one changes in other variables. Layers and styles are found in the sandbox. */
export function planMerge(file: VarFile, keep: string, drop: ReadonlyArray<string>): MergePlan {
  const ix = indexVars(file);
  const plan: MergePlan = { keep, drop: drop.filter((id) => id !== keep), values: [], problem: null };
  const kept = ix.byId.get(keep);
  if (!kept) return { ...plan, problem: 'The variable to keep is no longer in the file.' };
  const gone = new Set(plan.drop);
  for (const id of plan.drop) {
    const other = ix.byId.get(id);
    if (!other) continue;
    if (other.type !== kept.type) return { ...plan, problem: `${other.name} is not the same kind of variable as ${kept.name}.` };
    if (leadsBack(ix, keep, id)) return { ...plan, problem: `${kept.name} gets its value from ${other.name}. Keep ${other.name} instead.` };
  }
  for (const v of file.variables) {
    if (gone.has(v.id)) continue;
    for (const mode of Object.keys(v.values)) if (refsOf(v.values[mode]).some((id) => gone.has(id))) plan.values.push({ id: v.id, mode });
  }
  return plan;
}

/** Groups a list by the path in front of the name, for section headers. */
export const pathGroup = (item: { group: string; name: string }): string => {
  const g = groupOf(item.name);
  return g === '' ? item.group : `${item.group} / ${g}`;
};

/** A value to draw for a variable: the default mode's. */
export function headValue(file: VarFile, id: string): VarValue | null {
  const v = file.variables.find((x) => x.id === id);
  const c = v && file.collections.find((x) => x.id === v.collectionId);
  return v && c ? v.values[c.defaultModeId] || null : null;
}
