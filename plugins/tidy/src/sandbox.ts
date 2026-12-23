// Sandbox-only helpers shared by this suite's tools. Nothing here may be imported by the UI, except as a type.
import { emit, pageOf, pause } from '@ofp/sandbox';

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

/** Where a tool looks: what is selected, the open page, or every page of the file. */
export type Scope = 'selection' | 'page' | 'file';

export interface PageRoots {
  page: PageNode;
  roots: ReadonlyArray<SceneNode>;
}

/**
 * The layers a tool works on, page by page. Pages are only loaded when the whole file was asked for,
 * one at a time, so the panel can show how far it got.
 */
export async function scopePages(scope: Scope, event: string): Promise<PageRoots[]> {
  if (scope === 'selection') return [{ page: figma.currentPage, roots: outermost(figma.currentPage.selection) }];
  if (scope === 'page') return [{ page: figma.currentPage, roots: figma.currentPage.children }];
  const pages = figma.root.children;
  const out: PageRoots[] = [];
  for (let i = 0; i < pages.length; i++) {
    emit(event, { done: i, total: pages.length, page: pages[i].name });
    await pages[i].loadAsync();
    out.push({ page: pages[i], roots: pages[i].children });
    await pause();
  }
  return out;
}

/** Every node of the given types in a scope, with the page it is on. */
export async function nodesOfTypes<T extends NodeType>(scope: Scope, types: T[], event: string): Promise<Array<{ page: PageNode; nodes: Array<{ type: T } & SceneNode> }>> {
  const out: Array<{ page: PageNode; nodes: Array<{ type: T } & SceneNode> }> = [];
  for (const { page, roots } of await scopePages(scope, event)) {
    let nodes: SceneNode[] = [];
    if (scope !== 'selection') {
      nodes = page.findAllWithCriteria({ types }) as unknown as SceneNode[];
    } else {
      for (const root of roots) {
        if (types.indexOf(root.type as T) !== -1) nodes.push(root);
        if ('findAllWithCriteria' in root) for (const node of root.findAllWithCriteria({ types })) nodes.push(node as unknown as SceneNode);
      }
    }
    out.push({ page, nodes: nodes as Array<{ type: T } & SceneNode> });
  }
  return out;
}

/**
 * Finds the outermost instance around a layer, or null. Answers are remembered per parent:
 * over thousands of layers, walking up from each one is what takes the time.
 */
export function instanceLookup(): (node: BaseNode) => InstanceNode | null {
  const known = new Map<string, InstanceNode | null>();
  const around = (node: BaseNode | null): InstanceNode | null => {
    if (!node || node.type === 'PAGE' || node.type === 'DOCUMENT') return null;
    const hit = known.get(node.id);
    if (hit !== undefined) return hit;
    const found = around(node.parent) || (node.type === 'INSTANCE' ? node : null);
    known.set(node.id, found);
    return found;
  };
  return (node) => around(node.parent);
}

/** Which fields of which layers were changed by hand inside an instance. Remembered per instance. */
export function overrideLookup(): (instance: InstanceNode, id: string, fields: ReadonlyArray<string>) => boolean {
  const known = new Map<string, Map<string, ReadonlyArray<string>>>();
  return (instance, id, fields) => {
    let map = known.get(instance.id);
    if (!map) {
      map = new Map<string, ReadonlyArray<string>>();
      try {
        for (const entry of instance.overrides) map.set(entry.id, entry.overriddenFields);
      } catch (_err) {
        // Figma cannot always say. Then nothing counts as changed by hand.
      }
      known.set(instance.id, map);
    }
    const changed = map.get(id);
    return !!changed && fields.some((field) => changed.indexOf(field) !== -1);
  };
}

/** Select layers that may sit on several pages: the open page wins, otherwise the page with the first of them. */
export async function selectAcross(nodes: ReadonlyArray<SceneNode>): Promise<{ selected: number; elsewhere: number }> {
  const alive = nodes.filter((node) => !node.removed);
  if (alive.length === 0) return { selected: 0, elsewhere: 0 };
  let here = alive.filter((node) => pageOf(node) === figma.currentPage);
  if (here.length === 0) {
    const page = pageOf(alive[0]);
    if (!page) return { selected: 0, elsewhere: 0 };
    await figma.setCurrentPageAsync(page);
    here = alive.filter((node) => pageOf(node) === page);
  }
  figma.currentPage.selection = here;
  figma.viewport.scrollAndZoomIntoView(here);
  // Figma leaves out layers whose parent is selected too, so the count comes from what is selected now.
  return { selected: figma.currentPage.selection.length, elsewhere: alive.length - here.length };
}
