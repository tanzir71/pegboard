// Modes, sandbox side: reads collections for the comparison table, copies one mode into another, writes a generated
// dark mode, and adds, renames, moves, duplicates and deletes modes and whole collections.
import { emit } from '@ofp/sandbox';
import { planDark } from '../lib/darkmode';
import type { TokenSet } from '../lib/model';
import { copyName, planCollectionCopy, planModeCopy, planModeSwap, type ModeRef, type ValueMove } from '../lib/modeplan';
import { explainModeError } from '../lib/modes';
import type { Problem } from '../lib/plan';
import { mapReactions, usesIn } from '../lib/reactions';
import type { VarFile } from '../lib/vars';
import { eachLayer } from './bindings.main';
import { readTokenSet } from './export.main';
import { errorText, getCollection } from './shared.main';
import { fromVarValue, isExtended, readVarFile, repoint } from './vars.main';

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

export interface MoveResult {
  /** The mode that was moved, by name: ids stay where they are. */
  name: string;
  /** Layers, pages and interactions that were set to one of the two modes and follow it to its new place. */
  repinned: number;
  failed: Problem[];
}

export interface CollectionCopyResult {
  collectionId: string;
  collection: string;
  created: number;
  updated: number;
  kept: number;
  modes: number;
  failed: Problem[];
}

async function editable(id: string): Promise<VariableCollection> {
  const collection = await getCollection(id);
  if (isExtended(collection)) throw new Error('This collection extends another one, so its modes are managed there.');
  return collection;
}

async function writeMoves(moves: ReadonlyArray<ValueMove>): Promise<CopyResult> {
  const result: CopyResult = { copied: 0, same: 0, failed: [] };
  const byId = new Map<string, Variable>();
  for (const v of await figma.variables.getLocalVariablesAsync()) byId.set(v.id, v);
  for (const move of moves) {
    const variable = byId.get(move.id);
    const value = fromVarValue(move.to);
    if (!variable || value === null) continue;
    try {
      variable.setValueForMode(move.mode, value);
      result.copied++;
    } catch (err) {
      result.failed.push({ name: move.name, reason: errorText(err) });
    }
  }
  return result;
}

/** Gives the second variable everything about the first but its values. */
function copySettings(from: Variable, to: Variable): void {
  if (from.description !== '') to.description = from.description;
  to.hiddenFromPublishing = from.hiddenFromPublishing;
  try {
    to.scopes = from.scopes.slice();
  } catch (_err) {
    // A kind of variable without scopes.
  }
  const syntax = from.codeSyntax;
  for (const platform of Object.keys(syntax) as CodeSyntaxPlatform[]) to.setVariableCodeSyntax(platform, syntax[platform] as string);
}

