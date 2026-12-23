// Bulk edit: works out what an action does to the picked variables. The panel runs it to preview and the sandbox runs
// it again on the file as it is, so what is written is what was shown.
import { camelCase, kebabCase, pascalCase, sentenceCase, snakeCase, titleCase, type RGBA } from '@ofp/shared';
import { shiftColor, type ColorShift } from './colormath';
import { parseColor } from './colorparse';
import { evaluate, ExprError, parseExpr } from './expr';
import { safeVariableName, sameColor, type Problem } from './plan';
import { groupOf, indexVars, leadsBack, leafOf, type Platform, type VarFile, type VarIndex, type VarInfo, type VarType, type VarValue } from './vars';

export type NameCase = 'keep' | 'lower' | 'upper' | 'kebab' | 'snake' | 'camel' | 'pascal' | 'title' | 'sentence';
export type NumberOp = 'multiply' | 'add' | 'round' | 'set';

export interface CellEdit {
  id: string;
  mode: string;
  text: string;
}

export type BulkAction =
  | { kind: 'rename'; find: string; replace: string; regex: boolean; matchCase: boolean; /** Only the last part of the path. */ lastOnly: boolean; case: NameCase }
  | { kind: 'group'; to: string; /** Keep the groups inside: "text/link/hover" moved from "text" to "copy" is "copy/link/hover". */ keepInner: boolean; from: string }
  | { kind: 'color'; shift: ColorShift; modes: string[] | null }
  | { kind: 'number'; op: NumberOp; amount: number; modes: string[] | null }
  | { kind: 'scopes'; scopes: string[] }
  | { kind: 'code'; platform: Platform; /** Null takes the code syntax away. */ pattern: string | null }
  | { kind: 'publish'; hidden: boolean }
  | { kind: 'delete'; /** Variables that point at a deleted one take over its value first, so nothing breaks. */ keepValues: boolean }
  | { kind: 'values'; edits: CellEdit[] };

export type VarChange = { id: string; name: string } & (
  | { field: 'name'; from: string; to: string }
  | { field: 'value'; mode: string; from: VarValue; to: VarValue }
  | { field: 'scopes'; from: string[]; to: string[] }
  | { field: 'syntax'; platform: Platform; from: string | null; to: string | null }
  | { field: 'hidden'; from: boolean; to: boolean }
  | { field: 'delete' }
);

export interface BulkPlan {
  changes: VarChange[];
  /** Picked, but already the way the action would leave them. */
  same: number;
  skipped: Problem[];
}

// ---------------------------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------------------------

const CASES: Record<Exclude<NameCase, 'keep'>, (s: string) => string> = {
  lower: (s) => s.toLowerCase(),
  upper: (s) => s.toUpperCase(),
  kebab: kebabCase,
  snake: snakeCase,
  camel: camelCase,
  pascal: pascalCase,
  title: titleCase,
  sentence: sentenceCase,
};

/** Changes the case of each part of a path on its own, so the slashes stay. */
export function applyCase(name: string, to: NameCase): string {
  if (to === 'keep') return name;
  return name
    .split('/')
    .map((part) => CASES[to](part) || part)
    .join('/');
}

