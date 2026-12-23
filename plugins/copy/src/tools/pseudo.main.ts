// Pseudo-localize, sandbox side: rewrite text in the selection (or in duplicates) and report what no longer fits.
import { emit, loadFonts, pause } from '@ofp/sandbox';
import { pseudoEdits, type PseudoOptions } from '../lib/pseudo';
import { duplicateBeside } from '../sandbox/duplicate';
import { fullPath } from '../sandbox/scope';
import { applyNodeEdits, collectText } from '../sandbox/text';

export interface Overflow {
  id: string;
  path: string;
  /** 'box': the text has a fixed size and its content no longer fits. 'parent': the text now sticks out of a frame around it. */
  reason: 'box' | 'parent';
  /** By how many pixels. */
  by: number;
}

export interface PseudoResult {
  /** Selected layers that were processed. */
  frames: number;
  changed: number;
  /** Text layers with nothing to change: numbers, symbols, placeholders only. */
  unchanged: number;
  /** Text layers skipped because a font they use is not installed. */
  missingFont: number;
  overflow: Overflow[];
  /** Fixed-size text layers that could not be measured, so they are not in the overflow list. */
  unmeasured: number;
  /** True when there was too much text and only the first part was changed. */
  truncated: boolean;
}

const MAX_LAYERS = 4000;

/** True when the text box does not grow with its content, so longer text can be cut off. */
function isFixed(node: TextNode): boolean {
  if (node.textAutoResize === 'NONE' || node.textAutoResize === 'TRUNCATE') return true;
  return node.textAutoResize === 'HEIGHT' && node.textTruncation === 'ENDING' && node.maxLines !== null;
}

/**
 * How many pixels of content do not fit a fixed-size text box: 0 when it fits, -1 when it cannot be measured.
 * Measured on a throwaway copy set to grow in height, so the layer itself is not touched.
 */
function boxOverflow(node: TextNode): number {
  if (!isFixed(node)) return 0;
  let probe: TextNode | null = null;
  try {
    probe = node.clone();
    probe.textTruncation = 'DISABLED';
    probe.textAutoResize = 'HEIGHT';
    return Math.max(0, probe.height - node.height);
  } catch (_e) {
    return -1;
  } finally {
    if (probe && !probe.removed) probe.remove();
  }
}

/** How far the text reaches past the frames around it, in pixels. Frames that hug their content grow with it and give 0. */
function parentOverflow(node: TextNode): number {
  const box = node.absoluteBoundingBox;
  if (!box) return 0;
  // The drawn glyphs as well, since a long word can stick out of a text box that did not grow. Not on their own:
  // Figma crops render bounds to a parent that clips its content, which is where the overflow is.
  const ink = node.absoluteRenderBounds || box;
  const left = Math.min(box.x, ink.x);
  const right = Math.max(box.x + box.width, ink.x + ink.width);
  const bottom = Math.max(box.y + box.height, ink.y + ink.height);
  let worst = 0;
  let n: BaseNode | null = node.parent;
  while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    if (n.type === 'FRAME' || n.type === 'COMPONENT' || n.type === 'INSTANCE') {
      const outer = n.absoluteBoundingBox;
      if (outer) {
        worst = Math.max(worst, right - (outer.x + outer.width), outer.x - left, bottom - (outer.y + outer.height));
      }
    }
    n = n.parent;
  }
  return worst;
}

export const pseudoHandlers = {
  'pseudo.apply': async (p: { options: PseudoOptions; inPlace: boolean }): Promise<PseudoResult> => {
    const selection = figma.currentPage.selection.slice();
    if (selection.length === 0) throw new Error('Select the frames to pseudo-localize first.');
    const out: PseudoResult = { frames: 0, changed: 0, unchanged: 0, missingFont: 0, overflow: [], unmeasured: 0, truncated: false };
    const targets: SceneNode[] = [];
    let done = 0;
    for (const root of selection) {
      if (done >= MAX_LAYERS) {
        out.truncated = true;
        break;
      }
      const target = p.inPlace ? root : duplicateBeside(root, 'pseudo');
      targets.push(target);
      out.frames++;
      const found = await collectText([target], { hidden: true, instances: true, limit: MAX_LAYERS - done });
      if (found.truncated) out.truncated = true;
      for (const node of found.nodes) {
        done++;
        const edits = pseudoEdits(node.characters, p.options);
        if (edits.length === 0) {
          out.unchanged++;
          continue;
        }
        if (!(await loadFonts(node))) {
          out.missingFont++;
          continue;
        }
        const boxBefore = boxOverflow(node);
        const parentBefore = parentOverflow(node);
        applyNodeEdits(node, edits);
        out.changed++;
        const boxAfter = boxOverflow(node);
        const parentAfter = parentOverflow(node);
        if (boxAfter === -1) out.unmeasured++;
        else if (boxAfter > 0.5 && boxAfter > boxBefore + 0.5) out.overflow.push({ id: node.id, path: fullPath(node, 4), reason: 'box', by: Math.round(boxAfter) });
        else if (parentAfter > 0.5 && parentAfter > parentBefore + 0.5) out.overflow.push({ id: node.id, path: fullPath(node, 4), reason: 'parent', by: Math.round(parentAfter) });
        if (done % 40 === 0) {
          emit('pseudo.progress', { done });
          await pause();
        }
      }
    }
    if (!p.inPlace) figma.currentPage.selection = targets;
    if (out.changed > 0 || !p.inPlace) figma.commitUndo();
    return out;
  },
};
