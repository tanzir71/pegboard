// Filters, sandbox side: hands the selected layer's pixels to the UI and puts the filtered image back.
import { insideInstance, pause } from '@ofp/sandbox';
import { translation } from '../lib/geometry';
import { isInherited, leadersFirst } from '../sandbox/partners';
import { anchorFor, copyCorners, coverFrame, firstSelected, insertAfter, isFiltered, originalHash, pageTransform, paintStyle, readPixels, rememberOriginal, renderBox, restoreOriginal, sceneNode, sceneNodeOrNull, showsResult, sizeOf, topImagePaint, withKeptOriginal, type PixelSource } from '../sandbox/pixels';

/** A selected layer with an image fill. */
export interface ImageLayer {
  nodeId: string;
  name: string;
  /** True when it shows an image this tool made. */
  filtered: boolean;
}

export interface ImageLayers {
  images: ImageLayer[];
  /** Selected layers without an image fill. */
  others: number;
}

export interface FiltersApplied {
  mode: 'replace' | 'layer';
  /** The layer that now shows the filtered image: the source for 'replace', the new layer for 'layer'. */
  layerId: string;
  name: string;
  /** Where a new layer went: above the source, or inside a frame, on its picture and under everything it holds. */
  place: 'above' | 'inside';
  /** True when the new layer hides what the source holds, because nothing can be added inside an instance. */
  covers: boolean;
}

const samePlace = (a: SceneNode, b: SceneNode): boolean => {
  const numbers = (node: SceneNode) => pageTransform(node)[0].concat(pageTransform(node)[1], sizeOf(node).width, sizeOf(node).height);
  const other = numbers(b);
  return numbers(a).every((n, i) => Math.abs(n - other[i]) < 0.01);
};

type Added = Pick<FiltersApplied, 'place' | 'covers'> & { layer: SceneNode };

/** A new layer with the filtered image, sitting exactly over the picture in the source. */
function addLayer(source: SceneNode, hash: string, recipe: unknown): Added {
  const name = `${source.name} filtered`;
  const holds = 'children' in source;
  if (source.type === 'INSTANCE' || isInherited(source)) {
    // Its main component got the same layer a moment ago, so it shows here already.
    const beside = isInherited(source) && source.parent && 'children' in source.parent ? (source.parent.children as ReadonlyArray<SceneNode>) : [];
    const there = ((holds ? source.children : []) as ReadonlyArray<SceneNode>).concat(beside).find((layer) => {
      const shown = isInherited(layer) && layer.visible && layer.id !== source.id ? topImagePaint(layer) : null;
      return shown !== null && shown.paint.imageHash === hash && samePlace(layer, source);
    });
    if (there) return { layer: there, place: holds ? 'inside' : 'above', covers: false };
  }

  const found = topImagePaint(source);
  const original = found ? originalHash(source, found.paint.imageHash as string) : '';
  let layer: SceneNode & LayoutMixin;
  let place: Added['place'] = 'above';
  let wanted = pageTransform(source);

  if (found && !holds && 'fills' in source) {
    // A shape with an image fill: copy the shape, so the copy keeps its crop, corners and strokes.
    const copy = source.clone() as SceneNode & LayoutMixin & MinimalFillsMixin;
    copy.fills = withKeptOriginal(source, found, hash, original);
    if ('isMask' in copy && copy.isMask) copy.isMask = false;
    layer = copy;
  } else {
    const rect = figma.createRectangle();
    layer = rect;
    if (found) {
      // A frame with an image fill: only its fills are copied, not its contents.
      const size = sizeOf(source);
      rect.resize(Math.max(0.01, size.width), Math.max(0.01, size.height));
      rect.fills = withKeptOriginal(source, found, hash, original);
      if ((source.type === 'FRAME' || source.type === 'COMPONENT') && !insideInstance(source)) {
        coverFrame(source, rect, 'bottom');
        place = 'inside';
      } else copyCorners(source, rect);
    } else {
      const box = renderBox(source);
      rect.resize(Math.max(0.01, box.width), Math.max(0.01, box.height));
      rect.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' }];
      wanted = translation(box.x, box.y);
    }
  }
  layer.name = name;
  if (place === 'above') insertAfter(layer, anchorFor(source, 'over'), wanted);
  if (found) rememberOriginal(layer, hash, original, recipe);
  return { layer, place, covers: found !== null && place === 'above' && holds && source.children.some((child) => child.visible) };
}

