// Sandbox helpers shared by the tools of this suite: paints from hex, SVG insertion and the finishing steps.
import { hexToRgb } from '@ofp/shared';
import { placeOnPage, solidPaint } from '@ofp/sandbox';

/** A solid paint from "#RRGGBB". Anything unreadable becomes ink, so a bad value never stops a draw. */
export function paint(hex: string, opacity = 1): SolidPaint {
  const c = hexToRgb(hex) || { r: 0.07, g: 0.09, b: 0.12, a: 1 };
  return solidPaint(c, opacity);
}

/** Import an SVG string the way Figma's own SVG import does. The result is a frame holding the vectors. */
export function svgFrame(svg: string): FrameNode {
  try {
    return figma.createNodeFromSvg(svg);
  } catch (_err) {
    throw new Error('Figma could not read the generated shape. Change a setting and try again.');
  }
}

/**
 * Take the vectors out of an imported SVG frame: one vector stays a plain vector, several become a group.
 * The empty frame is removed.
 */
export function unwrap(frame: FrameNode, name: string): SceneNode {
  const kids = frame.children.slice();
  if (kids.length === 0) {
    frame.remove();
    throw new Error('There was nothing to insert.');
  }
  let node: SceneNode;
  if (kids.length === 1) {
    node = kids[0];
    figma.currentPage.appendChild(node);
  } else {
    node = figma.group(kids, figma.currentPage);
  }
  if (!frame.removed) frame.remove();
  node.name = name;
  return node;
}

/** Put a new layer on the page, select it, and make the whole action one undo step. */
export function finish(node: SceneNode): void {
  placeOnPage(node);
  figma.currentPage.selection = [node];
  figma.commitUndo();
}

/** The page's background colour as paint, for labels that need to hide the line behind them. */
export function pagePaint(): SolidPaint {
  for (const p of figma.currentPage.backgrounds) {
    if (p.type === 'SOLID' && p.visible !== false) return { type: 'SOLID', color: p.color };
  }
  return paint('#F5F5F5');
}
