// What variables are worth in every mode, for the code's custom properties and for the specs sheet.
import type { SnapVariable } from '../lib/snapshot';

/** Aliases can point at aliases. Past this many steps something is going in circles. */
const MAX_STEPS = 12;
const TYPES: Partial<Record<VariableResolvedDataType, SnapVariable['type']>> = { COLOR: 'color', FLOAT: 'number', STRING: 'string', BOOLEAN: 'boolean' };

const isAlias = (value: VariableValue | undefined): value is VariableAlias => typeof value === 'object' && value !== null && 'type' in value && value.type === 'VARIABLE_ALIAS';

/** Ids of every variable bound to a layer or anything inside it. */
export function boundIds(root: SceneNode): string[] {
  const out: string[] = [];
  const take = (value: unknown) => {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(take);
      return;
    }
    const alias = value as { type?: string; id?: string };
    if (alias.type === 'VARIABLE_ALIAS' && alias.id) {
      if (out.indexOf(alias.id) === -1) out.push(alias.id);
    } else {
      for (const key of Object.keys(value)) take((value as Record<string, unknown>)[key]);
    }
  };
  const visit = (node: SceneNode) => {
    take(node.boundVariables);
    // Colours are read from the paints as well: a gradient keeps its variables on its stops.
    for (const list of ['fills' in node ? node.fills : [], 'strokes' in node ? node.strokes : [], 'effects' in node ? node.effects : []]) {
      if (!Array.isArray(list)) continue;
      for (const entry of list as Array<Paint | Effect>) {
        if ('boundVariables' in entry) take(entry.boundVariables);
        if ('gradientStops' in entry) for (const stop of entry.gradientStops) take(stop.boundVariables);
      }
    }
    if ('children' in node) node.children.forEach(visit);
  };
  visit(root);
  return out;
}

export class VariableReader {
  private variables = new Map<string, Variable | null>();
  private collections = new Map<string, VariableCollection | null>();

  /** The variable, or null when it is gone or its library is not reachable. */
  async variable(id: string): Promise<Variable | null> {
    const known = this.variables.get(id);
    if (known !== undefined) return known;
    let found: Variable | null = null;
    try {
      found = await figma.variables.getVariableByIdAsync(id);
    } catch (_e) {
      found = null;
    }
    this.variables.set(id, found);
    return found;
  }

  async collection(id: string): Promise<VariableCollection | null> {
    const known = this.collections.get(id);
    if (known !== undefined) return known;
    let found: VariableCollection | null = null;
    try {
      found = await figma.variables.getVariableCollectionByIdAsync(id);
    } catch (_e) {
      found = null;
    }
    this.collections.set(id, found);
    return found;
  }

  /** Follow aliases to a plain value. In another collection the mode with the same name is used, or else its default. */
  private async resolve(variable: Variable, modeId: string, modeName: string): Promise<{ value: Exclude<VariableValue, VariableAlias> | null; alias?: string }> {
    let value = variable.valuesByMode[modeId];
    let alias: string | undefined;
    for (let step = 0; isAlias(value) && step < MAX_STEPS; step++) {
      const next = await this.variable(value.id);
      if (!next) return { value: null, alias };
      if (alias === undefined) alias = next.name;
      const collection = await this.collection(next.variableCollectionId);
      const same = collection ? collection.modes.filter((m) => m.name === modeName)[0] : undefined;
      const mode = same ? same.modeId : collection ? collection.defaultModeId : Object.keys(next.valuesByMode)[0];
      value = next.valuesByMode[mode];
    }
    return { value: value === undefined || isAlias(value) ? null : value, alias };
  }

  /** The collections these variables come from, and those of every variable they point at. */
  async collectionsBehind(ids: ReadonlyArray<string>): Promise<VariableCollection[]> {
    const seen: string[] = [];
    const out: VariableCollection[] = [];
    let next = ids.slice();
    for (let step = 0; next.length > 0 && step < MAX_STEPS; step++) {
      const further: string[] = [];
      for (const id of next) {
        if (seen.indexOf(id) !== -1) continue;
        seen.push(id);
        const variable = await this.variable(id);
        if (!variable) continue;
        const collection = await this.collection(variable.variableCollectionId);
        if (collection && out.indexOf(collection) === -1) out.push(collection);
        for (const mode of Object.keys(variable.valuesByMode)) {
          const value = variable.valuesByMode[mode];
          if (isAlias(value)) further.push(value.id);
        }
      }
      next = further;
    }
    return out;
  }

  async describe(id: string): Promise<SnapVariable | null> {
    const variable = await this.variable(id);
    if (!variable) return null;
    const type = TYPES[variable.resolvedType];
    // Expressions and newer kinds have no value to print.
    if (!type) return null;
    const collection = await this.collection(variable.variableCollectionId);
    const all = collection ? collection.modes : Object.keys(variable.valuesByMode).map((modeId) => ({ modeId, name: '' }));
    const first = collection ? collection.defaultModeId : '';
    const modes = all.filter((m) => m.modeId === first).concat(all.filter((m) => m.modeId !== first));
    const out: SnapVariable = { name: variable.name, type, collection: collection ? collection.name : '', collectionId: collection ? collection.id : '', modes: [] };
    for (const mode of modes) {
      const { value, alias } = await this.resolve(variable, mode.modeId, mode.name);
      if (value === null) continue;
      const plain = typeof value === 'object' ? { r: (value as RGBA).r, g: (value as RGBA).g, b: (value as RGBA).b, a: 'a' in value ? (value as RGBA).a : 1 } : value;
      const entry: SnapVariable['modes'][number] = { id: mode.modeId, name: mode.name, value: plain };
      if (alias) entry.alias = alias;
      out.modes.push(entry);
    }
    return out.modes.length > 0 ? out : null;
  }
}
