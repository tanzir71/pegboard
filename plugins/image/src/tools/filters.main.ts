// Filters, sandbox side: hands the selected layer's pixels to the UI and puts the filtered image back.
import { translation } from '../lib/geometry';
import { anchorFor, firstSelected, insertAfter, originalHash, pageTransform, readPixels, rememberOriginal, renderBox, sceneNode, sizeOf, topImagePaint, withImage, type PixelSource } from '../sandbox/pixels';

export interface FiltersApplied {
  mode: 'replace' | 'layer';
  /** The layer that now shows the filtered image: the source for 'replace', the new layer for 'layer'. */
  layerId: string;
  name: string;
}

/** A new layer with the filtered image, sitting exactly over the source. */
function addLayer(source: SceneNode, hash: string): SceneNode {
  const found = topImagePaint(source);
  let layer: SceneNode & LayoutMixin;
  let wanted = pageTransform(source);

  if (found && !('children' in source) && 'fills' in source) {
    // A shape with an image fill: copy the shape, so the copy keeps its crop, corners and strokes.
    const copy = source.clone() as SceneNode & LayoutMixin & MinimalFillsMixin;
    copy.fills = withImage(source, found, hash);
    layer = copy;
  } else {
    const rect = figma.createRectangle();
    if (found) {
      // A frame with an image fill: only the picture is copied, not the frame's contents.
      const size = sizeOf(source);
      rect.resize(Math.max(0.01, size.width), Math.max(0.01, size.height));
      rect.fills = [Object.assign({}, found.paint, { imageHash: hash, visible: true })];
    } else {
      const box = renderBox(source);
      rect.resize(Math.max(0.01, box.width), Math.max(0.01, box.height));
      rect.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' }];
      wanted = translation(box.x, box.y);
    }
    layer = rect;
  }
  layer.name = `${source.name} filtered`;
  insertAfter(layer, anchorFor(source, 'over'), wanted);
  if (found) rememberOriginal(layer, hash, originalHash(source, found.paint.imageHash as string));
  return layer;
}

export const filtersHandlers = {
  /** The first selected layer as image bytes: its image fill, or a PNG render of the layer when it has none. */
  'filters.read': (): Promise<PixelSource> => readPixels(firstSelected(), figma.currentPage.selection.length),

  /**
   * Put filtered PNG bytes on the canvas. 'replace' swaps the layer's image fill and keeps everything else about it;
   * 'layer' adds a new layer above the source. The selection is left alone so the panel keeps its source.
   */
  'filters.apply': async (p: { nodeId: string; bytes: Uint8Array; mode: 'replace' | 'layer' }): Promise<FiltersApplied> => {
    const source = await sceneNode(p.nodeId);
    const image = figma.createImage(p.bytes);
    let layer: SceneNode = source;
    if (p.mode === 'replace') {
      const found = topImagePaint(source);
      if (!found || !('fills' in source)) throw new Error('This layer has no image fill to replace. Add the result as a new layer instead.');
      const before = originalHash(source, found.paint.imageHash as string);
      source.fills = withImage(source, found, image.hash);
      rememberOriginal(source, image.hash, before);
    } else {
      layer = addLayer(source, image.hash);
    }
    figma.commitUndo();
    return { mode: p.mode, layerId: layer.id, name: layer.name };
  },
};
