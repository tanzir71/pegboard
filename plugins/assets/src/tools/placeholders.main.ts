// Placeholders, sandbox side: photo fills from bytes the panel fetched, and wireframe boxes drawn as real layers.
import { insideInstance, pause, solidPaint } from '@ofp/sandbox';
import { crossPath, wirePalette, wireframeSpec, type WirePalette, type WireSpec } from '../lib/placeholders';
import { fillNodes, fillTargets, fillWithImage, isFillNode, type FillNode, type Targets } from '../sandbox/targets';

const FONT: FontName = { family: 'Inter', style: 'Medium' };
/** Plugin data on what this tool draws, so drawing again replaces the old cross and label instead of stacking them. */
const MARK = 'pegboard-wire';
const SCALE: Constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
const CENTER: Constraints = { horizontal: 'CENTER', vertical: 'CENTER' };

export interface WireOptions {
  /** Tint as hex. */
  tint: string;
  cross: boolean;
  label: boolean;
}

export interface WireResult {
  /** Layers that got the tint and their cross and label. */
  drawn: number;
  /** Layers inside an instance: tinted, but nothing can be added around them. */
  tintOnly: number;
  /** Selected layers that cannot take a fill. */
  skipped: number;
}

function isAutoLayout(node: BaseNode | null): boolean {
  return !!node && 'layoutMode' in node && node.layoutMode !== 'NONE';
}

function removeMarked(parent: BaseNode & ChildrenMixin): void {
  for (const child of parent.children.slice()) {
    if (child.getPluginData(MARK) === 'part') child.remove();
  }
}

/** Adds the cross and the label to `parent`, laid out for a width x height box whose top-left corner is the parent's origin. */
function drawParts(parent: FrameNode | ComponentNode, width: number, height: number, spec: WireSpec, palette: WirePalette, options: WireOptions): void {
  const floating = isAutoLayout(parent);
  const add = (node: SceneNode & LayoutMixin) => {
    parent.appendChild(node);
    if (floating) node.layoutPositioning = 'ABSOLUTE';
    node.setPluginData(MARK, 'part');
  };
  if (options.cross) {
    const cross = figma.createVector();
    add(cross);
    cross.name = 'Cross';
    cross.vectorPaths = [{ windingRule: 'NONE', data: crossPath(width, height) }];
    cross.fills = [];
    cross.strokes = [solidPaint(palette.line)];
    cross.strokeWeight = spec.stroke;
    cross.x = 0;
    cross.y = 0;
    cross.constraints = SCALE;
  }
  if (options.label && spec.showLabel) {
    // The label sits on a chip in the tint colour, so the cross does not run through the numbers.
    const chip = figma.createFrame();
    chip.name = 'Label';
    chip.layoutMode = 'HORIZONTAL';
    chip.primaryAxisSizingMode = 'AUTO';
    chip.counterAxisSizingMode = 'AUTO';
    chip.paddingLeft = chip.paddingRight = spec.pad;
    chip.paddingTop = chip.paddingBottom = Math.round(spec.pad / 2);
    chip.fills = [solidPaint(palette.tint)];
    const text = figma.createText();
    text.fontName = FONT;
    text.characters = spec.label;
    text.fontSize = spec.fontSize;
    text.fills = [solidPaint(palette.text)];
    chip.appendChild(text);
    add(chip);
    chip.x = Math.round((width - chip.width) / 2);
    chip.y = Math.round((height - chip.height) / 2);
    chip.constraints = CENTER;
  }
}

/** A marked group's shape: the one child this tool did not draw. */
function shapeOfGroup(group: GroupNode): FillNode | null {
  for (const child of group.children) {
    if (child.getPluginData(MARK) !== 'part' && isFillNode(child)) return child;
  }
  return null;
}

function wireShape(node: FillNode, spec: WireSpec, palette: WirePalette, options: WireOptions): void {
  const parent = node.parent;
  if (!parent) return;
  const grouped = parent.type === 'GROUP' && parent.getPluginData(MARK) === 'group';
  if (grouped) removeMarked(parent);
  if (!options.cross && !(options.label && spec.showLabel)) return;

  // The cross and label go in a transparent frame laid exactly over the shape, following its rotation.
  const overlay = figma.createFrame();
  overlay.name = 'Cross and label';
  overlay.fills = [];
  overlay.clipsContent = false;
  overlay.resize(node.width, node.height);
  parent.insertChild(parent.children.indexOf(node) + 1, overlay);
  if (isAutoLayout(parent)) overlay.layoutPositioning = 'ABSOLUTE';
  overlay.relativeTransform = node.relativeTransform;
  overlay.setPluginData(MARK, 'part');
  drawParts(overlay, node.width, node.height, spec, palette, options);

  if (grouped) {
    parent.name = `Placeholder ${spec.label}`;
    return;
  }
  // Grouping keeps the shape and its overlay together as one layer in the shape's old place.
  const index = parent.children.indexOf(node);
  const group = figma.group([node, overlay], parent, index);
  group.appendChild(overlay);
  group.name = `Placeholder ${spec.label}`;
  group.setPluginData(MARK, 'group');
}

export const placeholdersHandlers = {
  /** The selected layers a photo or a wireframe box can fill, in reading order. */
  'placeholders.targets': (): Targets => fillTargets(),

  /** Sets one fetched photo as a layer's fill. Called once per layer so progress shows and messages stay small. */
  'placeholders.fill': async (p: { id: string; bytes: Uint8Array }): Promise<{ ok: boolean; reason: string }> => {
    const res = await fillWithImage(p.id, p.bytes);
    return { ok: res.ok, reason: res.reason };
  },

  /** Closes a run of photo fills as one undo step. */
  'placeholders.commit': (): void => {
    figma.commitUndo();
  },

  /** The classic placeholder box: a flat tint, a diagonal cross and a centred size label. */
  'placeholders.wireframe': async (p: WireOptions): Promise<WireResult> => {
    // A placeholder group this tool made earlier stands for the shape inside it.
    const extra: FillNode[] = [];
    let groups = 0;
    for (const node of figma.currentPage.selection) {
      if (node.type === 'GROUP' && node.getPluginData(MARK) === 'group') {
        const shape = shapeOfGroup(node);
        if (shape) {
          extra.push(shape);
          groups++;
        }
      }
    }
    const found = fillNodes();
    const nodes = found.nodes.concat(extra.filter((n) => found.nodes.indexOf(n) === -1));
    if (nodes.length === 0) throw new Error('Select the shapes or frames to turn into placeholder boxes.');

    const palette = wirePalette(p.tint);
    if (p.label) await figma.loadFontAsync(FONT);
    const result: WireResult = { drawn: 0, tintOnly: 0, skipped: Math.max(0, found.skipped - groups) };
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const spec = wireframeSpec(node.width, node.height);
      try {
        node.fills = [solidPaint(palette.tint)];
        if (insideInstance(node)) {
          result.tintOnly++;
        } else if (node.type === 'FRAME' || node.type === 'COMPONENT') {
          removeMarked(node);
          drawParts(node, node.width, node.height, spec, palette, p);
          result.drawn++;
        } else {
          wireShape(node, spec, palette, p);
          result.drawn++;
        }
      } catch (_err) {
        result.skipped++;
      }
      if (i % 20 === 19) await pause();
    }
    figma.commitUndo();
    return result;
  },
};
