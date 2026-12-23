// Import tokens, sandbox side: reads what the file has for the preview, then writes the parsed tokens.
import type { TokenSet } from '../lib/model';
import { planImport, type ImportExtra, type ImportGroup, type ImportStyle } from '../lib/plan';
import type { StyleNames } from '../lib/stylespec';
import { readTokenSet } from './export.main';
import { applyGroups, type ApplyResult } from './shared.main';
import { applyStyles, readStyleNames, variableFinder, type StyleResult } from './styles.write';

/** What the file has now: every variable, and the names of its styles. */
export type ImportFile = TokenSet & { styleNames?: StyleNames };
export type ImportResult = ApplyResult & { styles?: StyleResult };

/** The text of the last file the person imported from, kept on this machine so the panel can open on it. */
export interface ImportSource {
  name: string;
  text: string;
}

const LAST_KEY = 'import.last';
/** Client storage is small. A larger source is simply not remembered. */
const LAST_LIMIT = 400000;

export const importHandlers = {
  /** Every local collection with its variables, so the UI can show what an import would create, update or leave. */
  'import.read': async (): Promise<ImportFile> => Object.assign(await readTokenSet(null, false), { styleNames: await readStyleNames() }),
  /** Writes the groups. The plan is worked out again here, against the file as it is now. */
  'import.apply': async (p: { groups: ImportGroup[]; styles?: ImportStyle[]; extras?: ImportExtra[] }): Promise<ImportResult> => {
    const styles = p.styles || [];
    if (p.groups.every((g) => g.tokens.length === 0) && styles.length === 0) throw new Error('There are no tokens to import.');
    for (const g of p.groups) if (g.tokens.length > 0 && g.collection.trim() === '') throw new Error('Give the new collection a name.');
    // Styles are worked out before anything is written, while a name can still tell a new variable from an old one.
    const planned = styles.length > 0 ? planImport(p.groups, await readTokenSet(null, false), { styles, extras: p.extras, styleNames: await readStyleNames() }).styles : [];
    const { result, variables } = await applyGroups(p.groups, { extras: p.extras }, 'import.progress');
    const out: ImportResult = result;
    if (planned.length > 0) {
      out.styles = await applyStyles(planned.map((s) => s.spec), await variableFinder(variables));
      out.skipped = out.skipped.concat(out.styles.skipped);
    }
    figma.commitUndo();
    return out;
  },
  /** The source remembered from last time, or null. */
  'import.last': async (): Promise<ImportSource | null> => {
    const stored: unknown = await figma.clientStorage.getAsync(LAST_KEY);
    if (!stored || typeof stored !== 'object') return null;
    const source = stored as { name?: unknown; text?: unknown };
    if (typeof source.name !== 'string' || typeof source.text !== 'string' || source.text === '') return null;
    return { name: source.name, text: source.text };
  },
  /** Remembers the source for next time, or forgets it when given null. False when it is too large to keep. */
  'import.remember': async (p: { source: ImportSource | null }): Promise<boolean> => {
    if (!p.source || p.source.text.length > LAST_LIMIT) {
      await figma.clientStorage.setAsync(LAST_KEY, null);
      return p.source === null;
    }
    await figma.clientStorage.setAsync(LAST_KEY, { name: p.source.name, text: p.source.text });
    return true;
  },
};
