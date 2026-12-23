// Rewrite, sandbox side: read the selected text layers and what they have room for, measure versions, write the chosen ones.
// The model is called from the panel; nothing here touches the network.
import { loadFonts, pause } from '@ofp/sandbox';
import type { Measured, RewriteApplied, RewriteChange, RewriteGather, RewriteLayer, Room } from '../lib/rewrite';
import { fullPath } from '../sandbox/scope';
import { setMarkedText, markedText } from '../sandbox/styles';
import { collectText, showsVariable, textNodeById } from '../sandbox/text';

const MAX_LAYERS = 120;

const isFixed = (node: TextNode): boolean => node.textAutoResize === 'NONE' || node.textAutoResize === 'TRUNCATE' || (node.textTruncation === 'ENDING' && node.maxLines !== null);

/** Work on a throwaway copy of the layer, so the layer itself is not touched. Null when its text cannot be changed. */
async function withProbe<T>(node: TextNode, work: (probe: TextNode) => T): Promise<T | null> {
  if (!(await loadFonts(node))) return null;
  let probe: TextNode | null = null;
  try {
    probe = node.clone();
    probe.textTruncation = 'DISABLED';
    return work(probe);
  } catch (_err) {
    return null;
  } finally {
    if (probe && !probe.removed) probe.remove();
  }
}

/** The height of one line, in pixels. */
function lineHeight(probe: TextNode): number {
  probe.textAutoResize = 'WIDTH_AND_HEIGHT';
  probe.characters = 'Hg';
  return Math.max(1, probe.height);
}

function roomIn(node: TextNode, probe: TextNode): Room {
  const text = node.characters;
  const longest = text.split('\n').reduce((max, line) => (line.length > max.length ? line : max), '') || 'Average label';
  probe.textAutoResize = 'WIDTH_AND_HEIGHT';
  probe.characters = longest;
  const perCharacter = Math.max(0.5, probe.width / longest.length);
  const line = lineHeight(probe);
  const fixed = isFixed(node);
  let lines = Math.max(1, Math.floor(node.height / line + 0.1));
  if (node.maxLines !== null && node.textTruncation === 'ENDING') lines = Math.min(lines, Math.max(1, node.maxLines));
  const perLine = node.textAutoResize === 'WIDTH_AND_HEIGHT' ? longest.length : Math.max(1, Math.floor(node.width / perCharacter));
  // Lines that wrap lose a little at the end of each one.
  const characters = lines === 1 ? perLine : Math.floor(perLine * lines * 0.92);
  return { lines, characters: fixed ? characters : Math.max(characters, text.trim().length), fixed };
}

export const rewriteHandlers = {
  /** Visible text in the selection, with its room. */
  'rewrite.gather': async (): Promise<RewriteGather> => {
    const found = await collectText(figma.currentPage.selection, { hidden: false, instances: true, limit: MAX_LAYERS, variables: 'picked' });
    const layers: RewriteLayer[] = [];
    for (const node of found.nodes) {
      const marked = markedText(node);
      layers.push({ id: node.id, name: node.name, path: fullPath(node, 4), text: node.characters, ...(marked === null ? {} : { marked }), room: await withProbe(node, (probe) => roomIn(node, probe)), ...(showsVariable(node) ? { bound: true } : {}) });
      if (layers.length % 25 === 0) await pause();
    }
    return { layers, hidden: found.hidden, bound: found.bound, truncated: found.truncated };
  },

  /** How each version would sit in its layer: how many lines, and whether a box of a set size would cut it off. */
  'rewrite.measure': async (p: { items: Array<{ id: string; texts: string[] }> }): Promise<Array<{ id: string; texts: Array<Measured | null> }>> => {
    const out: Array<{ id: string; texts: Array<Measured | null> }> = [];
    for (const item of p.items) {
      const node = await textNodeById(item.id);
      const measured =
        node &&
        (await withProbe(node, (probe) => {
          const line = lineHeight(probe);
          const grows = node.textAutoResize === 'WIDTH_AND_HEIGHT';
          return item.texts.map((text): Measured => {
            probe.characters = text;
            if (!grows) {
              // In this order: Figma turns auto height off when a text layer is resized.
              probe.resize(Math.max(1, node.width), Math.max(1, probe.height));
              probe.textAutoResize = 'HEIGHT';
            }
            const lines = Math.max(1, Math.round(probe.height / line));
            const most = node.textTruncation === 'ENDING' && node.maxLines !== null ? node.maxLines : null;
            return { lines, cut: isFixed(node) && (probe.height > node.height + 0.5 || (most !== null && lines > most)) };
          });
        }));
      out.push({ id: item.id, texts: measured || item.texts.map(() => null) });
      await pause();
    }
    return out;
  },

  /** Write the chosen versions. A layer whose text changed since it was read is left alone. */
  'rewrite.apply': async (p: { changes: RewriteChange[] }): Promise<RewriteApplied> => {
    const out: RewriteApplied = { applied: [], stale: [], missingFont: [], gone: [], oneStyle: 0 };
    // All of them are checked before the first is written: an instance follows its component, and that is not a change by someone else.
    const ready: Array<{ change: RewriteChange; node: TextNode }> = [];
    for (const change of p.changes) {
      const node = await textNodeById(change.id);
      if (!node) out.gone.push(change.id);
      else if (node.characters !== change.was) out.stale.push(change.id);
      else ready.push({ change, node });
    }
    for (const { change, node } of ready) {
      const done = await setMarkedText(node, change.marked);
      if (done.result === 'font') out.missingFont.push(change.id);
      else {
        out.applied.push(change.id);
        if (done.styles === 'lost') out.oneStyle++;
      }
    }
    if (out.applied.length > 0) figma.commitUndo();
    return out;
  },
};