/** The search as a pattern, or the reason it cannot be one. */
export function searchPattern(find: string, regex: boolean, matchCase: boolean): RegExp | string {
  try {
    return new RegExp(regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi');
  } catch (_err) {
    return 'This pattern is not valid. Check for a bracket that is never closed.';
  }
}

// ---------------------------------------------------------------------------------------------
// Code syntax
// ---------------------------------------------------------------------------------------------

/** "var(--{kebab})" with the variable's name filled in. */
export function fillPattern(pattern: string, name: string, collection: string): string {
  const words: Record<string, string> = {
    name,
    leaf: leafOf(name),
    collection,
    kebab: kebabCase(name),
    snake: snakeCase(name),
    camel: camelCase(name),
    pascal: pascalCase(name),
    dots: name.split('/').map((p) => camelCase(p) || p).join('.'),
  };
  return pattern.replace(/\{(\w+)\}/g, (all, key: string) => (key in words ? words[key] : all));
}

export const CODE_PATTERNS: Record<Platform, string[]> = {
  WEB: ['var(--{kebab})', '--{kebab}', '${snake}', 'theme.{dots}', '{kebab}'],
  ANDROID: ['R.color.{snake}', 'MaterialTheme.colorScheme.{camel}', '@color/{snake}', '{camel}'],
  iOS: ['Color.{camel}', 'Color("{name}")', 'UIColor.{camel}', '.{camel}'],
};

// ---------------------------------------------------------------------------------------------
// Scopes
// ---------------------------------------------------------------------------------------------

export interface ScopeOption {
  id: string;
  label: string;
}
export const SCOPES: Record<'color' | 'number' | 'string', ScopeOption[]> = {
  color: [
    { id: 'FRAME_FILL', label: 'Frame fill' },
    { id: 'SHAPE_FILL', label: 'Shape fill' },
    { id: 'TEXT_FILL', label: 'Text fill' },
    { id: 'STROKE_COLOR', label: 'Stroke' },
    { id: 'EFFECT_COLOR', label: 'Effects' },
  ],
  number: [
    { id: 'WIDTH_HEIGHT', label: 'Width and height' },
    { id: 'GAP', label: 'Gap and padding' },
    { id: 'CORNER_RADIUS', label: 'Corner radius' },
    { id: 'STROKE_FLOAT', label: 'Stroke width' },
    { id: 'OPACITY', label: 'Layer opacity' },
    { id: 'EFFECT_FLOAT', label: 'Effects' },
    { id: 'FONT_SIZE', label: 'Font size' },
    { id: 'FONT_WEIGHT', label: 'Font weight' },
    { id: 'LINE_HEIGHT', label: 'Line height' },
    { id: 'LETTER_SPACING', label: 'Letter spacing' },
    { id: 'PARAGRAPH_SPACING', label: 'Paragraph spacing' },
    { id: 'PARAGRAPH_INDENT', label: 'Paragraph indent' },
    { id: 'TEXT_CONTENT', label: 'Text content' },
  ],
  string: [
    { id: 'FONT_FAMILY', label: 'Font family' },
    { id: 'FONT_STYLE', label: 'Font weight and style' },
    { id: 'TEXT_CONTENT', label: 'Text content' },
  ],
};

/** The chosen scopes a type can take. Null when it can take none of them. */
export function scopesThatFit(type: VarType, chosen: ReadonlyArray<string>): string[] | null {
  if (chosen.length === 0) return [];
  if (chosen.indexOf('ALL_SCOPES') !== -1) return ['ALL_SCOPES'];
  if (type === 'boolean' || type === 'other') return null;
  const own = SCOPES[type];
  const out = own.filter((o) => chosen.indexOf(o.id) !== -1).map((o) => o.id);
  return out.length > 0 ? out : null;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.indexOf(x) !== -1);

// ---------------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------------

export function sameValue(a: VarValue | undefined, b: VarValue): boolean {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'color') return sameColor(a.color, (b as { color: RGBA }).color);
  if (a.kind === 'alias') return a.id === (b as { id: string }).id;
  if (a.kind === 'number') return Math.abs(a.value - (b as { value: number }).value) < 1e-6;
  return a.kind !== 'other' && a.value === (b as { value: string | boolean }).value;
}

const tidy = (v: number) => Math.round(v * 1e4) / 1e4;

/** Reads what was typed into a cell: a value, a sum, or {another/variable}. A string says what is wrong. */
export function readCell(ix: VarIndex, variable: VarInfo, text: string): VarValue | string {
  const t = text.trim();
  const ref = /^\{([^{}]+)\}$/.exec(t);
  if (ref) {
    const name = ref[1].trim();
    let hit: VarInfo | null = null;
    ix.byId.forEach((v) => {
      const collection = ix.collections.get(v.collectionId);
      const matches = v.name === name || (collection !== undefined && `${collection.name}/${v.name}` === name);
      // One in the same collection wins over a namesake elsewhere.
      if (matches && v.id !== variable.id && (!hit || v.collectionId === variable.collectionId)) hit = v;
    });
    const found = hit as VarInfo | null;
    if (!found) return `There is no variable called ${name}`;
    if (found.type !== variable.type) return `${name} is not the same kind of variable`;
    if (leadsBack(ix, found.id, variable.id)) return `${name} already points here, so this would go round in a circle`;
    return { kind: 'alias', id: found.id };
  }
  if (variable.type === 'color') {
    const color = parseColor(t) || parseColor(`#${t}`);
    return color ? { kind: 'color', color } : 'Not a colour';
  }
  if (variable.type === 'number') {
    try {
      const value = evaluate(parseExpr(t), () => null);
      if (value.kind === 'number' && (value.unit === '' || value.unit === 'px')) return { kind: 'number', value: tidy(value.value) };
    } catch (err) {
      if (!(err instanceof ExprError)) throw err;
    }
    return 'Not a number';
  }
  if (variable.type === 'boolean') {
    if (/^(true|false)$/i.test(t)) return { kind: 'boolean', value: t.toLowerCase() === 'true' };
    return 'Has to be true or false';
  }
  return variable.type === 'string' ? { kind: 'string', value: text } : 'This kind of value cannot be edited here';
}

