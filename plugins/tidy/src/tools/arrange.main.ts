// Arrange, sandbox side: reports the top-level layers to lay out and moves them to the positions the panel worked out.
import { pause } from '@ofp/sandbox';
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
  /** Prototype links between the items. */
  flow: { links: Array<[string, string]>; starts: string[] };
}

export interface ArrangeDone {
  /** Layers that changed position. */
  moved: number;
  /** Layers that were deleted between the preview and the click. */
  gone: number;
  /** Sections created around the grids. */
  sections: number;
}

const FRAME_LIKE: Record<string, boolean> = { FRAME: true, COMPONENT: true, COMPONENT_SET: true };

/** Which of the items lead to which, from the links on any layer inside them. */
async function flowOf(nodes: ReadonlyArray<SceneNode>): Promise<ArrangeRead['flow']> {
  const ids = new Set<string>(nodes.map((node) => node.id));
  const links: Array<[string, string]> = [];
  const seen = new Set<string>();
  const targets = new Map<string, string | null>();
  let read = 0;
  for (const item of nodes) {
    const stack: SceneNode[] = [item];
    while (stack.length > 0) {
      const node = stack.pop() as SceneNode;
      if (++read % 1000 === 0) await pause();
      if ('reactions' in node) {
        for (const reaction of node.reactions) {
          for (const action of reaction.actions || (reaction.action ? [reaction.action] : [])) {
            if (action.type !== 'NODE' || !action.destinationId) continue;
            let to = targets.get(action.destinationId);
            if (to === undefined) {
              // A link may point at a layer inside a screen. The screen is what gets placed.
              let target: BaseNode | null = ids.has(action.destinationId) ? null : await figma.getNodeByIdAsync(action.destinationId);
              if (ids.has(action.destinationId)) to = action.destinationId;
              else {
                while (target && !ids.has(target.id)) target = target.parent;
                to = target ? target.id : null;
              }
              targets.set(action.destinationId, to);
            }
            const key = `${item.id} ${to}`;
            if (to === null || to === item.id || seen.has(key)) continue;
            seen.add(key);
            links.push([item.id, to]);
          }
        }
      }
      if ('children' in node) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    }
  }
  const starts = figma.currentPage.flowStartingPoints.map((start) => start.nodeId).filter((id) => ids.has(id));
  return { links, starts };
}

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
      flow: await flowOf(nodes),
    };
  },

  /**
   * Move each layer so the top-left of its bounding box lands on the given page position.
   * Every entry of `sections` becomes a new section of that name and box first, and its layers are put inside it.
   */
  'arrange.apply': async (p: {
    placements: Array<{ id: string; x: number; y: number }>;
    sections: Array<{ name: string; x: number; y: number; w: number; h: number; ids: string[] }>;
  }): Promise<ArrangeDone> => {
    const targets: Array<{ node: SceneNode; x: number; y: number }> = [];
    let gone = 0;
    for (const placement of p.placements) {
      const node = await figma.getNodeByIdAsync(placement.id);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') gone++;
      else targets.push({ node: node as SceneNode, x: placement.x, y: placement.y });
    }
    if (targets.length === 0) throw new Error('Those layers are gone. Select the frames to arrange and try again.');

    const sections: SectionNode[] = [];
    const parent = targets[0].node.parent;
    for (const wanted of parent && parent.type === 'PAGE' ? p.sections : []) {
      if (!parent || parent.type !== 'PAGE') continue;
      const ids = new Set<string>(wanted.ids);
      // Keep the layers' stacking order, and put the section where the lowest of them was.
      const ordered = parent.children.filter((child) => ids.has(child.id));
      const index = parent.children.indexOf(ordered[0]);
      if (ordered.length === 0) continue;
      const section = figma.createSection();
      section.name = wanted.name || 'Section';
      parent.insertChild(Math.max(0, index), section);
      section.x = wanted.x;
      section.y = wanted.y;
      section.resizeWithoutConstraints(Math.max(1, wanted.w), Math.max(1, wanted.h));
      for (const child of ordered) section.appendChild(child);
      sections.push(section);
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
    figma.viewport.scrollAndZoomIntoView(sections.length > 0 ? sections : nodes);
    if (moved > 0 || sections.length > 0) figma.commitUndo();
    return { moved, gone, sections: sections.length };
  },
};
