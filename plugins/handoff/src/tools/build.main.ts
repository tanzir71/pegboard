// Draws a frame described with lib/boxes.ts on the canvas: auto-layout frames, text, shapes and copies of real layers.
// The caller places the result, links it and makes the undo step.
import { pause, solidPaint } from '@ofp/sandbox';
import type { Box } from '../lib/boxes';
import type { SnapPaint } from '../lib/snapshot';

const ALIGN = { start: 'MIN', center: 'CENTER', end: 'MAX', baseline: 'BASELINE' } as const;
const JUSTIFY = { start: 'MIN', center: 'CENTER', end: 'MAX', between: 'SPACE_BETWEEN' } as const;

const paints = (list: ReadonlyArray<SnapPaint>): SolidPaint[] => list.filter((p) => p.kind === 'solid').map((p) => (p.kind === 'solid' ? solidPaint({ r: p.color.r, g: p.color.g, b: p.color.b }, p.color.a) : solidPaint({ r: 0, g: 0, b: 0 })));

/** Loads every font the boxes use. A missing one is swapped for the closest that is there. */
async function loadBoxFonts(root: Box): Promise<(style: string) => FontName> {
  const wanted: string[] = [];
  const visit = (node: Box) => {
    if (node.text && wanted.indexOf(node.text.fontStyle) === -1) wanted.push(node.text.fontStyle);
    if (!node.copyOf) node.children.forEach(visit);
  };
  visit(root);
  const have = new Map<string, FontName>();
  for (const style of wanted) {
    const tries: FontName[] = [
      { family: 'Inter', style },
      { family: 'Inter', style: 'Regular' },
      { family: 'Roboto', style: /bold/i.test(style) ? 'Bold' : 'Regular' },
      { family: 'Arial', style: 'Regular' },
    ];
    for (const font of tries) {
      try {
        await figma.loadFontAsync(font);
        have.set(style, font);
        break;
      } catch (_e) {
        // Try the next one.
      }
    }
    if (!have.has(style)) throw new Error('Could not load Inter to write the text. Check that the font is available, then try again.');
  }
  return (style) => have.get(style) as FontName;
}

export interface BuildOptions {
  /** Puts a copy of a real layer where the boxes ask for one. Null leaves the place empty. */
  copy?: (box: Box) => Promise<SceneNode | null>;
}

/** Builds the tree and returns its top layer. Everything made is removed again when something goes wrong. */
export async function buildBoxes(root: Box, options: BuildOptions = {}): Promise<FrameNode> {
  const font = await loadBoxFonts(root);
  let count = 0;
  let top: SceneNode | null = null;

  const dress = (node: GeometryMixin & MinimalStrokesMixin, box: Box) => {
    node.fills = paints(box.fills);
    if (!box.stroke) {
      node.strokes = [];
      return;
    }
    node.strokes = paints(box.stroke.paints);
    node.strokeAlign = 'INSIDE';
    if (box.stroke.dashed) node.dashPattern = [4, 4];
  };

  const make = async (box: Box, parent: FrameNode | null): Promise<SceneNode | null> => {
    if (++count % 100 === 0) await pause();
    let node: SceneNode;
    if (box.copyOf) {
      const copied = options.copy ? await options.copy(box) : null;
      if (!copied) return null;
      node = copied;
    } else if (box.text) {
      const t = box.text;
      const text = figma.createText();
      text.fontName = font(t.fontStyle);
      text.fontSize = t.fontSize;
      if (t.lineHeight.unit === 'px') text.lineHeight = { unit: 'PIXELS', value: t.lineHeight.value };
      text.characters = t.characters;
      text.fills = paints(box.fills);
      text.textAlignHorizontal = t.alignH === 'center' ? 'CENTER' : t.alignH === 'right' ? 'RIGHT' : 'LEFT';
      if (t.decoration === 'underline') text.textDecoration = 'UNDERLINE';
      if (box.sizing.horizontal === 'hug') text.textAutoResize = 'WIDTH_AND_HEIGHT';
      else {
        text.resize(Math.max(1, box.width), Math.max(1, text.height));
        text.textAutoResize = 'HEIGHT';
      }
      if (t.truncate) {
        text.textTruncation = 'ENDING';
        text.maxLines = t.maxLines;
      }
      node = text;
    } else if (box.kind === 'ellipse') {
      const shape = figma.createEllipse();
      dress(shape, box);
      shape.resize(Math.max(0.01, box.width), Math.max(0.01, box.height));
      node = shape;
    } else if (box.kind === 'rect') {
      const shape = figma.createRectangle();
      dress(shape, box);
      shape.cornerRadius = box.radius.tl;
      shape.resize(Math.max(0.01, box.width), Math.max(0.01, box.height));
      node = shape;
    } else {
      const frame = figma.createFrame();
      dress(frame, box);
      frame.clipsContent = false;
      frame.cornerRadius = box.radius.tl;
      if (box.stroke) {
        frame.strokeTopWeight = box.stroke.weights.top;
        frame.strokeRightWeight = box.stroke.weights.right;
        frame.strokeBottomWeight = box.stroke.weights.bottom;
        frame.strokeLeftWeight = box.stroke.weights.left;
      }
      frame.resize(Math.max(0.01, box.width), Math.max(0.01, box.height));
      const lay = box.layout;
      if (lay.mode === 'row' || lay.mode === 'column') {
        frame.layoutMode = lay.mode === 'row' ? 'HORIZONTAL' : 'VERTICAL';
        frame.itemSpacing = lay.gap;
        frame.paddingTop = lay.padding.top;
        frame.paddingRight = lay.padding.right;
        frame.paddingBottom = lay.padding.bottom;
        frame.paddingLeft = lay.padding.left;
        frame.primaryAxisAlignItems = JUSTIFY[lay.justify];
        frame.counterAxisAlignItems = lay.align === 'baseline' && lay.mode === 'column' ? 'MIN' : ALIGN[lay.align];
        frame.layoutSizingHorizontal = box.sizing.horizontal === 'hug' ? 'HUG' : 'FIXED';
        frame.layoutSizingVertical = box.sizing.vertical === 'hug' ? 'HUG' : 'FIXED';
      }
      node = frame;
    }
    if (!top) top = node;
    if (!box.copyOf) node.name = box.name;
    if (box.opacity < 1 && 'opacity' in node) node.opacity = box.opacity;
    if (parent) {
      parent.appendChild(node);
      const flows = parent.layoutMode !== 'NONE';
      if (flows && box.absolute) (node as FrameNode).layoutPositioning = 'ABSOLUTE';
      if (!flows || box.absolute) {
        node.x = box.x;
        node.y = box.y;
      } else {
        // Filling only means something once the layer is inside its parent.
        const sized = node as FrameNode;
        if (box.sizing.horizontal === 'fill') sized.layoutSizingHorizontal = 'FILL';
        if (box.sizing.vertical === 'fill') sized.layoutSizingVertical = 'FILL';
      }
    }
    if (box.modes && 'setExplicitVariableModeForCollection' in node) {
      for (const mode of box.modes) {
        const collection = await figma.variables.getVariableCollectionByIdAsync(mode.collection);
        if (collection) node.setExplicitVariableModeForCollection(collection, mode.mode);
      }
    }
    if (!box.copyOf && node.type === 'FRAME') for (const child of box.children) await make(child, node);
    return node;
  };

  try {
    const node = await make(root, null);
    return node as FrameNode;
  } catch (err) {
    const partial = top as SceneNode | null;
    if (partial && !partial.removed) partial.remove();
    throw err;
  }
}
