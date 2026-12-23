// Prototype interactions as plain data. A click can set a variable, switch a mode, or test one in a condition, so a
// variable that no layer shows may still be in use. The same walk finds references inside motion and shader settings.

type Json = { [key: string]: unknown };
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null;

export interface ReactionUses {
  /** Variable ids, each once. */
  variables: string[];
  /** Mode ids that a "switch mode" action sets. */
  modes: string[];
}

export function usesIn(data: unknown): ReactionUses {
  const out: ReactionUses = { variables: [], modes: [] };
  const add = (list: string[], id: unknown) => {
    if (typeof id === 'string' && id !== '' && list.indexOf(id) === -1) list.push(id);
  };
  const visit = (value: unknown, depth: number) => {
    if (!isObj(value) || depth > 40) return;
    if (Array.isArray(value)) {
      for (const v of value) visit(v, depth + 1);
      return;
    }
    // Inside an interaction the same word also marks a wrapper: { type: 'VARIABLE_ALIAS', value: { type, id } }.
    if (value.type === 'VARIABLE_ALIAS' && typeof value.id === 'string') {
      add(out.variables, value.id);
      return;
    }
    add(out.variables, value.variableId);
    add(out.modes, value.variableModeId);
    for (const key of Object.keys(value)) visit(value[key], depth + 1);
  };
  visit(data, 0);
  return out;
}

export interface ReactionMap {
  variable?: (id: string) => string;
  mode?: (id: string) => string;
}

/** A copy with variables and modes replaced. `changed` is false when nothing in it was. */
export function mapReactions<T>(data: T, map: ReactionMap): { data: T; changed: boolean } {
  let changed = false;
  const swap = (id: unknown, by: ((id: string) => string) | undefined): unknown => {
    if (typeof id !== 'string' || !by) return id;
    const next = by(id);
    if (next !== id) changed = true;
    return next;
  };
  const visit = (value: unknown): unknown => {
    if (!isObj(value)) return value;
    if (Array.isArray(value)) return value.map(visit);
    const out: Json = {};
    const alias = value.type === 'VARIABLE_ALIAS';
    for (const key of Object.keys(value)) {
      if (alias && key === 'id') out.id = swap(value.id, map.variable);
      else if (key === 'variableId') out.variableId = swap(value.variableId, map.variable);
      else if (key === 'variableModeId') out.variableModeId = swap(value.variableModeId, map.mode);
      else out[key] = visit(value[key]);
    }
    // Reactions read back with both the old `action` and the new `actions`; only the list can be written.
    if (Array.isArray(out.actions) && 'action' in out) delete out.action;
    return out;
  };
  return { data: visit(data) as T, changed };
}
