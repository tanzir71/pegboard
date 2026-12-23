// Where a tool looks: the selection, the current page, or every page of the file.

export type Scope = 'selection' | 'page' | 'file';

export interface ScopePart {
  page: PageNode;
  roots: ReadonlyArray<SceneNode>;
}

/**
 * The layers to walk for a scope, page by page.
 * 'file' loads every page first, which is slow on big files; tools say so in their panel.
 */
export async function scopeParts(scope: Scope): Promise<ScopePart[]> {
  if (scope === 'selection') {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) throw new Error('Select something first, or change the scope to the page.');
    return [{ page: figma.currentPage, roots: selection }];
  }
  if (scope === 'page') return [{ page: figma.currentPage, roots: figma.currentPage.children }];
  await figma.loadAllPagesAsync();
  return figma.root.children.map((page) => ({ page, roots: page.children }));
}

/** Layer path inside its page: "Screen / Header / Title". Long paths keep the top and the end. */
export function fullPath(node: SceneNode, maxDepth = 6): string {
  const parts: string[] = [];
  let n: BaseNode | null = node;
  while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    parts.unshift(n.name);
    n = n.parent;
  }
  if (parts.length <= maxDepth) return parts.join(' / ');
  return [parts[0], '…'].concat(parts.slice(parts.length - (maxDepth - 2))).join(' / ');
}