export function changeNumber(value: number, op: NumberOp, amount: number): number {
  if (op === 'multiply') return tidy(value * amount);
  if (op === 'add') return tidy(value + amount);
  if (op === 'set') return amount;
  return amount === 0 ? value : tidy(Math.round(value / amount) * amount);
}

// ---------------------------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------------------------

/** Every name in a collection has to be its own. Drops the renames that would clash with another variable. */
function checkNames(file: VarFile, wanted: Map<string, string>, skipped: Problem[]): Map<string, string> {
  const out = new Map(wanted);
  // Dropping one rename leaves its old name taken, which can rule out another, so this runs until nothing changes.
  for (let again = true; again; ) {
    again = false;
    const holder = new Map<string, VarInfo>();
    for (const v of file.variables) if (!out.has(v.id)) holder.set(`${v.collectionId}\n${v.name}`, v);
    for (const v of file.variables) {
      const to = out.get(v.id);
      if (to === undefined) continue;
      const key = `${v.collectionId}\n${to}`;
      const other = holder.get(key);
      if (other) {
        skipped.push({ name: v.name, reason: `Would become ${to}, which ${other.name === to ? 'is already in the collection' : `${other.name} becomes too`}` });
        out.delete(v.id);
        again = true;
      } else holder.set(key, v);
    }
  }
  return out;
}