export const filtersHandlers = {
  /** The selected layers that have an image fill, in the order they were selected, but components before their instances. */
  'filters.list': async (): Promise<ImageLayers> => {
    const selection = figma.currentPage.selection;
    const found: SceneNode[] = [];
    for (let i = 0; i < selection.length; i++) {
      if (i % 500 === 499) await pause();
      const node = selection[i];
      if (!node.removed && topImagePaint(node)) found.push(node);
    }
    const images = (await leadersFirst(found)).map(({ node }): ImageLayer => ({ nodeId: node.id, name: node.name, filtered: isFiltered(node) }));
    return { images, others: selection.length - images.length };
  },

  /** One layer as image bytes, the first selected one unless told otherwise: its image fill, or a PNG render of the layer when it has none. */
  'filters.read': async (p?: { nodeId?: string }): Promise<PixelSource> => {
    const node = p && p.nodeId ? await sceneNode(p.nodeId) : firstSelected();
    return readPixels(node, figma.currentPage.selection.length);
  },

  /**
   * Put filtered PNG bytes on the canvas. 'replace' swaps the layer's image fill and keeps everything else about it;
   * 'layer' adds a new layer above the source. The selection is left alone so the panel keeps its source.
   * `recipe` is stored with the layer, so its effects can be edited again. With `commit: false` the undo step stays open:
   * several images are applied one by one and closed with 'filters.commit'.
   */
  'filters.apply': async (p: { nodeId: string; bytes: Uint8Array; mode: 'replace' | 'layer'; recipe?: unknown; commit?: boolean }): Promise<FiltersApplied> => {
    const source = await sceneNode(p.nodeId);
    const image = figma.createImage(p.bytes);
    let added: Added = { layer: source, place: 'above', covers: false };
    if (p.mode === 'replace' && showsResult(source, image.hash, p.recipe)) {
      // An instance that follows its main component. Writing the same thing again would cut that tie.
    } else if (p.mode === 'replace') {
      const found = topImagePaint(source);
      if (!found || !('fills' in source)) throw new Error('This layer has no image fill to replace. Add the result as a new layer instead.');
      const before = originalHash(source, found.paint.imageHash as string);
      const style = paintStyle(source);
      source.fills = withKeptOriginal(source, found, image.hash, before);
      rememberOriginal(source, image.hash, before, p.recipe, style);
    } else {
      added = addLayer(source, image.hash, p.recipe);
    }
    if (p.commit !== false) figma.commitUndo();
    return { mode: p.mode, layerId: added.layer.id, name: added.layer.name, place: added.place, covers: added.covers };
  },

  /** Close the undo step after applying to several images, so one undo takes all of them back. */
  'filters.commit': (): void => figma.commitUndo(),

  /** Put the original image back on layers this tool changed. */
  'filters.restore': async (p: { nodeIds: string[] }): Promise<{ restored: number; skipped: number }> => {
    const nodes: SceneNode[] = [];
    for (const id of p.nodeIds) {
      const node = await sceneNodeOrNull(id);
      if (node && isFiltered(node)) nodes.push(node);
    }
    let restored = 0;
    let since = 0;
    for (const { node } of await leadersFirst(nodes)) {
      if (++since % 50 === 0) await pause();
      // An instance gets its image back together with its main component.
      if (!isFiltered(node) || (await restoreOriginal(node))) restored++;
    }
    if (restored > 0) figma.commitUndo();
    return { restored, skipped: p.nodeIds.length - restored };
  },
};
