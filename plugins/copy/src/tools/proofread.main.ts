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
    const found = await collectText(roots, { hidden: false, instances: true, limit: MAX_LAYERS, variables: 'none' });
    return {
      layers: found.nodes.map((n) => ({ id: n.id, path: fullPath(n, 4), text: n.characters })),
      scope,
      hidden: found.hidden,
      bound: found.bound,
      truncated: found.truncated,
    };
  },

  /** Apply fixes in the order given. Each one is looked up in the layer as it reads at that moment. */
  'proofread.apply': async (p: { fixes: ProofFix[] }): Promise<ProofApplied> => {
    const out: ProofApplied = { applied: [], stale: [], missingFont: [], gone: [] };
    // What each layer reads when all of its fixes are in. An instance gets there by itself when its component is fixed first.
    const nodes: Record<string, TextNode | null> = {};
    const goal: Record<string, string> = {};
    for (const fix of p.fixes) {
      const node = fix.id in nodes ? nodes[fix.id] : await textNodeById(fix.id);
      nodes[fix.id] = node;
      if (!node) continue;
      const text = fix.id in goal ? goal[fix.id] : node.characters;
      const span = locateSpan(text, fix.original);
      goal[fix.id] = span ? text.slice(0, span.start) + fix.suggestion + text.slice(span.end) : text;
    }
    const mine: Record<string, boolean> = {};
    for (const fix of p.fixes) {
      const node = nodes[fix.id];
      if (!node || node.removed) {
        out.gone.push(fix.key);
        continue;
      }
      if (!mine[fix.id] && locateSpan(goal[fix.id], fix.suggestion) && node.characters === goal[fix.id]) {
        out.applied.push(fix.key);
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
      mine[fix.id] = true;
      out.applied.push(fix.key);
    }
    if (out.applied.length > 0) figma.commitUndo();
    return out;
  },
};
