// Polygon backgrounds, sandbox side: the shapes go on the canvas as vectors in a frame or as one image, and a selected
// layer can lend its picture and its size.
import { copyOf, finish, leaning, svgFrame } from '../canvas';

/** The longest side of the picture the panel reads colours and outlines from. More would not change the result. */
const PICTURE_SIDE = 512;

function first(): SceneNode {
  const [node] = figma.currentPage.selection;
  if (!node) throw new Error('Select a layer first.');
  return node;
}

export const polygonsHandlers = {
  /** A frame cut to its size, with one vector per shape and, when there are lines, one more for all of them on top. */
  'polygons.insert': (p: { svg: string; name: string; width: number; height: number; lines: boolean }): { shapes: number } => {
    const frame = svgFrame(p.svg);
    frame.name = p.name;
    frame.resize(Math.max(1, p.width), Math.max(1, p.height));
    // Shapes reach a fraction of a pixel past the edge, the same way they reach under each other.
    frame.clipsContent = true;
    frame.fills = [];
    const shapes = frame.children.length;
    if (p.lines && shapes > 0) frame.children[shapes - 1].name = 'Lines';
    finish(frame);
    return { shapes: p.lines ? shapes - 1 : shapes };
  },

  /** The drawing as one image: the fill of every selected layer, or of a new rectangle. */
  'polygons.image': (p: { bytes: Uint8Array; name: string; width: number; height: number; fill: boolean }): { applied: number; skipped: number; created: boolean } => {
    const targets = p.fill ? figma.currentPage.selection.slice() : [];
    if (p.fill && targets.length === 0) throw new Error('Select the layers to fill first.');
    let hash = '';
    try {
      hash = figma.createImage(p.bytes).hash;
    } catch (_err) {
      throw new Error('Figma could not read the image. Try a smaller frame.');
    }
    const paint: ImagePaint = { type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' };
    if (!p.fill) {
      const rect = figma.createRectangle();
      rect.name = p.name;
      rect.resize(Math.max(1, p.width), Math.max(1, p.height));
      rect.fills = [paint];
      finish(rect);
      return { applied: 1, skipped: 0, created: true };
    }
    let applied = 0;
    let skipped = 0;
    for (const node of targets) {
      // Groups and a few other layers have no fill of their own, and some layers inside instances refuse one.
      if (!('fills' in node)) {
        skipped++;
        continue;
      }
      try {
        node.fills = [paint];
        applied++;
      } catch (_err) {
        skipped++;
      }
    }
    if (applied > 0) figma.commitUndo();
    return { applied, skipped, created: false };
  },

  /** The selected layer as a small picture, whatever kind of layer it is, with its size on the canvas. */
  'polygons.picture': async (): Promise<{ name: string; w: number; h: number; bytes: Uint8Array }> => {
    const node = first();
    if (!('exportAsync' in node) || !(node.width >= 1) || !(node.height >= 1)) throw new Error(`${node.name} cannot be read as an image.`);
    if (node.visible === false) throw new Error(`${node.name} is hidden. Show it, then try again.`);
    const scale = Math.min(4, PICTURE_SIDE / Math.max(node.width, node.height));
    // A picture of a turned layer would have empty corners and other proportions, so it is taken of a copy that is not turned.
    const flat = leaning(node) ? copyOf(node) : null;
    try {
      if (flat) {
        figma.currentPage.appendChild(flat);
        flat.relativeTransform = [
          [1, 0, 0],
          [0, 1, 0],
        ];
      }
      // Shadows and strokes around the layer would change its proportions too.
      const bytes = await (flat || node).exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, useAbsoluteBounds: true });
      return { name: node.name, w: node.width, h: node.height, bytes };
    } finally {
      if (flat) flat.remove();
    }
  },

  'polygons.size': (): { w: number; h: number } => {
    const node = first();
    return { w: node.width, h: node.height };
  },
};
