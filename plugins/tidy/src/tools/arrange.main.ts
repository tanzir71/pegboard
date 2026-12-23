// Arrange, sandbox side: reports the top-level layers to lay out and moves them to the positions the panel worked out.
import type { ArrangeItem } from '../lib/arrange';
import { absBox } from '../sandbox';

export interface ArrangeRead {
  items: ArrangeItem[];
  /** Whether the items come from the selection or are every top-level frame of the page. */
  source: 'selection' | 'page';
  /** Selected layers left out: nested in a frame, or in a different section from the first one. */
  leftOut: number;
  /** Top-level frames left out when nothing is selected, because they are locked or hidden. */
  lockedOrHidden: number;
  /** The items already sit in a section, so wrapping them in a new one is not offered. */
  inSection: boolean;
}

export interface ArrangeDone {
  /** Layers that changed position. */
  moved: number;
  /** Layers that were deleted between the preview and the click. */
  gone: number;
  /** A section was created around the grid. */
  section: boolean;
}

const FRAME_LIKE: Record<string, boolean> = { FRAME: true, COMPONENT: true, COMPONENT_SET: true };

const isCanvas = (node: BaseNode | null): boolean => !!node && (node.type === 'PAGE' || node.type === 'SECTION');

export const arrangeHandlers = {
  /** The selected top-level layers, or every top-level frame when nothing is selected. Boxes are in page coordinates. */
  'arrange.read': async (): Promise<ArrangeRead> => {
    const selection = figma.currentPage.selection;
    let nodes: SceneNode[];
    let leftOut = 0;
    let lockedOrHidden = 0;
    if (selection.length > 0) {
      const top = selection.filter((node) => isCanvas(node.parent));
      const parent = top.length > 0 ? top[0].parent : null;
      nodes = top.filter((node) => node.parent === parent);
      leftOut = selection.length - nodes.length;
    } else {
      nodes = [];
      for (const node of figma.currentPage.children) {
        if (!FRAME_LIKE[node.type]) continue;
        if (node.locked || !node.visible) lockedOrHidden++;
        else nodes.push(node);
      }
    }
    return {
      items: nodes.map((node) => ({ id: node.id, name: node.name, ...absBox(node) })),
      source: selection.length > 0 ? 'selection' : 'page',
      leftOut,
      lockedOrHidden,
      inSection: nodes.length > 0 && !!nodes[0].parent && nodes[0].parent.type === 'SECTION',
    };
  },

  /**
   * Move each layer so the top-left of its bounding box lands on the given page position.
   * With `section`, a new section of that name and box is created first and the layers are put inside it.
   */
  'arrange.apply': async (p: {
    placements: Array<{ id: string; x: number; y: number }>;
    section: { name: string; x: number; y: number; w: number; h: number } | null;
  }): Promise<ArrangeDone> => {
    const targets: Array<{ node: SceneNode; x: number; y: number }> = [];
    let gone = 0;
    for (const placement of p.placements) {
      const node = await figma.getNodeByIdAsync(placement.id);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') gone++;
      else targets.push({ node: node as SceneNode, x: placement.x, y: placement.y });
    }
    if (targets.length === 0) throw new Error('Those layers are gone. Select the frames to arrange and try again.');

    let section: SectionNode | null = null;
    const parent = targets[0].node.parent;
    if (p.section && parent && parent.type === 'PAGE') {
      const ids = new Set<string>();
      for (const target of targets) ids.add(target.node.id);
      // Keep the layers' stacking order, and put the section where the lowest of them was.
      const ordered = parent.children.filter((child) => ids.has(child.id));
      const index = ordered.length > 0 ? parent.children.indexOf(ordered[0]) : parent.children.length;
      section = figma.createSection();
      section.name = p.section.name || 'Section';
      parent.insertChild(Math.max(0, index), section);
      section.x = p.section.x;
      section.y = p.section.y;
      section.resizeWithoutConstraints(Math.max(1, p.section.w), Math.max(1, p.section.h));
      for (const child of ordered) section.appendChild(child);
    }

    let moved = 0;
    for (const target of targets) {
      // Measured after any move into the section, so the result is right whatever that did to the coordinates.
      const box = absBox(target.node);
      const dx = target.x - box.x;
      const dy = target.y - box.y;
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
        target.node.x += dx;
        target.node.y += dy;
        moved++;
      }
    }
    const nodes = targets.map((target) => target.node);
    figma.currentPage.selection = nodes;
    figma.viewport.scrollAndZoomIntoView(section ? [section] : nodes);
    if (moved > 0 || section) figma.commitUndo();
    return { moved, gone, section: section !== null };
  },
};
