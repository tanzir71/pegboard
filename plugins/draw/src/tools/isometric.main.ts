// Isometric, sandbox side: shears layers onto an isometric plane, adds side faces for depth, puts things back, builds a
// box out of three layers and draws the grid.
import { hexToRgb, rgbToHex } from '@ofp/shared';
import { firstSolid, insideInstance, solidPaint } from '@ofp/sandbox';
import { copyOf, finish, leaning, paint, svgFrame } from '../canvas';
import { PLAIN, SHADOW, aboutCentre, affineCentre, boxFaces, cover, extrudeFaces, planeMatrix, roundSides, roundingOf, sideColour, spread, type Affine, type Box, type Matrix2, type Plane, type Rounding } from '../lib/iso';

export interface IsoParams {
  plane: Plane;
  /** Degrees between the ground axes and the horizontal: 30 for isometric. */
  angle: number;
  extrude: boolean;
  depth: number;
  keepCopy: boolean;
  /** A colour for the side faces. Without one they are darker shades of the layer. */
  sides?: string | null;
}

/** A selected layer as a picture for the preview. */
export interface IsoLayer {
  id: string;
  name: string;
  w: number;
  h: number;
  /** Its first solid fill, which the side faces take their shades from. */
  fill: string | null;
  /** Null for a layer that is sheared already, because a picture of it would be sheared too. */
  bytes: Uint8Array | null;
  /** How the layer is turned in that picture. It is laid on its plane without that. */
  lean?: Matrix2 | null;
  /** Its round corners, which the side faces follow. */
  round?: Rounding | null;
}

export interface IsoInspect {
  /** Layers the tool would work on. An extruded group counts as one. */
  count: number;
  /** How many of them this tool has already projected. */
  projected: number;
  /** Layers held in place by an auto layout parent. */
  autoLayout: number;
  /** Layers inside an instance. */
  instance: number;
  /** Layers without an outline to follow, such as text and groups. Their side faces follow the box around them. */
  loose?: number;
}

export interface IsoResult {
  applied: number;
  extruded: number;
  autoLayout: number;
  instance: number;
  failed: number;
  /** The first error Figma gave, when a layer could not take the transform. */
  reason: string;
}

// Plugin data. A projected layer keeps its original transform; side faces and their group are marked so Reset can find them.
const ISO = 'iso';
const FACE = 'isoFace';
const GROUP = 'isoGroup';

/** The outline that the side faces of a layer follow: null for square corners. */
function roundOf(layer: SceneNode): Rounding | null {
  if (layer.type === 'ELLIPSE') {
    const half = [layer.width / 2, layer.height / 2] as const;
    const { startingAngle, endingAngle } = layer.arcData;
    return Math.abs(endingAngle - startingAngle) > Math.PI * 2 - 0.01 ? [half, half, half, half] : null;
  }
  if (!('topLeftRadius' in layer)) return null;
  return roundingOf(layer.width, layer.height, [layer.topLeftRadius, layer.topRightRadius, layer.bottomRightRadius, layer.bottomLeftRadius]);
}

/** Layers whose shape is not their box, nor one with round corners. */
function isLoose(layer: SceneNode): boolean {
  return layer.type === 'ELLIPSE' ? roundOf(layer) === null : !('topLeftRadius' in layer);
}

interface Unit {
  /** The group made by Extrude, when there is one. */
  group: GroupNode | null;
  layer: SceneNode;
}

function extrudeGroup(node: SceneNode): GroupNode | null {
  if (node.type === 'GROUP' && node.getPluginData(GROUP) !== '') return node;
  const parent = node.parent;
  if (parent && parent.type === 'GROUP' && parent.getPluginData(GROUP) !== '') return parent;
  return null;
}

/** The selection as units of work. Selecting an extruded group, its layer or one of its faces all mean the same unit. */
function units(): Unit[] {
  const out: Unit[] = [];
  const seen: Record<string, boolean> = {};
  for (const node of figma.currentPage.selection) {
    const group = extrudeGroup(node);
    const key = group ? group.id : node.id;
    if (seen[key]) continue;
    seen[key] = true;
    if (!group) {
      out.push({ group: null, layer: node });
      continue;
    }
    const layer = group.children.filter((c) => c.getPluginData(FACE) === '')[0];
    if (layer) out.push({ group, layer });
  }
  return out;
}

