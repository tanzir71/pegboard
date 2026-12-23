// Proofread, sandbox side: gather text to check, and apply accepted corrections to exactly the span they name.
// The model is called from the panel; nothing here touches the network.
import { loadFonts } from '@ofp/sandbox';
import { locateSpan } from '../lib/edits';
import type { ProofApplied, ProofFix, ProofGather } from '../lib/proofread';
import { fullPath } from '../sandbox/scope';
import { collectText, replaceRange, textNodeById } from '../sandbox/text';

const MAX_LAYERS = 4000;

export const proofreadHandlers = {
  /** Visible text in the selection, or on the page when nothing is selected. */
  'proofread.gather': async (): Promise<ProofGather> => {
    const selection = figma.currentPage.selection;
    const scope: 'selection' | 'page' = selection.length > 0 ? 'selection' : 'page';
    const roots = scope === 'selection' ? selection : figma.currentPage.children;
    const found = await collectText(roots, { hidden: false, instances: true, limit: MAX_LAYERS });
    return {
      layers: found.nodes.map((n) => ({ id: n.id, path: fullPath(n, 4), text: n.characters })),
      scope,
      hidden: found.hidden,
      truncated: found.truncated,
    };
  },

  /** Apply fixes in the order given. Each one is looked up in the layer as it reads at that moment. */
  'proofread.apply': async (p: { fixes: ProofFix[] }): Promise<ProofApplied> => {
    const out: ProofApplied = { applied: [], stale: [], missingFont: [], gone: [] };
    for (const fix of p.fixes) {
      const node = await textNodeById(fix.id);
      if (!node) {
        out.gone.push(fix.key);
        continue;
      }
      const span = locateSpan(node.characters, fix.original);
      if (!span) {
        out.stale.push(fix.key);
        continue;
      }
      if (!(await loadFonts(node))) {
        out.missingFont.push(fix.key);
        continue;
      }
      replaceRange(node, span.start, span.end, fix.suggestion);
      out.applied.push(fix.key);
    }
    if (out.applied.length > 0) figma.commitUndo();
    return out;
  },
};
