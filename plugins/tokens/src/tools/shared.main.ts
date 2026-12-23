// Sandbox code shared by every tool that writes variables: list collections, then create or update variables from a plan.
import { emit, pause } from '@ofp/sandbox';
import type { CollectionSummary, TokenType } from '../lib/model';
import { explainModeError } from '../lib/modes';
import { planImport, type CollectionTarget, type ImportGroup, type PlanOptions, type PlannedValue, type Problem } from '../lib/plan';
import { readTokenSet } from './export.main';

export interface ApplyResult {
  created: number;
  updated: number;
  unchanged: number;
  /** Existing variables left alone because the tool was told to skip them. */
  skippedExisting: number;
  /** Values written as references to another variable. */
  aliases: number;
  collectionsCreated: string[];
  modesAdded: string[];
  /** Everything that was not written, with the reason. */
  skipped: Problem[];
}

const FIGMA_TYPE: Record<TokenType, VariableResolvedDataType> = { color: 'COLOR', number: 'FLOAT', string: 'STRING', boolean: 'BOOLEAN' };

export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === 'string' ? err : 'Unknown error';
}

export async function listCollections(): Promise<CollectionSummary[]> {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  return collections.map((c) => ({ id: c.id, name: c.name, modes: c.modes.map((m) => m.name), count: c.variableIds.length }));
}

export async function getCollection(id: string): Promise<VariableCollection> {
  const collection = await figma.variables.getVariableCollectionByIdAsync(id);
  if (!collection) throw new Error('That collection is no longer in the file. Go back and open the tool again.');
  return collection;
}

export function checkTarget(target: CollectionTarget): void {
  if (!target.id && target.name.trim() === '') throw new Error('Give the new collection a name.');
}

/**
 * Plans the groups against the file as it is right now and writes the result: collections and modes first,
 * then variables with their plain values, then references as aliases once every target exists.
 * Does not commit undo, so a caller can add its own changes to the same step.
 */
