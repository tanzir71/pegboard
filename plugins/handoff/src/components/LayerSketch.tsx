// A small drawing of a layer tree, straight from its snapshot: boxes, fills, borders and live text, scaled to fit.
// The colours and fonts are the person's own, written by the same code that writes their CSS.
import type { VNode } from 'preact';
import { nodeStyle } from '../lib/css';
import { topSolid, type SnapNode } from '../lib/snapshot';
import { rgbToCss } from '@ofp/shared';

/** Past this many layers the rest is left out: at this size nobody could tell. */
const MAX_NODES = 400;
/** A hairline drawn this small would disappear, so it keeps at least this many pixels on screen. */
const HAIR = 0.75;
/** Declarations that change how a layer looks. Where it sits comes from the snapshot, not from flexbox. */
const LOOKS = /^(background|border|outline|box-shadow|opacity|mix-blend-mode|overflow|color|font|line-height|letter-spacing|text-|white-space|-webkit-|display$)/;

function look(node: SnapNode): string {
  if (node.kind === 'vector') {
    // The shape itself is not in the snapshot, so an icon is a soft block or, when it is only a line, a ring.
    const fill = topSolid(node.fills);
    const line = node.stroke ? topSolid(node.stroke.paints) : null;
    if (!fill && line) return `border-radius:4px;opacity:0.6;box-sizing:border-box;border:${Math.max(1.5, node.stroke ? node.stroke.weights.top : 1)}px solid ${rgbToCss(line.color)}`;
    return `border-radius:3px;opacity:0.5;background:${fill ? rgbToCss(fill.color) : '#8a929e'}`;
  }
  const out: string[] = [];
  for (const [prop, value] of nodeStyle(node, null, { units: 'px', useVariables: false }).decls) {
    if (!LOOKS.test(prop) || (prop === 'display' && value !== '-webkit-box')) continue;
    // A CSS border would push the children inwards. Figma's does not, and neither does an outline drawn inside.
    if (prop === 'border') out.push(`outline:${value}`, `outline-offset:-${node.stroke ? node.stroke.weights.top : 1}px`);
    else out.push(`${prop}:${value}`);
  }
  if (node.kind === 'text') out.push(`white-space:${node.sizing.horizontal === 'hug' ? 'pre' : 'pre-wrap'}`);
  return out.join(';');
}

export function LayerSketch(props: { root: SnapNode; scale: number; limit?: number }) {
  let count = 0;
  const draw = (node: SnapNode, isRoot: boolean): VNode | null => {
    if (++count > (props.limit || MAX_NODES)) return null;
    const place = `position:absolute;left:${isRoot ? 0 : node.x}px;top:${isRoot ? 0 : node.y}px;width:${node.width}px;height:${node.kind === 'rect' && !isRoot ? Math.max(node.height, HAIR / props.scale) : node.height}px`;
    const turn = !isRoot && node.rotation !== 0 ? `;transform-origin:0 0;transform:rotate(${-node.rotation}deg)` : '';
    return (
      <div key={node.id} style={`${place};${look(node)}${turn}`}>
        {node.text ? node.text.characters : node.children.map((child) => draw(child, false))}
      </div>
    );
  };
  return (
    <div class="handoff-sketch" aria-hidden="true" style={`width:${props.root.width}px;height:${props.root.height}px;transform:scale(${props.scale})`}>
      {draw(props.root, true)}
    </div>
  );
}
