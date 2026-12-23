// Bulk edit, sandbox side: works the plan out again on the file as it is, then writes it as one undo step.
import { emit, pause } from '@ofp/sandbox';
import { planBulk, renameSteps, type BulkAction, type VarChange } from '../lib/bulk';
import type { Problem } from '../lib/plan';
import type { VarFile } from '../lib/vars';
import { errorText } from './shared.main';
import { fromVarValue, readVarFile } from './vars.main';

export interface BulkResult {
  /** Variables that changed, each counted once. */
  changed: number;
  deleted: number;
  /** Already the way the action would leave them. */
  same: number;
  skipped: Problem[];
}

export const bulkHandlers = {
  'bulk.read': (): Promise<VarFile> => readVarFile(),

  'bulk.apply': async (p: { ids: string[]; action: BulkAction }): Promise<BulkResult> => {
    const file = await readVarFile();
    const plan = planBulk(file, p.ids, p.action);
    const result: BulkResult = { changed: 0, deleted: 0, same: plan.same, skipped: plan.skipped.slice() };
    if (plan.changes.length === 0) return result;
    const byId = new Map<string, Variable>();
    for (const v of await figma.variables.getLocalVariablesAsync()) byId.set(v.id, v);
    const touched = new Set<string>();
    const fail = (name: string, err: unknown) => result.skipped.push({ name, reason: `Figma did not accept it: ${errorText(err)}` });

    const names = plan.changes.filter((c): c is VarChange & { field: 'name' } => c.field === 'name');
    if (names.length > 0) {
      const home = new Map<string, string>();
      for (const v of file.variables) home.set(v.id, v.collectionId);
      const before = new Map(names.map((c) => [c.id, c.name] as [string, string]));
      for (const step of renameSteps(names.map((c) => ({ id: c.id, from: c.from, to: c.to, collectionId: home.get(c.id) || '' })))) {
        const variable = byId.get(step.id);
        if (!variable) continue;
        try {
          variable.name = step.to;
          touched.add(step.id);
        } catch (err) {
          fail(before.get(step.id) || step.to, err);
        }
      }
    }

    let done = 0;
    for (const change of plan.changes) {
      if (change.field === 'name') continue;
      if (++done % 200 === 0) {
        emit('bulk.progress', { done, total: plan.changes.length });
        await pause();
      }
      const variable = byId.get(change.id);
      if (!variable) continue;
      try {
        if (change.field === 'value') {
          const value = fromVarValue(change.to);
          if (value !== null) variable.setValueForMode(change.mode, value);
        } else if (change.field === 'scopes') variable.scopes = change.to as VariableScope[];
        else if (change.field === 'hidden') variable.hiddenFromPublishing = change.to;
        else if (change.field === 'syntax') {
          if (change.to === null) variable.removeVariableCodeSyntax(change.platform);
          else variable.setVariableCodeSyntax(change.platform, change.to);
        } else {
          variable.remove();
          result.deleted++;
          continue;
        }
        touched.add(change.id);
      } catch (err) {
        fail(change.name, err);
      }
    }
    result.changed = touched.size;
    figma.commitUndo();
    return result;
  },
};