export function planBulk(file: VarFile, ids: ReadonlyArray<string>, action: BulkAction): BulkPlan {
  const ix = indexVars(file);
  const picked: VarInfo[] = [];
  for (const id of ids) {
    const v = ix.byId.get(id);
    if (v) picked.push(v);
  }
  const plan: BulkPlan = { changes: [], same: 0, skipped: [] };
  const skip = (name: string, reason: string) => plan.skipped.push({ name, reason });

  if (action.kind === 'rename' || action.kind === 'group') {
    const wanted = new Map<string, string>();
    const pattern = action.kind === 'rename' && action.find !== '' ? searchPattern(action.find, action.regex, action.matchCase) : null;
    if (typeof pattern === 'string') return plan;
    for (const v of picked) {
      let to: string;
      if (action.kind === 'group') {
        const inner = action.keepInner && action.from !== '' && v.name.indexOf(`${action.from}/`) === 0 ? v.name.slice(action.from.length + 1) : action.keepInner && action.from === '' ? v.name : leafOf(v.name);
        to = action.to.trim() === '' ? inner : `${action.to}/${inner}`;
      } else {
        const head = action.lastOnly ? groupOf(v.name) : '';
        let part = action.lastOnly ? leafOf(v.name) : v.name;
        if (pattern) {
          pattern.lastIndex = 0;
          // A plain search puts the replacement in as typed, dollar signs and all.
          const replace = action.replace;
          part = action.regex ? part.replace(pattern, replace) : part.replace(pattern, () => replace);
        }
        part = applyCase(part, action.case);
        to = head === '' ? part : `${head}/${part}`;
      }
      to = safeVariableName(to);
      if (to === '') skip(v.name, 'Would be left without a name');
      else if (to === v.name) plan.same++;
      else wanted.set(v.id, to);
    }
    const ok = checkNames(file, wanted, plan.skipped);
    for (const v of picked) {
      const to = ok.get(v.id);
      if (to !== undefined) plan.changes.push({ id: v.id, name: v.name, field: 'name', from: v.name, to });
    }
    return plan;
  }

  if (action.kind === 'values') {
    for (const edit of action.edits) {
      const v = ix.byId.get(edit.id);
      if (!v) continue;
      const to = readCell(ix, v, edit.text);
      if (typeof to === 'string') skip(v.name, to);
      else if (sameValue(v.values[edit.mode], to)) plan.same++;
      else plan.changes.push({ id: v.id, name: v.name, field: 'value', mode: edit.mode, from: v.values[edit.mode], to });
    }
    return plan;
  }

  for (const v of picked) {
    if (action.kind === 'delete') {
      plan.changes.push({ id: v.id, name: v.name, field: 'delete' });
    } else if (action.kind === 'publish') {
      if (v.hidden === action.hidden) plan.same++;
      else plan.changes.push({ id: v.id, name: v.name, field: 'hidden', from: v.hidden, to: action.hidden });
    } else if (action.kind === 'scopes') {
      const to = scopesThatFit(v.type, action.scopes);
      if (!to) skip(v.name, v.type === 'boolean' ? 'A true or false variable has no scopes to choose' : 'None of the chosen places can take this kind of variable');
      else if (sameList(v.scopes, to)) plan.same++;
      else plan.changes.push({ id: v.id, name: v.name, field: 'scopes', from: v.scopes, to });
    } else if (action.kind === 'code') {
      const collection = ix.collections.get(v.collectionId);
      const from = v.syntax[action.platform] || null;
      const to = action.pattern === null || action.pattern.trim() === '' ? null : fillPattern(action.pattern.trim(), v.name, collection ? collection.name : '');
      if (from === to) plan.same++;
      else plan.changes.push({ id: v.id, name: v.name, field: 'syntax', platform: action.platform, from, to });
    } else {
      const wantedType = action.kind;
      if (v.type !== wantedType) {
        skip(v.name, wantedType === 'color' ? 'Is not a colour' : 'Is not a number');
        continue;
      }
      const collection = ix.collections.get(v.collectionId);
      for (const mode of collection ? collection.modes : []) {
        if (action.modes !== null && action.modes.indexOf(mode.id) === -1) continue;
        const from = v.values[mode.id];
        if (!from) continue;
        if (from.kind === 'alias') {
          skip(v.name, `Follows another variable in ${mode.name}`);
          continue;
        }
        let to: VarValue | null = null;
        if (action.kind === 'color' && from.kind === 'color') to = { kind: 'color', color: shiftColor(from.color, action.shift) };
        if (action.kind === 'number' && from.kind === 'number') to = { kind: 'number', value: changeNumber(from.value, action.op, action.amount) };
        if (!to) skip(v.name, `Has its own opacity in ${mode.name}, which this tool does not edit`);
        else if (sameValue(from, to)) plan.same++;
        else plan.changes.push({ id: v.id, name: v.name, field: 'value', mode: mode.id, from, to });
      }
    }
  }
  if (action.kind === 'delete' && action.keepValues) {
    const gone = new Set(ids);
    for (const v of file.variables) {
      if (gone.has(v.id)) continue;
      const collection = ix.collections.get(v.collectionId);
      for (const mode of collection ? collection.modes : []) {
        const from = v.values[mode.id];
        if (from && from.kind === 'other' && from.refs.some((id) => gone.has(id))) skip(v.name, `Will be left pointing at nothing in ${mode.name}, because its colour has its own opacity`);
        if (!from || from.kind !== 'alias' || !gone.has(from.id)) continue;
        // Step over the deleted ones: whatever the last of them points to or holds is what this one takes over.
        let to: VarValue | undefined = from;
        for (let i = 0; i < 20 && to && to.kind === 'alias' && gone.has(to.id); i++) {
          const next = ix.byId.get(to.id);
          const home = next && ix.collections.get(next.collectionId);
          const same = home && home.modes.find((m) => m.name === mode.name);
          to = next && home ? next.values[same ? same.id : home.defaultModeId] : undefined;
        }
        if (to && to.kind !== 'other' && !(to.kind === 'alias' && (gone.has(to.id) || !(ix.byId.has(to.id) || ix.outside.has(to.id))))) plan.changes.unshift({ id: v.id, name: v.name, field: 'value', mode: mode.id, from, to });
        else skip(v.name, `Will be left pointing at nothing in ${mode.name}, because its value could not be read`);
      }
    }
  }
  return plan;
}

/** The order to rename in, with a stop at a temporary name where two variables trade names. */
export function renameSteps(changes: ReadonlyArray<{ id: string; from: string; to: string; collectionId: string }>): Array<{ id: string; to: string }> {
  const steps: Array<{ id: string; to: string }> = [];
  const held = new Map<string, string>();
  for (const c of changes) held.set(`${c.collectionId}\n${c.from}`, c.id);
  let left = changes.slice();
  let spare = 0;
  while (left.length > 0) {
    const blocked: typeof left = [];
    for (const c of left) {
      const holder = held.get(`${c.collectionId}\n${c.to}`);
      if (holder !== undefined && holder !== c.id) {
        blocked.push(c);
        continue;
      }
      steps.push({ id: c.id, to: c.to });
      if (held.get(`${c.collectionId}\n${c.from}`) === c.id) held.delete(`${c.collectionId}\n${c.from}`);
    }
    if (blocked.length === left.length) {
      // Every one waits for another: step one aside to break the ring.
      const c = blocked[0];
      steps.push({ id: c.id, to: `${c.to} (moving ${++spare})` });
      held.delete(`${c.collectionId}\n${c.from}`);
    }
    left = blocked;
  }
  return steps;
}
