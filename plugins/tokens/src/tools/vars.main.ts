// Reads every local variable by id, for the tools that follow references exactly: Bulk edit, Usage, Modes and Rebind.
import { pause } from '@ofp/sandbox';
import type { OutsideVar, VarFile, VarInfo, VarType, VarValue } from '../lib/vars';
import { mapReactions, usesIn } from '../lib/reactions';

const TYPES: Partial<Record<VariableResolvedDataType, VarType>> = { COLOR: 'color', FLOAT: 'number', STRING: 'string', BOOLEAN: 'boolean' };
export const typeOf = (resolved: VariableResolvedDataType): VarType => TYPES[resolved] || 'other';

const isAlias = (raw: unknown): raw is VariableAlias => typeof raw === 'object' && raw !== null && (raw as { type?: unknown }).type === 'VARIABLE_ALIAS';

export function toVarValue(raw: VariableValue): VarValue {
  if (typeof raw === 'number') return { kind: 'number', value: raw };
  if (typeof raw === 'string') return { kind: 'string', value: raw };
  if (typeof raw === 'boolean') return { kind: 'boolean', value: raw };
  if (isAlias(raw)) return { kind: 'alias', id: raw.id };
  if ('r' in raw) return { kind: 'color', color: { r: raw.r, g: raw.g, b: raw.b, a: 'a' in raw ? raw.a : 1 } };
  return { kind: 'other', text: JSON.stringify(raw), refs: usesIn(raw).variables };
}

/** A value to hand to setValueForMode. */
export function fromVarValue(value: VarValue): VariableValue | null {
  if (value.kind === 'color') return { r: value.color.r, g: value.color.g, b: value.color.b, a: value.color.a };
  if (value.kind === 'alias') return { type: 'VARIABLE_ALIAS', id: value.id };
  return value.kind === 'other' ? null : value.value;
}

/** A value with the variables it points to replaced: a plain reference, or a colour made of one and its own opacity. */
export const repoint = (raw: VariableValue, to: (id: string) => Variable | null | undefined): VariableValue =>
  mapReactions(raw, {
    variable: (id) => {
      const next = to(id);
      return next ? next.id : id;
    },
  }).data;

/** Collections that extend another one. They hold overrides only, so no tool here edits them. */
export const isExtended = (c: VariableCollection): boolean => (c as { isExtension?: boolean }).isExtension === true;

export async function readVarFile(): Promise<VarFile> {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const variables = await figma.variables.getLocalVariablesAsync();
  const byId = new Map<string, Variable>();
  for (const v of variables) byId.set(v.id, v);
  const file: VarFile = { collections: [], variables: [], outside: [], overrideRefs: [] };
  const wanted = new Set<string>();

  for (const c of collections) {
    if (isExtended(c)) {
      const overrides = (c as unknown as { variableOverrides?: Record<string, unknown> }).variableOverrides || {};
      for (const id of usesIn(overrides).variables) {
        file.overrideRefs.push({ collection: c.name, id });
        wanted.add(id);
      }
      continue;
    }
    file.collections.push({ id: c.id, name: c.name, modes: c.modes.map((m) => ({ id: m.modeId, name: m.name })), defaultModeId: c.defaultModeId });
    for (const id of c.variableIds) {
      const v = byId.get(id);
      if (!v) continue;
      const info: VarInfo = { id, name: v.name, type: typeOf(v.resolvedType), collectionId: c.id, description: v.description, scopes: v.scopes.slice(), hidden: v.hiddenFromPublishing, syntax: Object.assign({}, v.codeSyntax) as VarInfo['syntax'], values: {} };
      const raw = v.valuesByMode;
      for (const m of c.modes) {
        if (raw[m.modeId] === undefined) continue;
        const value = toVarValue(raw[m.modeId]);
        info.values[m.modeId] = value;
        if (value.kind === 'alias') wanted.add(value.id);
        if (value.kind === 'other') for (const ref of value.refs) wanted.add(ref);
      }
      file.variables.push(info);
      if (file.variables.length % 500 === 0) await pause();
    }
  }
  const ids: string[] = [];
  wanted.forEach((id) => {
    if (!byId.has(id)) ids.push(id);
  });
  for (const id of ids) {
    const found = await readOutside(id);
    if (found) file.outside.push(found);
  }
  return file;
}

/** A variable that is not local: from a library, or null when it no longer exists anywhere. */
export async function readOutside(id: string): Promise<OutsideVar | null> {
  let v: Variable | null = null;
  try {
    v = await figma.variables.getVariableByIdAsync(id);
  } catch (_err) {
    return null;
  }
  // Figma can still hand back a variable that was deleted from this file: it is neither remote nor in the local list.
  if (!v || !v.remote) return null;
  const c = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
  const raw = c ? v.valuesByMode[c.defaultModeId] : undefined;
  return { id: v.id, name: v.name, collection: c ? c.name : 'Library', type: typeOf(v.resolvedType), value: raw === undefined ? null : toVarValue(raw) };
}
