// Trace, sandbox side: hands the selected layer's pixels to the UI and places the traced vectors beside it.
import { placeOnPage, walk } from '@ofp/sandbox';
import { translation } from '../lib/geometry';
import { anchorFor, boundingBox, firstSelected, insertAfter, readPixels, renderBox, sizeOf, topImagePaint, type PixelSource } from '../sandbox/pixels';

// Set on every inserted trace: the id of the layer it was traced from. Later traces line up to the right of earlier ones.
const TRACED_KEY = 'pegboard-traced-from';
const GAP = 40;

export interface TraceInserted {
  id: string;
  name: string;
  /** Vector layers Figma made from the SVG. */
  vectors: number;
  width: number;
  height: number;
}

export const traceHandlers = {
  /** The first selected layer as image bytes: its image fill, or a PNG render of the layer when it has none. */
  'trace.read': (): Promise<PixelSource> => readPixels(firstSelected(), figma.currentPage.selection.length),

  /** Turn the traced SVG into vector layers, sized like the source layer and placed to its right. */
  'trace.insert': async (p: { nodeId: string; svg: string }): Promise<TraceInserted> => {
    let frame: FrameNode;
    try {
      frame = figma.createNodeFromSvg(p.svg);
    } catch (_e) {
      throw new Error('Figma could not read the traced SVG. Try fewer colours or less detail.');
    }
    const found = await figma.getNodeByIdAsync(p.nodeId);
    const source = found && !found.removed && found.type !== 'PAGE' && found.type !== 'DOCUMENT' ? (found as SceneNode) : null;

    if (!source) {
      frame.name = 'Traced image';
      placeOnPage(frame);
      figma.currentPage.selection = [frame];
    } else {
      frame.name = `${source.name} traced`;
      // Same size as the picture in the layer: a fill covers or fits its layer, a render matches the layer's rendered bounds.
      const paint = topImagePaint(source);
      let factor: number;
      if (paint) {
        const size = sizeOf(source);
        const fx = size.width / frame.width;
        const fy = size.height / frame.height;
        factor = paint.paint.scaleMode === 'FIT' ? Math.min(fx, fy) : Math.max(fx, fy);
      } else {
        factor = renderBox(source).width / frame.width;
      }
      if (isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 0.001) {
        try {
          frame.rescale(factor);
        } catch (_e) {
          // The traced size stays when Figma refuses the scale (for example a layer thinner than 0.01 px).
        }
      }
      const box = boundingBox(source);
      const anchor = anchorFor(source, 'beside');
      const edge = boundingBox(anchor);
      let right = Math.max(box.x + box.width, edge.x + edge.width);
      const siblings = anchor.parent ? anchor.parent.children : [];
      for (const sibling of siblings) {
        if (sibling.getPluginData(TRACED_KEY) !== source.id) continue;
        const b = boundingBox(sibling);
        right = Math.max(right, b.x + b.width);
      }
      // Move past whatever already stands there, for example the next screen in a row.
      const others = siblings.filter((s) => s !== anchor && s !== frame && s.visible).map(boundingBox).sort((a, b) => a.x - b.x);
      for (const b of others) {
        const overlaps = b.x < right + GAP + frame.width && b.x + b.width > right && b.y < box.y + frame.height && b.y + b.height > box.y;
        if (overlaps) right = b.x + b.width;
      }
      frame.setPluginData(TRACED_KEY, source.id);
      insertAfter(frame, anchor, translation(right + GAP, box.y));
      figma.viewport.scrollAndZoomIntoView([source, frame]);
    }

    let vectors = 0;
    for (const node of walk([frame])) if (node.type === 'VECTOR') vectors++;
    figma.commitUndo();
    return { id: frame.id, name: frame.name, vectors, width: frame.width, height: frame.height };
  },
};
