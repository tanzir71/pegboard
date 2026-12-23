// Modes, sandbox side: reads collections for the comparison table, copies one mode into another,
// writes a generated dark mode and adds modes.
import { planDark } from '../lib/darkmode';
import type { TokenSet } from '../lib/model';
import { explainModeError } from '../lib/modes';
import type { Problem } from '../lib/plan';
import { readTokenSet } from './export.main';
import { errorText, getCollection } from './shared.main';

export interface CopyResult {
  copied: number;
  /** Values that were already the same in both modes. */
  same: number;
  failed: Problem[];
}

export interface DarkResult {
  mode: string;
  modeCreated: boolean;
  colors: number;
  /** Colour variables that point at another variable; the same reference was written to the new mode. */
  aliases: number;
  failed: Problem[];
}

async function variablesOf(collection: VariableCollection): Promise<Variable[]> {
  const all = await figma.variables.getLocalVariablesAsync();
  return all.filter((v) => v.variableCollectionId === collection.id);
}

function modeName(collection: VariableCollection, modeId: string): string {
  const mode = collection.modes.find((m) => m.modeId === modeId);
  if (!mode) throw new Error('That mode is no longer in the collection. Go back and open the tool again.');
  return mode.name;
}

function addMode(collection: VariableCollection, raw: string): string {
  const name = raw.trim();
  if (name === '') throw new Error('Give the mode a name.');
  if (collection.modes.some((m) => m.name === name)) throw new Error(`This collection already has a mode called "${name}".`);
  try {
    return collection.addMode(name);
  } catch (err) {
    // Usually the plan's limit on modes. Say so in plain words.
    throw new Error(explainModeError(errorText(err), name));
  }
}

export const modesHandlers = {
  'modes.read': (): Promise<TokenSet> => readTokenSet(null, false),

  /** Copies every value, references included, from one mode to another. */
  'modes.copy': async (p: { collectionId: string; from: string; to: string }): Promise<CopyResult> => {
    const collection = await getCollection(p.collectionId);
    modeName(collection, p.from);
    modeName(collection, p.to);
    if (p.from === p.to) throw new Error('Pick two different modes.');
    const result: CopyResult = { copied: 0, same: 0, failed: [] };
    for (const variable of await variablesOf(collection)) {
      const value = variable.valuesByMode[p.from];
      if (value === undefined) continue;
      if (JSON.stringify(value) === JSON.stringify(variable.valuesByMode[p.to])) {
        result.same++;
        continue;
      }
      try {
        variable.setValueForMode(p.to, value);
        result.copied++;
      } catch (err) {
        result.failed.push({ name: variable.name, reason: errorText(err) });
      }
    }
    figma.commitUndo();
    return result;
  },

  /** Writes mirrored colours into an existing mode (`to`) or a new one (`name`). Only colour variables change. */
  'modes.dark': async (p: { collectionId: string; from: string; to: string | null; name: string; floor: number; blackPoint: number }): Promise<DarkResult> => {
    const collection = await getCollection(p.collectionId);
    modeName(collection, p.from);
    if (p.to === p.from) throw new Error('Pick a different mode to write to.');
    const set = await readTokenSet([collection.id], false);
    const tokens = set.collections.length > 0 ? set.collections[0].tokens : [];
    const plan = planDark(tokens, p.from, p.floor, p.blackPoint);
    if (plan.rows.length === 0 && plan.aliases === 0) throw new Error('This collection has no colour variables to mirror.');

    const modeId = p.to === null ? addMode(collection, p.name) : p.to;
    const result: DarkResult = { mode: modeName(collection, modeId), modeCreated: p.to === null, colors: 0, aliases: 0, failed: [] };
    const after = new Map<string, { r: number; g: number; b: number; a: number }>();
    for (const row of plan.rows) after.set(row.name, row.after);

    for (const variable of await variablesOf(collection)) {
      if (variable.resolvedType !== 'COLOR') continue;
      const source = variable.valuesByMode[p.from];
      const color = after.get(variable.name);
      try {
        if (color) {
          variable.setValueForMode(modeId, { r: color.r, g: color.g, b: color.b, a: color.a });
          result.colors++;
        } else if (source !== undefined && typeof source === 'object' && 'type' in source && source.type === 'VARIABLE_ALIAS') {
          // Aliases stay aliases: the dark mode points at the same variable, which has its own dark value.
          variable.setValueForMode(modeId, source);
          result.aliases++;
        }
      } catch (err) {
        result.failed.push({ name: variable.name, reason: errorText(err) });
      }
    }
    figma.commitUndo();
    return result;
  },

  'modes.add': async (p: { collectionId: string; name: string }): Promise<{ modeId: string; name: string }> => {
    const collection = await getCollection(p.collectionId);
    const modeId = addMode(collection, p.name);
    figma.commitUndo();
    return { modeId, name: p.name.trim() };
  },
};
