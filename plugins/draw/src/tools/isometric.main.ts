// Isometric, sandbox side: shears layers onto an isometric plane, adds side faces for depth, and puts things back.
import { firstSolid, insideInstance, solidPaint } from '@ofp/sandbox';
import { aboutCentre, affineCentre, extrudeFaces, planeMatrix, shade, type Affine, type Plane } from '../lib/iso';

export interface IsoParams {
  plane: Plane;
  /** Degrees between the ground axes and the horizontal: 30 for isometric. */
  angle: number;
  extrude: boolean;
  depth: number;
  keepCopy: boolean;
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
  const base = ('fills' in layer ? firstSolid(layer.fills) : null) || { r: 0.76, g: 0.78, b: 0.82, a: 1 };
  const nodes: SceneNode[] = [];
  for (const face of extrudeFaces(p.plane, layer.width, layer.height, Math.max(0.01, p.depth), p.angle)) {
    const rect = figma.createRectangle();
    parent.appendChild(rect);
    rect.name = face.name;
    rect.resize(Math.max(0.01, face.w), Math.max(0.01, face.h));
    rect.relativeTransform = [
      [face.matrix[0][0], face.matrix[0][1], t[0][2] + face.origin.x],
      [face.matrix[1][0], face.matrix[1][1], t[1][2] + face.origin.y],
    ];
    rect.fills = [solidPaint(shade(base, face.shade), base.a)];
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

export const isometricHandlers = {
  /** What the selection holds, so the panel can explain a problem before anything is tried. */
  'isometric.inspect': (): IsoInspect => {
    const out: IsoInspect = { count: 0, projected: 0, autoLayout: 0, instance: 0 };
    for (const unit of units()) {
      out.count++;
      if (unit.group || unit.layer.getPluginData(ISO) !== '') out.projected++;
      const why = blocker(unit);
      if (why) out[why]++;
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
