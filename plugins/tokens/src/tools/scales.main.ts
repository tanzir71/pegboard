// Scales, sandbox side: writes a generated ramp or scale into a collection as variables.
import type { RGBA } from '@ofp/shared';
import type { CollectionSummary } from '../lib/model';
import { safeVariableName, type CollectionTarget, type ImportToken } from '../lib/plan';
import { applyGroups, checkTarget, listCollections, type ApplyResult } from './shared.main';

export interface ScaleVariable {
  name: string;
  value: { kind: 'color'; color: RGBA } | { kind: 'number'; value: number };
  /** Says what the number is for, which sets its scope: "fontsizes" or "spacing". */
  hint: string;
  scopes?: string[];
}

export const scalesHandlers = {
  'scales.collections': (): Promise<CollectionSummary[]> => listCollections(),
  'scales.create': async (p: { collection: CollectionTarget; variables: ScaleVariable[] }): Promise<ApplyResult> => {
    checkTarget(p.collection);
    if (p.variables.length === 0) throw new Error('There is nothing to create yet.');
    const tokens = p.variables.map(
      (v): ImportToken => ({
        name: safeVariableName(v.name),
        refs: [],
        type: v.value.kind,
        hint: v.hint,
        description: '',
        values: { '': v.value },
        loose: false,
        scopes: v.scopes,
      }),
    );
    const { result } = await applyGroups([{ collectionId: p.collection.id, collection: p.collection.name.trim(), tokens }]);
    figma.commitUndo();
    return result;
  },
};
