// Duplicates a layer and puts the copy to the right of the original, for Translate and Pseudo-localize.
import { insideInstance, walk } from '@ofp/sandbox';

const GAP = 80;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function hasAutoLayout(node: BaseNode): boolean {
  return 'layoutMode' in node && node.layoutMode !== 'NONE';
}

/**
 * Clone `original`, name the copy "<name> · <suffix>" and place it beside the original:
 * in the next free spot to its right, or right after it when the parent is an auto-layout frame.
 * A layer that cannot take a sibling (inside an instance or a component set) gets its copy on the page instead.
 */
export function duplicateBeside(original: SceneNode, suffix: string): SceneNode {
  const copy = original.clone();
  copy.name = `${original.name} · ${suffix}`;
  const parent = original.parent;
  const locked = !parent || parent.type === 'COMPONENT_SET' || parent.type === 'DOCUMENT' || insideInstance(original) || parent.type === 'INSTANCE';

  if (locked || !parent || !('insertChild' in parent)) {
    // The clone is already on the current page. Put it next to where the original appears.
    const at = original.absoluteTransform;
    copy.x = at[0][2] + original.width + GAP;
    copy.y = at[1][2];
    return copy;
  }

  const index = parent.children.indexOf(original);
  if (hasAutoLayout(parent)) {
    // Earlier copies sit right after the original; go after them so languages stay in order.
    let after = index + 1;
    while (after < parent.children.length && parent.children[after].name.indexOf(`${original.name} · `) === 0) after++;
    parent.insertChild(after, copy);
    return copy;
  }

  parent.insertChild(index + 1, copy);
  const step = original.width + GAP;
  const box: Box = { x: original.x + step, y: original.y, width: original.width, height: original.height };
  const others = parent.children.filter((child) => child !== copy);
  // Step right until the copy does not sit on top of a sibling. The limit only guards against a pathological page.
  for (let tries = 0; tries < 200 && others.some((o) => overlaps(box, o)); tries++) box.x += step;
  copy.x = box.x;
  copy.y = box.y;
  return copy;
}

/** Text layers of a layer and its copy, paired by position. Both lists come from the same structure, so the order matches. */
export function pairText(original: SceneNode, copy: SceneNode): Map<string, TextNode> {
  const map = new Map<string, TextNode>();
  const a: TextNode[] = [];
  const b: TextNode[] = [];
  for (const n of walk([original])) if (n.type === 'TEXT') a.push(n);
  for (const n of walk([copy])) if (n.type === 'TEXT') b.push(n);
  if (a.length !== b.length) return map;
  for (let i = 0; i < a.length; i++) map.set(a[i].id, b[i]);
  return map;
}