export async function applyGroups(
  groups: ImportGroup[],
  options: PlanOptions = {},
  progressEvent?: string,
): Promise<{ result: ApplyResult; variables: Map<string, Variable> }> {
  const plan = planImport(groups, await readTokenSet(null, false), options);
  const result: ApplyResult = {
    created: 0,
    updated: 0,
    unchanged: 0,
    skippedExisting: plan.skippedExisting,
    aliases: 0,
    collectionsCreated: [],
    modesAdded: [],
    skipped: plan.problems.slice(),
  };

  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const locals = await figma.variables.getLocalVariablesAsync();
  const key = (collectionId: string, name: string) => `${collectionId}\n${name}`;
  const collectionById = new Map<string, VariableCollection>();
  const collectionByName = new Map<string, VariableCollection>();
  for (const c of collections) {
    collectionById.set(c.id, c);
    if (!collectionByName.has(c.name)) collectionByName.set(c.name, c);
  }
  const variables = new Map<string, Variable>();
  for (const v of locals) variables.set(key(v.variableCollectionId, v.name), v);

  /** What this call wrote or confirmed, by "collection name\nvariable name". */
  const written = new Map<string, Variable>();
  const pending: Array<{ variable: Variable; modeId: string; target: { collection: string; name: string }; label: string }> = [];

  const write = (variable: Variable, modeId: string, value: PlannedValue, label: string) => {
    if (value.kind === 'alias') {
      pending.push({ variable, modeId, target: value, label });
      return;
    }
    try {
      variable.setValueForMode(modeId, value.kind === 'color' ? { r: value.color.r, g: value.color.g, b: value.color.b, a: value.color.a } : value.value);
    } catch (err) {
      result.skipped.push({ name: label, reason: `Figma did not accept the value: ${errorText(err)}` });
    }
  };

  let total = 0;
  for (const pc of plan.collections) total += pc.variables.length;
  let done = 0;

  for (const pc of plan.collections) {
    if (pc.variables.length === 0) continue;
    let collection = pc.id ? collectionById.get(pc.id) : undefined;
    if (!collection) {
      collection = figma.variables.createVariableCollection(pc.name);
      result.collectionsCreated.push(pc.name);
    }
    // References name their collection; the one being written wins over another that shares the name.
    collectionByName.set(pc.name, collection);

    const modeIds = new Map<string, string>();
    for (const m of collection.modes) modeIds.set(m.name, m.modeId);
    modeIds.set('', collection.defaultModeId);
    if (pc.renameDefault !== null) {
      try {
        collection.renameMode(collection.defaultModeId, pc.renameDefault);
      } catch (err) {
        result.skipped.push({ name: pc.name, reason: `Could not rename the first mode to "${pc.renameDefault}": ${errorText(err)}` });
      }
      modeIds.set(pc.renameDefault, collection.defaultModeId);
    }
    for (const name of pc.addModes) {
      try {
        modeIds.set(name, collection.addMode(name));
        result.modesAdded.push(name);
      } catch (err) {
        // Most often the plan's mode limit. The values for this mode are left out; everything else still goes in.
        result.skipped.push({ name: pc.name, reason: explainModeError(errorText(err), name) });
      }
    }

    for (const pv of pc.variables) {
      done++;
      if (done % 50 === 0) {
        if (progressEvent) emit(progressEvent, { done, total });
        await pause();
      }
      let variable = variables.get(key(collection.id, pv.name));
      let created = false;
      if (!variable) {
        if (!pv.values.some((v) => modeIds.has(v.mode))) {
          result.skipped.push({ name: pv.name, reason: 'Only has values for a mode that could not be added' });
          continue;
        }
        try {
          variable = figma.variables.createVariable(pv.name, collection, FIGMA_TYPE[pv.type]);
        } catch (err) {
          result.skipped.push({ name: pv.name, reason: `Figma did not accept it: ${errorText(err)}` });
          continue;
        }
        created = true;
        variables.set(key(collection.id, pv.name), variable);
        try {
          variable.scopes = pv.scopes as VariableScope[];
        } catch (_err) {
          // An unusual scope for this type: Figma's default (every scope) stays.
        }
      }
      written.set(`${pc.name}\n${pv.name}`, variable);
      if (pv.description !== null && variable.description !== pv.description) variable.description = pv.description;

      const filled = new Set<string>();
      let first: PlannedValue | null = null;
      let inDefault: PlannedValue | null = null;
      for (const entry of pv.values) {
        const modeId = modeIds.get(entry.mode);
        if (!modeId) continue;
        filled.add(modeId);
        if (!first) first = entry.value;
        if (modeId === collection.defaultModeId) inDefault = entry.value;
        if (created || entry.changed) write(variable, modeId, entry.value, entry.mode === '' ? pv.name : `${pv.name} (${entry.mode})`);
      }
      if (created) {
        // A new variable gets a real value in every mode, not Figma's blank default.
        const fill = inDefault || first;
        if (fill) for (const m of collection.modes) if (!filled.has(m.modeId)) write(variable, m.modeId, fill, pv.name);
        result.created++;
      } else if (pv.action === 'unchanged') {
        result.unchanged++;
      } else {
        result.updated++;
      }
    }
  }

  for (const p of pending) {
    const collection = collectionByName.get(p.target.collection);
    const target = collection ? variables.get(key(collection.id, p.target.name)) : undefined;
    if (!target) {
      result.skipped.push({ name: p.label, reason: `Points to ${p.target.name}, which could not be created` });
      continue;
    }
    try {
      p.variable.setValueForMode(p.modeId, figma.variables.createVariableAlias(target));
      result.aliases++;
    } catch (err) {
      result.skipped.push({ name: p.label, reason: `Could not point it at ${p.target.name}: ${errorText(err)}` });
    }
  }
  if (progressEvent) emit(progressEvent, { done: total, total });
  return { result, variables: written };
}
