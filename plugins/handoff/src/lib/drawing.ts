// Changes to a drawing that stand in for setting a property on a real copy: a switch hides its layers, a text
// property rewrites its layer, and rows that hug their content grow or shrink with them. Pure, for the pictures in
// the panel; the canvas gets real instances.
import { textWidth } from './boxes';
import type { SnapNode } from './snapshot';

export function withValues(node: SnapNode, values: Record<string, string | boolean>): SnapNode {
  const refs = node.refs || {};
  const hugs = node.sizing.horizontal === 'hug';
  if (node.text) {
    const written = refs.text !== undefined ? values[refs.text] : undefined;
    if (typeof written !== 'string' || written === node.text.characters) return node;
    const before = textWidth(node.text.characters, node.text.fontSize, node.text.fontWeight);
    const after = textWidth(written, node.text.fontSize, node.text.fontWeight);
    // The real width is known, so the estimate only has to say how much longer the new words are.
    const width = hugs && before > 0 ? (node.width * after) / before : node.width;
    return { ...node, width, text: { ...node.text, characters: written, runs: undefined } };
  }
  const row = node.layout.mode === 'row' && !node.layout.wrap && hugs;
  let shift = 0;
  const children: SnapNode[] = [];
  for (const child of node.children) {
    if (child.refs && child.refs.visible && values[child.refs.visible] === false) {
      if (row && !child.absolute) shift -= child.width + node.layout.gap;
      continue;
    }
    const next = withValues(child, values);
    children.push(row && !child.absolute && shift !== 0 ? { ...next, x: next.x + shift } : next);
    if (row && !child.absolute) shift += next.width - child.width;
  }
  return { ...node, children, width: node.width + shift };
}
