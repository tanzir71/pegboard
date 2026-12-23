// Import tokens, sandbox side: reads what the file has for the preview, then writes the parsed tokens.
import type { TokenSet } from '../lib/model';
import type { ImportGroup } from '../lib/plan';
import { readTokenSet } from './export.main';
import { applyGroups, type ApplyResult } from './shared.main';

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
  'import.read': (): Promise<TokenSet> => readTokenSet(null, false),
  /** Writes the groups. The plan is worked out again here, against the file as it is now. */
  'import.apply': async (p: { groups: ImportGroup[] }): Promise<ApplyResult> => {
    if (p.groups.every((g) => g.tokens.length === 0)) throw new Error('There are no tokens to import.');
    for (const g of p.groups) if (g.tokens.length > 0 && g.collection.trim() === '') throw new Error('Give the new collection a name.');
    const { result } = await applyGroups(p.groups, {}, 'import.progress');
    figma.commitUndo();
    return result;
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
