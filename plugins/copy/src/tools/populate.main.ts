// Populate, sandbox side: report what is selected, then write the text the panel planned.
import { emit, pause } from '@ofp/sandbox';
import type { ScanResult, ScanTarget } from '../lib/fields';
import { collectText, setText, textNodeById } from '../sandbox/text';

const MAX_TARGETS = 500;
const MAX_LAYERS = 5000;
/** Enough of the current text to show in the preview without sending whole articles across. */
const SAMPLE = 120;

export interface PopulateApplied {
  changed: number;
  unchanged: number;
  /** Layers skipped because a font they use is not installed. */
  missingFont: number;
  /** Layers that were deleted or are no longer text since the scan. */
  gone: number;
}

export const populateHandlers = {
  /** Each selected layer with the text layers inside it. A selected text layer is its own target. */
  'populate.scan': async (): Promise<ScanResult> => {
    const selection = figma.currentPage.selection;
    const result: ScanResult = { targets: [], hidden: 0, truncated: selection.length > MAX_TARGETS };
    let layers = 0;
    for (const node of selection.slice(0, MAX_TARGETS)) {
      const found = await collectText([node], { hidden: false, instances: true, limit: MAX_LAYERS - layers });
      result.hidden += found.hidden;
      if (found.truncated) result.truncated = true;
      const at = node.absoluteTransform;
      const target: ScanTarget = {
        id: node.id,
        name: node.name,
        x: Math.round(at[0][2]),
        y: Math.round(at[1][2]),
        direct: node.type === 'TEXT',
        layers: found.nodes.map((t) => ({ id: t.id, name: t.name, text: t.characters.length > SAMPLE ? `${t.characters.slice(0, SAMPLE)}…` : t.characters })),
      };
      layers += target.layers.length;
      result.targets.push(target);
      if (layers >= MAX_LAYERS) {
        result.truncated = true;
        break;
      }
    }
    return result;
  },

  'populate.apply': async (p: { changes: Array<{ id: string; text: string }> }): Promise<PopulateApplied> => {
    const out: PopulateApplied = { changed: 0, unchanged: 0, missingFont: 0, gone: 0 };
    for (let i = 0; i < p.changes.length; i++) {
      const change = p.changes[i];
      const node = await textNodeById(change.id);
      if (!node) {
        out.gone++;
        continue;
      }
      const result = await setText(node, change.text);
      if (result === 'changed') out.changed++;
      else if (result === 'same') out.unchanged++;
      else out.missingFont++;
      if (i % 50 === 49) {
        emit('populate.progress', { done: i + 1, total: p.changes.length });
        await pause();
      }
    }
    if (out.changed > 0) figma.commitUndo();
    return out;
  },
};
