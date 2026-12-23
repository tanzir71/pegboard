// Sandbox-only helpers shared by this suite's tools. Nothing here may be imported by the UI.

export interface AbsBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The node's bounding box in page coordinates. Rotated layers report the box around them. */
export function absBox(node: SceneNode): AbsBox {
  const box = 'absoluteBoundingBox' in node ? node.absoluteBoundingBox : null;
  if (box) return { x: box.x, y: box.y, w: box.width, h: box.height };
  const t = node.absoluteTransform;
  return { x: t[0][2], y: t[1][2], w: node.width, h: node.height };
}

/** The ancestor that sits directly on the page (the node itself when it is top-level). */
export function topLevelOf(node: SceneNode): SceneNode {
  let n: SceneNode = node;
  while (n.parent && n.parent.type !== 'PAGE' && n.parent.type !== 'DOCUMENT') n = n.parent as SceneNode;
  return n;
}

/** Drop nodes that sit inside another node of the list, so a walk over the rest visits every layer once. */
export function outermost(nodes: ReadonlyArray<SceneNode>): SceneNode[] {
  const ids = new Set<string>();
  for (const n of nodes) ids.add(n.id);
  return nodes.filter((node) => {
    let p: BaseNode | null = node.parent;
    while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
      if (ids.has(p.id)) return false;
      p = p.parent;
    }
    return true;
  });
}

/** The roots a page-or-selection tool works on. */
export function rootsFor(scope: 'page' | 'selection'): SceneNode[] {
  return scope === 'page' ? figma.currentPage.children.slice() : outermost(figma.currentPage.selection);
}