/** Two modes trade places: everything set to one of them is set to the other. */
async function repin(collection: VariableCollection, a: string, b: string): Promise<number> {
  await figma.loadAllPagesAsync();
  const other = (id: string | undefined): string | null => (id === a ? b : id === b ? a : null);
  let count = 0;
  // Everything is read before anything is written: a layer in an instance shows its component's mode, so once that
  // is changed there is no telling whether the layer still has to be.
  const pins: Array<{ node: SceneNode | PageNode; want: string; follows: boolean }> = [];
  const clicks: SceneNode[] = [];
  let seen = 0;
  for (const page of figma.root.children) {
    const onPage = other(page.explicitVariableModes[collection.id]);
    if (onPage) pins.push({ node: page, want: onPage, follows: false });
    const base = seen;
    seen += await eachLayer(
      page.children,
      (node, inside) => {
        const want = other(node.explicitVariableModes[collection.id]);
        if (want) pins.push({ node, want, follows: inside || node.type === 'INSTANCE' });
        if (!inside && 'reactions' in node && usesIn(node.reactions).modes.some((id) => other(id) !== null)) clicks.push(node);
      },
      (n) => emit('modes.progress', { seen: base + n }),
    );
  }
  const pin = (node: SceneNode | PageNode, want: string) => {
    if (node.explicitVariableModes[collection.id] === want) return;
    node.setExplicitVariableModeForCollection(collection, want);
    count++;
  };
  for (const { node, want, follows } of pins) if (!follows) pin(node, want);
  for (const { node, want, follows } of pins) if (follows && !node.removed) pin(node, want);
  for (const node of clicks) {
    if (!('reactions' in node)) continue;
    const { data, changed } = mapReactions(node.reactions, { mode: (id) => other(id) || id });
    if (!changed) continue;
    await node.setReactionsAsync(data as Reaction[]);
    count++;
  }
  return count;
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

  /** The same collections with their ids, for the tabs that write from one to another. */
  'modes.file': (): Promise<VarFile> => readVarFile(),

  'modes.rename': async (p: { collectionId: string; modeId: string; name: string }): Promise<{ name: string }> => {
    const collection = await editable(p.collectionId);
    const before = modeName(collection, p.modeId);
    const name = p.name.trim();
    if (name === '') throw new Error('Give the mode a name.');
    if (name === before) return { name };
    if (collection.modes.some((m) => m.name === name)) throw new Error(`This collection already has a mode called "${name}".`);
    collection.renameMode(p.modeId, name);
    figma.commitUndo();
    return { name };
  },

  'modes.remove': async (p: { collectionId: string; modeId: string }): Promise<{ name: string }> => {
    const collection = await editable(p.collectionId);
    const name = modeName(collection, p.modeId);
    if (collection.modes.length < 2) throw new Error('A collection needs at least one mode. Delete the collection instead.');
    collection.removeMode(p.modeId);
    figma.commitUndo();
    return { name };
  },

  /** A new mode with the values of an existing one. */
  'modes.duplicate': async (p: { collectionId: string; modeId: string; name: string }): Promise<{ modeId: string; name: string; failed: Problem[] }> => {
    const collection = await editable(p.collectionId);
    const source = modeName(collection, p.modeId);
    const name = p.name.trim() || copyName(source, collection.modes.map((m) => m.name));
    const modeId = addMode(collection, name);
    const failed: Problem[] = [];
    for (const variable of await variablesOf(collection)) {
      const value = variable.valuesByMode[p.modeId];
      if (value === undefined) continue;
      try {
        variable.setValueForMode(modeId, value);
      } catch (err) {
        failed.push({ name: variable.name, reason: errorText(err) });
      }
    }
    figma.commitUndo();
    return { modeId, name, failed };
  },

  /** Figma gives plugins no way to reorder modes, so a mode moves by trading its name, values and uses with its neighbour. */
  'modes.move': async (p: { collectionId: string; modeId: string; by: -1 | 1 }): Promise<MoveResult> => {
    const collection = await editable(p.collectionId);
    const at = collection.modes.findIndex((m) => m.modeId === p.modeId);
    const name = modeName(collection, p.modeId);
    const neighbour = collection.modes[at + p.by];
    if (!neighbour) throw new Error(`${name} is already at the end.`);
    const result: MoveResult = { name, repinned: 0, failed: [] };
    const other = neighbour.name;
    for (const variable of await variablesOf(collection)) {
      const mine = variable.valuesByMode[p.modeId];
      const theirs = variable.valuesByMode[neighbour.modeId];
      if (mine === undefined || theirs === undefined || JSON.stringify(mine) === JSON.stringify(theirs)) continue;
      try {
        variable.setValueForMode(p.modeId, theirs);
        variable.setValueForMode(neighbour.modeId, mine);
      } catch (err) {
        result.failed.push({ name: variable.name, reason: errorText(err) });
      }
    }
    collection.renameMode(p.modeId, `${name} (moving)`);
    collection.renameMode(neighbour.modeId, name);
    collection.renameMode(p.modeId, other);
    result.repinned = await repin(collection, p.modeId, neighbour.modeId);
    figma.commitUndo();
    return result;
  },

  /** Copies one mode's values onto another, across collections, by variable name. */
  'modes.copyValues': async (p: { from: ModeRef; to: ModeRef }): Promise<CopyResult> => {
    const target = await editable(p.to.collection);
    modeName(await getCollection(p.from.collection), p.from.mode);
    modeName(target, p.to.mode);
    if (p.from.mode === p.to.mode) throw new Error('Pick two different modes.');
    const plan = planModeCopy(await readVarFile(), p.from, p.to);
    const result = await writeMoves(plan.moves);
    result.same = plan.same;
    result.failed = plan.skipped.concat(result.failed);
    figma.commitUndo();
    return result;
  },

  /** Trades the values of two modes. Their names and the layers set to them stay as they are. */
  'modes.swap': async (p: { collectionId: string; a: string; b: string }): Promise<CopyResult> => {
    const collection = await editable(p.collectionId);
    modeName(collection, p.a);
    modeName(collection, p.b);
    if (p.a === p.b) throw new Error('Pick two different modes.');
    const plan = planModeSwap(await readVarFile(), p.collectionId, p.a, p.b);
    const result = await writeMoves(plan.moves);
    // Two values per variable, one in each mode.
    result.copied = Math.round(result.copied / 2);
    result.same = plan.same;
    result.failed = plan.skipped.concat(result.failed);
    figma.commitUndo();
    return result;
  },

  /** A copy of a whole collection. References inside it point at the copies; references out of it stay. */
  'modes.duplicateCollection': async (p: { collectionId: string; name: string }): Promise<CollectionCopyResult> => {
    const source = await editable(p.collectionId);
    const all = await figma.variables.getLocalVariableCollectionsAsync();
    const name = p.name.trim() || copyName(source.name, all.map((c) => c.name));
    if (all.some((c) => c.name === name)) throw new Error(`There already is a collection called "${name}".`);
    const copy = figma.variables.createVariableCollection(name);
    const modeOf = new Map<string, string>();
    const result: CollectionCopyResult = { collectionId: copy.id, collection: name, created: 0, updated: 0, kept: 0, modes: source.modes.length, failed: [] };
    const modes = source.modes;
    copy.renameMode(copy.defaultModeId, modes[0].name);
    modeOf.set(modes[0].modeId, copy.defaultModeId);
    for (const mode of modes.slice(1)) {
      try {
        modeOf.set(mode.modeId, copy.addMode(mode.name));
      } catch (err) {
        // Half a copy is worse than none.
        copy.remove();
        throw new Error(`${explainModeError(errorText(err), mode.name)} Nothing was copied.`);
      }
    }
    const twin = new Map<string, Variable>();
    const originals: Variable[] = [];
    const byId = new Map<string, Variable>();
    for (const v of await variablesOf(source)) byId.set(v.id, v);
    for (const id of source.variableIds) {
      const original = byId.get(id);
      if (!original) continue;
      try {
        const made = figma.variables.createVariable(original.name, copy, original.resolvedType);
        copySettings(original, made);
        twin.set(id, made);
        originals.push(original);
        result.created++;
      } catch (err) {
        result.failed.push({ name: original.name, reason: errorText(err) });
      }
    }
    for (const original of originals) {
      const made = twin.get(original.id) as Variable;
      const values = original.valuesByMode;
      for (const mode of modes) {
        const raw = values[mode.modeId];
        if (raw === undefined) continue;
        try {
          made.setValueForMode(modeOf.get(mode.modeId) as string, repoint(raw, (id) => twin.get(id)));
        } catch (err) {
          result.failed.push({ name: original.name, reason: errorText(err) });
        }
      }
    }
    figma.commitUndo();
    return result;
  },

  /** Adds a collection's variables to another one. Modes are paired by name and none are added. */
  'modes.copyInto': async (p: { from: string; to: string; skipExisting: boolean }): Promise<CollectionCopyResult> => {
    const target = await editable(p.to);
    await getCollection(p.from);
    const plan = planCollectionCopy(await readVarFile(), p.from, p.to, p.skipExisting);
    if (!plan) throw new Error('Pick two different collections.');
    const result: CollectionCopyResult = { collectionId: target.id, collection: target.name, created: 0, updated: plan.update.length, kept: plan.kept, modes: plan.modes.length, failed: plan.skipped.slice() };
    const byId = new Map<string, Variable>();
    const inTarget = new Map<string, Variable>();
    for (const v of await figma.variables.getLocalVariablesAsync()) {
      byId.set(v.id, v);
      if (v.variableCollectionId === target.id) inTarget.set(v.name, v);
    }
    /** Source variable id to the variable that stands for it in the target. */
    const twin = new Map<string, Variable>();
    const write: Array<{ from: Variable; to: Variable }> = [];
    for (const v of await variablesOf(await getCollection(p.from))) {
      const there = inTarget.get(v.name);
      if (there && there.resolvedType === v.resolvedType) twin.set(v.id, there);
    }
    for (const { source, target: there } of plan.update) write.push({ from: byId.get(source.id) as Variable, to: byId.get(there.id) as Variable });
    for (const info of plan.create) {
      const from = byId.get(info.id) as Variable;
      try {
        const made = figma.variables.createVariable(from.name, target, from.resolvedType);
        copySettings(from, made);
        twin.set(from.id, made);
        write.push({ from, to: made });
        result.created++;
      } catch (err) {
        result.failed.push({ name: from.name, reason: errorText(err) });
      }
    }
    for (const { from, to } of write) {
      for (const mode of plan.modes) {
        const raw = from.valuesByMode[mode.source];
        if (raw === undefined) continue;
        const value = repoint(raw, (id) => twin.get(id));
        // A variable that only named its namesake in the other collection cannot be a copy of itself.
        if (usesIn(value).variables.indexOf(to.id) !== -1) {
          result.failed.push({ name: from.name, reason: 'Would point back to itself' });
          continue;
        }
        try {
          to.setValueForMode(mode.target, value);
        } catch (err) {
          result.failed.push({ name: from.name, reason: errorText(err) });
        }
      }
    }
    figma.commitUndo();
    return result;
  },
};