/** Why a layer cannot take a free transform, or null when it can. */
function blocker(unit: Unit): 'autoLayout' | 'instance' | null {
  const outer: SceneNode = unit.group || unit.layer;
  if (insideInstance(outer)) return 'instance';
  const parent = outer.parent;
  const absolute = 'layoutPositioning' in outer && outer.layoutPositioning === 'ABSOLUTE';
  if (parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE' && !absolute) return 'autoLayout';
  return null;
}

/** Take an extruded group apart: the layer moves back to where the group was and the side faces are removed. */
function dissolve(group: GroupNode): void {
  const parent = group.parent;
  if (!parent) return;
  const index = parent.children.indexOf(group);
  const kids = group.children.slice();
  for (const child of kids) if (child.getPluginData(FACE) === '') parent.insertChild(Math.max(0, index), child);
  // The group removes itself once its last child is gone.
  for (const child of kids) if (child.getPluginData(FACE) !== '' && !child.removed) child.remove();
  if (!group.removed) group.remove();
}

function originalOf(layer: SceneNode): Affine | null {
  try {
    const data = JSON.parse(layer.getPluginData(ISO)) as { t: Affine };
    return data && data.t && data.t.length === 2 ? data.t : null;
  } catch (_err) {
    return null;
  }
}

function project(layer: SceneNode, p: IsoParams): void {
  const current = layer.relativeTransform as Affine;
  const original = originalOf(layer) || current;
  const parent = layer.parent;
  if (p.keepCopy && parent) {
    const copy = layer.clone();
    parent.insertChild(parent.children.indexOf(layer), copy);
    copy.relativeTransform = original;
    copy.setPluginData(ISO, '');
    copy.name = `${layer.name} (flat)`;
  }
  // Shear about the middle of the layer, so it stays where it is on the canvas.
  const middle = affineCentre(current, layer.width, layer.height);
  layer.relativeTransform = aboutCentre(planeMatrix(p.plane, p.angle), layer.width, layer.height, middle);
  layer.setPluginData(ISO, JSON.stringify({ t: original, plane: p.plane, angle: p.angle }));
}

function extrude(layer: SceneNode, p: IsoParams): GroupNode | null {
  const parent = layer.parent;
  if (!parent) return null;
  const index = parent.children.indexOf(layer);
  const t = layer.relativeTransform;
  const base = ('fills' in layer ? firstSolid(layer.fills) : null) || { r: PLAIN.r, g: PLAIN.g, b: PLAIN.b, a: 1 };
  const chosen = p.sides ? hexToRgb(p.sides) : null;
  const nodes: SceneNode[] = [];
  const depth = Math.max(0.01, p.depth);
  const round = roundOf(layer);
  if (round) {
    const sides = roundSides(p.plane, layer.width, layer.height, round, depth, p.angle);
    // Drawn together, away from the edges of the drawing, which are of no use here.
    const xs = sides.reduce<number[]>((all, s) => all.concat(s.hull.map((q) => q.x)), []);
    const ys = sides.reduce<number[]>((all, s) => all.concat(s.hull.map((q) => q.y)), []);
    const [x0, y0] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
    const [w, h] = [Math.ceil(Math.max(...xs)) - x0, Math.ceil(Math.max(...ys)) - y0];
    const drawing = svgFrame(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}">${sides.map((s) => `<path d="${s.d}" fill="#000000"/>`).join('')}</svg>`);
    drawing.children.slice().forEach((node, i) => {
      const at = { x: node.x, y: node.y };
      parent.appendChild(node);
      node.name = sides[i].name;
      node.x = t[0][2] + x0 + at.x;
      node.y = t[1][2] + y0 + at.y;
      if ('fills' in node) node.fills = [solidPaint(sideColour(sides[i], base, chosen), chosen ? 1 : base.a)];
      node.setPluginData(FACE, '1');
      nodes.push(node);
    });
    drawing.remove();
  }
  for (const face of round ? [] : extrudeFaces(p.plane, layer.width, layer.height, depth, p.angle)) {
    const rect = figma.createRectangle();
    parent.appendChild(rect);
    rect.name = face.name;
    rect.resize(Math.max(0.01, face.w), Math.max(0.01, face.h));
    rect.relativeTransform = [
      [face.matrix[0][0], face.matrix[0][1], t[0][2] + face.origin.x],
      [face.matrix[1][0], face.matrix[1][1], t[1][2] + face.origin.y],
    ];
    rect.fills = [solidPaint(sideColour(face, base, chosen), chosen ? 1 : base.a)];
    rect.setPluginData(FACE, '1');
    nodes.push(rect);
  }
  nodes.push(layer);
  const group = figma.group(nodes, parent, index);
  // Figma keeps the order the layers already had, which puts the faces on top. The layer belongs above them.
  group.appendChild(layer);
  group.name = `${layer.name} (extruded)`;
  group.setPluginData(GROUP, '1');
  return group;
}

/** The most layers offered for the faces of a box, and shown in the preview. */
const MOST_LAYERS = 6;

/** A flat copy of a layer that covers one face of a box. It gets a frame of its own when something has to be cut off or shaded. */
function coverFace(source: SceneNode, w: number, h: number, name: string, shadow: number): SceneNode {
  const copy = copyOf(source);
  if (!copy) throw new Error(`${source.name} cannot be placed on a face. Select a frame, a shape or an image.`);
  copy.setPluginData(ISO, '');
  // Round corners would leave holes where the faces of the box meet.
  if (copy.type !== 'ELLIPSE' && roundOf(copy)) (copy as SceneNode as FrameNode).cornerRadius = 0;
  const fit = cover({ w: copy.width, h: copy.height }, { w, h });
  const exact = fit.cropped < 0.002;
  if (exact && shadow === 0) {
    figma.currentPage.appendChild(copy);
    copy.rescale(Math.max(0.01, fit.scale));
    copy.name = name;
    return copy;
  }
  const frame = figma.createFrame();
  frame.name = name;
  frame.resize(Math.max(0.01, w), Math.max(0.01, h));
  frame.fills = [];
  frame.clipsContent = true;
  frame.appendChild(copy);
  copy.rescale(Math.max(0.01, fit.scale));
  // A layer that was turned or sheared lies flat on its face.
  copy.relativeTransform = [
    [1, 0, fit.x],
    [0, 1, fit.y],
  ];
  if (shadow > 0) {
    const rect = figma.createRectangle();
    rect.name = 'Shadow';
    rect.resize(Math.max(0.01, w), Math.max(0.01, h));
    rect.fills = [paint('#000000', shadow)];
    frame.appendChild(rect);
  }
  return frame;
}

export const isometricHandlers = {
  /** The first selected layers as pictures, for the preview and to choose the faces of a box from. */
  'isometric.layers': async (p: { most: number }): Promise<IsoLayer[]> => {
    const out: IsoLayer[] = [];
    for (const { layer } of units().slice(0, Math.min(MOST_LAYERS, p.most))) {
      const fill = 'fills' in layer ? firstSolid(layer.fills) : null;
      let bytes: Uint8Array | null = null;
      const lean = leaning(layer);
      if (layer.getPluginData(ISO) === '' && layer.width > 0 && layer.height > 0) {
        const seen = lean ? spread(lean, layer.width, layer.height) : { w: layer.width, h: layer.height };
        const constraint = seen.w >= seen.h ? ({ type: 'WIDTH', value: 320 } as const) : ({ type: 'HEIGHT', value: 320 } as const);
        try {
          bytes = await layer.exportAsync({ format: 'PNG', constraint, useAbsoluteBounds: true });
        } catch (_err) {
          // Nothing visible to draw. The panel shows its colour instead.
        }
      }
      out.push({ id: layer.id, name: layer.name, w: layer.width, h: layer.height, fill: fill ? rgbToHex(fill) : null, bytes, lean: bytes ? lean : null, round: roundOf(layer) });
    }
    return out;
  },

  /** Three layers on the top, left and right of a box. It is built from copies, so the layers themselves stay as they are. */
  'isometric.box': async (p: { faces: string[]; box: Box; angle: number; shadow: boolean }): Promise<{ faces: number }> => {
    const made: SceneNode[] = [];
    try {
      const faces = boxFaces(p.box, p.angle);
      for (let i = 0; i < faces.length; i++) {
        const face = faces[i];
        const source = await figma.getNodeByIdAsync(p.faces[i]);
        if (!source || source.removed || source.type === 'PAGE' || source.type === 'DOCUMENT') throw new Error('One of the layers is gone. Select them again.');
        const node = coverFace(source as SceneNode, face.w, face.h, face.name, p.shadow ? SHADOW[face.name] : 0) as SceneNode & LayoutMixin;
        made.push(node);
        node.relativeTransform = [
          [face.matrix[0][0], face.matrix[0][1], face.origin.x],
          [face.matrix[1][0], face.matrix[1][1], face.origin.y],
        ];
      }
    } catch (err) {
      for (const node of made) if (!node.removed) node.remove();
      throw err;
    }
    const group = figma.group(made, figma.currentPage);
    group.name = 'Isometric box';
    finish(group);
    return { faces: made.length };
  },

  /** An isometric grid as one vector in a frame, to draw on. */
  'isometric.grid': (p: { svg: string; locked: boolean }): { locked: boolean } => {
    const frame = svgFrame(p.svg);
    frame.name = 'Isometric grid';
    frame.fills = [];
    frame.clipsContent = true;
    for (const child of frame.children) child.name = 'Lines';
    frame.locked = p.locked;
    finish(frame);
    return { locked: p.locked };
  },

  /** What the selection holds, so the panel can explain a problem before anything is tried. */
  'isometric.inspect': (): IsoInspect => {
    const out = { count: 0, projected: 0, autoLayout: 0, instance: 0, loose: 0 };
    for (const unit of units()) {
      out.count++;
      if (unit.group || unit.layer.getPluginData(ISO) !== '') out.projected++;
      const why = blocker(unit);
      if (why) out[why]++;
      else if (isLoose(unit.layer)) out.loose++;
    }
    return out;
  },

  /** Project the selected layers onto a plane, and extrude them when asked. */
  'isometric.apply': (p: IsoParams): IsoResult => {
    const list = units();
    if (list.length === 0) throw new Error('Select one or more layers to project.');
    const out: IsoResult = { applied: 0, extruded: 0, autoLayout: 0, instance: 0, failed: 0, reason: '' };
    const selection: SceneNode[] = [];
    for (const unit of list) {
      const why = blocker(unit);
      if (why) {
        out[why]++;
        continue;
      }
      try {
        // An extruded layer starts over: its old faces belong to the old plane.
        if (unit.group) dissolve(unit.group);
        project(unit.layer, p);
        out.applied++;
        const group = p.extrude ? extrude(unit.layer, p) : null;
        if (group) out.extruded++;
        selection.push(group || unit.layer);
      } catch (err) {
        out.failed++;
        if (!out.reason) out.reason = err instanceof Error ? err.message : String(err);
      }
    }
    if (selection.length > 0) {
      figma.currentPage.selection = selection;
      figma.commitUndo();
    }
    return out;
  },

  /** Give the selected layers their original transform back and remove any side faces. */
  'isometric.reset': (): { restored: number; untouched: number } => {
    const list = units();
    if (list.length === 0) throw new Error('Select the layers to reset.');
    let restored = 0;
    let untouched = 0;
    const selection: SceneNode[] = [];
    for (const unit of list) {
      const original = originalOf(unit.layer);
      if (!unit.group && !original) {
        untouched++;
        selection.push(unit.layer);
        continue;
      }
      if (unit.group) dissolve(unit.group);
      if (original) unit.layer.relativeTransform = original;
      unit.layer.setPluginData(ISO, '');
      restored++;
      selection.push(unit.layer);
    }
    if (restored > 0) {
      figma.currentPage.selection = selection;
      figma.commitUndo();
    }
    return { restored, untouched };
  },
};
