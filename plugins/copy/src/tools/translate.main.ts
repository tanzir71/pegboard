// Translate, sandbox side: gather the text of the selected frames, and write translations into a duplicate or in place.
// The model is called from the panel; nothing here touches the network.
import { pause } from '@ofp/sandbox';
import { duplicateBeside, pairText } from '../sandbox/duplicate';
import { markedText, setMarkedText } from '../sandbox/styles';
import { collectText, showsVariable, textNodeById } from '../sandbox/text';
import type { AppliedFrame, ApplyRequest, FrameStrings, GatherResult } from '../lib/translate';

const MAX_FRAMES = 200;
const MAX_STRINGS = 6000;

export const translateHandlers = {
  /** The selected layers and the text inside each. Empty text is left out, and text that shows a variable when working in place. */
  'translate.gather': async (p: { hidden: boolean; inPlace?: boolean }): Promise<GatherResult> => {
    const selection = figma.currentPage.selection;
    const out: GatherResult = { frames: [], hidden: 0, bound: 0, truncated: selection.length > MAX_FRAMES };
    let total = 0;
    for (const node of selection.slice(0, MAX_FRAMES)) {
      const found = await collectText([node], { hidden: p.hidden, instances: true, limit: MAX_STRINGS - total, variables: p.inPlace ? 'none' : 'all' });
      out.hidden += found.hidden;
      out.bound += found.bound;
      if (found.truncated) out.truncated = true;
      const frame: FrameStrings = { id: node.id, name: node.name, strings: [] };
      for (const text of found.nodes) {
        if (text.characters.trim() === '') continue;
        const marked = markedText(text);
        frame.strings.push(marked === null ? { id: text.id, text: text.characters } : { id: text.id, text: text.characters, marked });
        if (frame.strings.length % 200 === 0) await pause();
      }
      total += found.nodes.length;
      out.frames.push(frame);
      if (total >= MAX_STRINGS) {
        out.truncated = true;
        break;
      }
    }
    return out;
  },

  /** Write one frame's translation. Not committed to undo here: the panel calls copy.commit when the whole run ends. */
  'translate.apply': async (p: ApplyRequest): Promise<AppliedFrame> => {
    const original = await figma.getNodeByIdAsync(p.frameId);
    if (!original || original.removed || original.type === 'PAGE' || original.type === 'DOCUMENT') {
      throw new Error('This layer was deleted after its text was read.');
    }
    let target: SceneNode = original as SceneNode;
    let paired: Map<string, TextNode> | null = null;
    if (!p.inPlace) {
      target = duplicateBeside(original as SceneNode, p.language);
      paired = pairText(original as SceneNode, target);
    }
    const out: AppliedFrame = { id: target.id, name: target.name, changed: 0, unchanged: 0, missingFont: 0, unmatched: 0, oneStyle: 0 };
    for (const item of p.items) {
      const node = paired ? paired.get(item.id) || null : await textNodeById(item.id);
      if (!node) {
        out.unmatched++;
        continue;
      }
      // Tied to a variable after it was read, or read for a copy.
      if (p.inPlace && showsVariable(node)) {
        out.unchanged++;
        continue;
      }
      const { result, styles } = await setMarkedText(node, item.text);
      if (styles === 'lost') out.oneStyle++;
      if (result === 'changed') out.changed++;
      else if (result === 'same') out.unchanged++;
      else out.missingFont++;
    }
    return out;
  },
};
