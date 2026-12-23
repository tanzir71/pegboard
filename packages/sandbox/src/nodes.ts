// Node helpers for the Figma sandbox.
import type { RGB, RGBA } from '@ofp/shared';

/** Depth-first walk over the given roots and everything inside them. */
export function* walk(roots: ReadonlyArray<SceneNode>): Generator<SceneNode> {
  const stack: SceneNode[] = roots.slice().reverse();
  while (stack.length > 0) {
    const node = stack.pop() as SceneNode;
    yield node;
    if ('children' in node) {
      const kids = node.children;
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
  }
}

/** The selection, or every top-level layer of the page when nothing is selected. */
export function scopeRoots(scope: 'selection' | 'page'): ReadonlyArray<SceneNode> {
  const sel = figma.currentPage.selection;
  if (scope === 'selection') return sel;
  return figma.currentPage.children;
}

export function scopeOrPage(): { roots: ReadonlyArray<SceneNode>; scope: 'selection' | 'page' } {
  const sel = figma.currentPage.selection;
  return sel.length > 0 ? { roots: sel, scope: 'selection' } : { roots: figma.currentPage.children, scope: 'page' };
}

/** Let Figma breathe during long loops so the UI does not freeze. Call every few hundred nodes. */
export function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function isVisible(node: SceneNode): boolean {
  let n: BaseNode | null = node;
  while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    if ('visible' in n && !(n as SceneNode).visible) return false;
    n = n.parent;
  }
  return true;
}

/** True when the node sits inside an instance (so its structure cannot be edited). */
export function insideInstance(node: SceneNode): boolean {
  let n: BaseNode | null = node.parent;
  while (n && n.type !== 'PAGE') {
    if (n.type === 'INSTANCE') return true;
    n = n.parent;
  }
  return false;
}

/** The first visible solid paint, with paint opacity folded into alpha. */
export function firstSolid(paints: ReadonlyArray<Paint> | PluginAPI['mixed'] | undefined): RGBA | null {
  if (!paints || paints === figma.mixed) return null;
  for (const p of paints as ReadonlyArray<Paint>) {
    if (p.type === 'SOLID' && p.visible !== false) {
      return { r: p.color.r, g: p.color.g, b: p.color.b, a: p.opacity === undefined ? 1 : p.opacity };
    }
  }
  return null;
}

export function solidPaint(color: RGB, opacity = 1): SolidPaint {
  return { type: 'SOLID', color: { r: color.r, g: color.g, b: color.b }, opacity };
}

/** Load every font a text node uses so its characters or styles can be changed. Returns false if a font is missing. */
export async function loadFonts(node: TextNode): Promise<boolean> {
  if (node.hasMissingFont) return false;
  if (node.characters.length === 0) {
    if (node.fontName !== figma.mixed) await figma.loadFontAsync(node.fontName as FontName);
    return true;
  }
  const fonts = node.getRangeAllFontNames(0, node.characters.length);
  await Promise.all(fonts.map((f) => figma.loadFontAsync(f)));
  return true;
}

/** Layer path from the page down: "Screen / Header / Title". */
export function nodePath(node: SceneNode, maxDepth = 3): string {
  const parts: string[] = [node.name];
  let n: BaseNode | null = node.parent;
  while (n && n.type !== 'PAGE' && parts.length < maxDepth) {
    parts.unshift(n.name);
    n = n.parent;
  }
  return parts.join(' / ');
}

/** Select nodes by id and scroll them into view. Ids that no longer exist are skipped. */
export async function focusNodes(ids: string[]): Promise<number> {
  const nodes: SceneNode[] = [];
  for (const id of ids) {
    const n = await figma.getNodeByIdAsync(id);
    if (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT' && !n.removed) nodes.push(n as SceneNode);
  }
  if (nodes.length === 0) return 0;
  const page = pageOf(nodes[0]);
  if (page && page !== figma.currentPage) await figma.setCurrentPageAsync(page);
  const onPage = nodes.filter((n) => pageOf(n) === figma.currentPage);
  figma.currentPage.selection = onPage;
  figma.viewport.scrollAndZoomIntoView(onPage);
  return onPage.length;
}

export function pageOf(node: BaseNode): PageNode | null {
  let n: BaseNode | null = node;
  while (n && n.type !== 'PAGE') n = n.parent;
  return n as PageNode | null;
}

/** Place a new top-level node to the right of everything on the page and bring it into view. */
export function placeOnPage(node: SceneNode, gap = 120): void {
  let maxX = -Infinity;
  let minY = Infinity;
  for (const child of figma.currentPage.children) {
    if (child === node) continue;
    maxX = Math.max(maxX, child.x + child.width);
    minY = Math.min(minY, child.y);
  }
  node.x = maxX === -Infinity ? 0 : maxX + gap;
  node.y = minY === Infinity ? 0 : minY;
  figma.viewport.scrollAndZoomIntoView([node]);
}
