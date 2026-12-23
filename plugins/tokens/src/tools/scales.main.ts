// Scales, sandbox side: writes a generated ramp or scale into a collection as variables.
import type { RGBA } from '@ofp/shared';
import type { CollectionSummary } from '../lib/model';
import { safeVariableName, type CollectionTarget, type ImportToken } from '../lib/plan';
import type { StyleNames, StyleSpec } from '../lib/stylespec';
import type { VarFile } from '../lib/vars';
import { applyGroups, checkTarget, listCollections, type ApplyResult } from './shared.main';
import { applyStyles, readStyleNames, variableFinder, type StyleResult } from './styles.write';
import { readVarFile } from './vars.main';

export interface ScaleVariable {
  name: string;
  value: { kind: 'color'; color: RGBA } | { kind: 'number'; value: number };
  /** Says what the number is for, which sets its scope: "fontsizes" or "spacing". */
  hint: string;
  scopes?: string[];
}

export const scalesHandlers = {
  'scales.collections': (): Promise<CollectionSummary[]> => listCollections(),
  /** Writes variables, styles or both. A style bound to a variable of the same run finds it by name. */
  'scales.create': async (p: { collection: CollectionTarget; variables: ScaleVariable[]; styles?: StyleSpec[] }): Promise<ApplyResult & { styles?: StyleResult }> => {
    const styles = p.styles || [];
    if (p.variables.length === 0 && styles.length === 0) throw new Error('There is nothing to create yet.');
    let out: ApplyResult & { styles?: StyleResult } = { created: 0, updated: 0, unchanged: 0, skippedExisting: 0, aliases: 0, collectionsCreated: [], modesAdded: [], skipped: [] };
    let written = new Map<string, Variable>();
    if (p.variables.length > 0) {
      checkTarget(p.collection);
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
      const applied = await applyGroups([{ collectionId: p.collection.id, collection: p.collection.name.trim(), tokens }]);
      out = applied.result;
      written = applied.variables;
    }
    if (styles.length > 0) {
      out.styles = await applyStyles(styles, await variableFinder(written));
      out.skipped = out.skipped.concat(out.styles.skipped);
    }
    figma.commitUndo();
    return out;
  },
  /** What "From variables" reads: every variable, the names of the styles there are, and the font families installed. */
  'scales.file': async (): Promise<{ file: VarFile; styleNames: StyleNames; families: string[] }> => {
    const families = new Set<string>();
    for (const f of await figma.listAvailableFontsAsync()) families.add(f.fontName.family);
    return { file: await readVarFile(), styleNames: await readStyleNames(), families: Array.from(families) };
  },
};
