// Trace, sandbox side: hands the selected layer's pixels to the UI and places the traced vectors beside it.
import { placeOnPage, walk } from '@ofp/sandbox';
import { IDENTITY, multiply, translation, type Matrix } from '../lib/geometry';
import { boundsThrough, pictureMatrix, redrawn, shownArea, svgSize, type Size } from '../lib/picture';
import { anchorFor, boundingBox, firstSelected, insertAfter, pageTransform, readPixels, renderBox, sceneNodeOrNull, sizeOf, topImagePaint, type PixelSource } from '../sandbox/pixels';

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

/** The traced SVG laid out like the picture in the layer, and where that sits on the page. */
async function layOut(svg: string, source: SceneNode): Promise<{ svg: string; size: Size; place: Matrix }> {
  const drawn = svgSize(svg) as Size;
  const found = topImagePaint(source);
  if (!found) {
    const box = renderBox(source);
    return { svg: redrawn(svg, scaleTo(drawn, box), box), size: box, place: translation(box.x, box.y) };
  }
  const image = figma.getImageByHash(found.paint.imageHash as string);
  let picture = drawn;
  try {
    if (image) picture = await image.getSizeAsync();
  } catch (_e) {
    // The proportions of the trace will do. Only a tile needs the real size.
  }
  const layer = sizeOf(source);
  const fit = pictureMatrix(found.paint, picture, layer);
  const area = shownArea(fit, picture, layer);
  const inside = multiply(translation(-area.x, -area.y), multiply(fit, scaleTo(drawn, picture)));
  return { svg: redrawn(svg, inside, area), size: area, place: multiply(pageTransform(source), translation(area.x, area.y)) };
}

const scaleTo = (from: Size, to: Size): Matrix => [
  [to.width / from.width, 0, 0],
  [0, to.height / from.height, 0],
];

export const traceHandlers = {
  /** The first selected layer as image bytes: the image it shows, or a PNG render of the layer when it has none. */
  'trace.read': (): Promise<PixelSource> => readPixels(firstSelected(), figma.currentPage.selection.length, true),

  /** Turn the traced SVG into vector layers that match the picture in the source layer, crop and turn included, to its right. */
  'trace.insert': async (p: { nodeId: string; svg: string }): Promise<TraceInserted> => {
    const source = await sceneNodeOrNull(p.nodeId);
    const laid = source && svgSize(p.svg) ? await layOut(p.svg, source) : null;
    let frame: FrameNode;
    try {
      frame = figma.createNodeFromSvg(laid ? laid.svg : p.svg);
    } catch (_e) {
      throw new Error('Figma could not read the traced SVG. Try fewer colours or less detail.');
    }
    // The group that carried the scale has done its work: its shapes keep the size they got.
    if (frame.children.length === 1 && frame.children[0].type === 'GROUP') figma.ungroup(frame.children[0]);

    if (!source) {
      frame.name = 'Traced image';
      placeOnPage(frame);
      figma.currentPage.selection = [frame];
    } else {
      frame.name = `${source.name} traced`;
      const place = laid ? laid.place : IDENTITY;
      const box = boundingBox(source);
      const taken = boundsThrough(place, frame);
      // The empty edge a fitted picture leaves in its layer is kept, so both line up.
      const inset = Math.max(0, taken.x - box.x);
      const anchor = anchorFor(source, 'beside');
      const edge = boundingBox(anchor);
      let right = Math.max(box.x + box.width, edge.x + edge.width);
      const siblings = (anchor.parent ? anchor.parent.children : []) as ReadonlyArray<SceneNode>;
      const others: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const sibling of siblings) {
        if (sibling === anchor || sibling === frame) continue;
        const b = boundingBox(sibling);
        if (sibling.getPluginData(TRACED_KEY) === source.id) right = Math.max(right, b.x + b.width);
        if (sibling.visible) others.push(b);
      }
      // Move past whatever already stands there, for example the next screen in a row.
      others.sort((a, b) => a.x - b.x);
      for (const b of others) {
        const overlaps = b.x < right + GAP + inset + taken.width && b.x + b.width > right && b.y < taken.y + taken.height && b.y + b.height > taken.y;
        if (overlaps) right = b.x + b.width;
      }
      frame.setPluginData(TRACED_KEY, source.id);
      insertAfter(frame, anchor, multiply(translation(right + GAP + inset - taken.x, 0), place));
      figma.viewport.scrollAndZoomIntoView([source, frame]);
    }

    let vectors = 0;
    for (const node of walk([frame])) if (node.type === 'VECTOR') vectors++;
    figma.commitUndo();
    return { id: frame.id, name: frame.name, vectors, width: frame.width, height: frame.height };
  },
};
