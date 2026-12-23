// Populate, sandbox side: report what is selected and what each layer can take, then write what the panel planned.
import { emit, firstSolid, insideInstance, isVisible, loadFonts, pause } from '@ofp/sandbox';
import { hexToRgb, rgbToHex } from '@ofp/shared';
import { fieldKey, isMarked, tagsOf, toggleTag, type ScanLayer, type ScanProperty, type ScanResult, type ScanTarget, type Use } from '../lib/fields';
import { isTied, setText, showsVariable } from '../sandbox/text';

const MAX_TARGETS = 500;
const MAX_LAYERS = 5000;
/** Enough of the current text to show in the preview without sending whole articles across. */
const SAMPLE = 120;
/** Plugin data on a filled layer: which row of which source it came from. */
const ROW_KEY = 'populate.row';

/** Shapes and frames that are offered under their own name. Drawn paths need a tag, or every icon would be listed. */
const SHAPES = ['RECTANGLE', 'ELLIPSE', 'FRAME', 'COMPONENT'];
const PLAIN_SHAPES = ['RECTANGLE', 'ELLIPSE', 'POLYGON', 'STAR', 'VECTOR', 'LINE', 'BOOLEAN_OPERATION'];

export interface PopulateChange {
  id: string;
  /** Without a `use`, the new text. */
  text?: string;
  use?: Use;
  /** The hash of a picture, a hex colour, "true" or "false", or the value of the property. */
  value?: string;
  property?: string;
}

export interface PopulateApplied {
  changed: number;
  unchanged: number;
  /** Layers skipped because a font they use is not installed. */
  missingFont: number;
  /** Layers that were deleted or are no longer what they were since the scan. */
  gone: number;
  /** Layers that do not allow the change, such as a property the component no longer has. */
  refused: number;
  /** Changes that took the place of a variable, so the layer no longer follows it. Part of `changed`. */
  untied: number;
}

function sample(text: string): string {
  return text.length > SAMPLE ? `${text.slice(0, SAMPLE)}…` : text;
}

/** The properties of an instance that a column can set. Variant options come from its component set, read once per component. */
async function propertiesOf(node: InstanceNode, options: Record<string, Record<string, string[]>>): Promise<ScanProperty[]> {
  const out: ScanProperty[] = [];
  try {
    const props = node.componentProperties;
    const keys = Object.keys(props);
    let known: Record<string, string[]> | null = null;
    if (keys.some((key) => props[key].type === 'VARIANT')) {
      const main = await node.getMainComponentAsync();
      const set = main && main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null;
      if (set) {
        if (!options[set.id]) {
          options[set.id] = {};
          const defs = set.componentPropertyDefinitions;
          for (const name of Object.keys(defs)) if (defs[name].variantOptions) options[set.id][name] = defs[name].variantOptions as string[];
        }
        known = options[set.id];
      }
    }
    for (const key of keys) {
      const prop = props[key];
      if (prop.type !== 'VARIANT' && prop.type !== 'TEXT' && prop.type !== 'BOOLEAN') continue;
      const one: ScanProperty = { key, name: key.replace(/#[^#]*$/, ''), type: prop.type, value: sample(String(prop.value)) };
      if (prop.type === 'VARIANT') one.options = known && known[key] ? known[key] : [String(prop.value)];
      out.push(one);
    }
  } catch (_err) {
    // Figma throws for an instance whose component set has a conflict. Its layers can still be filled.
    return [];
  }
  return out;
}

const hasPicture = (node: SceneNode): boolean => 'fills' in node && node.fills !== figma.mixed && (node.fills as ReadonlyArray<Paint>).some((p) => p.type === 'IMAGE' && p.visible !== false);

async function describe(node: SceneNode, hidden: boolean, options: Record<string, Record<string, string[]>>): Promise<ScanLayer | null> {
  const marked = isMarked(node.name);
  if (hidden && !marked) return null;
  const out: ScanLayer = { id: node.id, name: node.name, text: '' };
  if (hidden) out.hidden = true;
  if (node.type === 'TEXT') out.text = sample(node.characters);
  else if (node.type === 'INSTANCE') {
    out.kind = 'instance';
    const properties = await propertiesOf(node, options);
    if (properties.length > 0) out.properties = properties;
  } else if ('fills' in node && (marked || SHAPES.indexOf(node.type) !== -1)) out.kind = 'shape';
  else if (marked) out.kind = 'group';
  else return null;
  if ('fills' in node) {
    const solid = firstSolid(node.fills as ReadonlyArray<Paint> | typeof figma.mixed);
    if (solid && (node.type !== 'TEXT' || marked)) out.color = rgbToHex({ r: solid.r, g: solid.g, b: solid.b });
    if (hasPicture(node)) out.picture = true;
  }
  return out;
}

/** Where a picture goes: the layer itself, or the layer inside it that already shows one, such as the photo in an avatar. */
function pictureLayer(node: SceneNode): SceneNode | null {
  if (hasPicture(node)) return node;
  if (node.type === 'INSTANCE' || node.type === 'GROUP') {
    const inner = node.findOne((n) => hasPicture(n));
    if (inner) return inner;
  }
  return 'fills' in node && node.type !== 'TEXT' ? node : null;
}

function fillsOf(node: SceneNode): Paint[] {
  if (!('fills' in node) || node.fills === figma.mixed) return [];
  return (node.fills as ReadonlyArray<Paint>).slice();
}

/** Put the picture where the old one was, or in place of the flat colour of a placeholder, and keep any overlay on top. */
function setPicture(node: SceneNode, hash: string): 'changed' | 'same' | 'refused' {
  const target = pictureLayer(node);
  if (!target) return 'refused';
  const fills = fillsOf(target);
  let at = fills.map((p) => p.type).indexOf('IMAGE');
  const old = at === -1 ? null : (fills[at] as ImagePaint);
  if (old && old.imageHash === hash && old.visible !== false) return 'same';
  // A cropped picture has a transform that only fits the old one, so the new one fills the layer.
  const paint: ImagePaint = { type: 'IMAGE', scaleMode: old && old.scaleMode !== 'CROP' ? old.scaleMode : 'FILL', imageHash: hash };
  if (at === -1) at = fills.map((p) => p.type).indexOf('SOLID');
  if (at === -1) fills.unshift(paint);
  else fills[at] = paint;
  (target as GeometryMixin & SceneNode).fills = fills;
  return 'changed';
}

function setColor(node: SceneNode, hex: string): 'changed' | 'same' | 'refused' {
  const rgb = hexToRgb(hex);
  if (!rgb || !('fills' in node)) return 'refused';
  const color = { r: rgb.r, g: rgb.g, b: rgb.b };
  // A line and an open path have no fill to colour. Their stroke is what people see.
  const strokes = 'strokes' in node ? (node.strokes as ReadonlyArray<Paint>) : [];
  const useStroke = node.fills !== figma.mixed && (node.fills as ReadonlyArray<Paint>).filter((p) => p.visible !== false).length === 0 && strokes.length > 0;
  const paints = useStroke ? strokes.slice() : fillsOf(node);
  const at = paints.map((p) => p.type).indexOf('SOLID');
  const old = at === -1 ? null : (paints[at] as SolidPaint);
  if (old && rgbToHex(old.color) === rgbToHex(color) && old.visible !== false && (rgb.a === 1 || old.opacity === rgb.a)) return 'same';
  const paint: SolidPaint = { type: 'SOLID', color, opacity: rgb.a < 1 ? rgb.a : old && old.opacity !== undefined ? old.opacity : 1 };
  if (at === -1) paints.push(paint);
  else paints[at] = paint;
  if (useStroke) (node as unknown as MinimalStrokesMixin).strokes = paints;
  else (node as unknown as MinimalFillsMixin).fills = paints;
  return 'changed';
}

/** Text properties write into text layers, so their fonts have to be there first. */
async function setProperty(node: InstanceNode, key: string, value: string): Promise<'changed' | 'same' | 'font' | 'refused'> {
  const property = node.componentProperties[key];
  if (!property) return 'refused';
  const next = property.type === 'BOOLEAN' ? value === 'true' : value;
  if (property.value === next) return 'same';
  if (property.type === 'TEXT') {
    for (const text of node.findAllWithCriteria({ types: ['TEXT'] })) {
      const uses = text.componentPropertyReferences;
      if (uses && uses.characters === key && !(await loadFonts(text))) return 'font';
    }
  }
  node.setProperties({ [key]: next });
  return 'changed';
}

/** How many variables decide what this change is about to set. */
function tiesOf(layer: SceneNode, change: PopulateChange): number {
  if (change.use === undefined || change.use === 'text') return layer.type === 'TEXT' && showsVariable(layer) ? 1 : 0;
  if (change.use === 'property') return layer.type === 'INSTANCE' && isTied(layer.componentProperties[change.property || '']) ? 1 : 0;
  const bound = (layer.boundVariables || {}) as Record<string, unknown>;
  return Object.keys(bound).reduce((sum, field) => sum + (Array.isArray(bound[field]) ? (bound[field] as unknown[]).length : 1), 0);
}

interface Place {
  /** The instance whose properties are about to change, and the way down from it to the layer. */
  root: string;
  steps: Array<{ name: string; type: string; nth: number }>;
}

const sameName = (parent: ChildrenMixin, name: string, type: string): SceneNode[] => {
  const named = parent.children.filter((c) => c.name === name);
  const typed = named.filter((c) => c.type === type);
  return typed.length > 0 ? typed : named;
};

/**
 * Where the layers sit that are filled inside an instance whose properties change as well. Another variant comes with
 * layers of its own, under other ids, so they have to be found again by name.
 */
async function placesOf(changes: ReadonlyArray<PopulateChange>): Promise<Record<string, Place>> {
  const out: Record<string, Place> = {};
  const switching: Record<string, boolean> = {};
  for (const change of changes) if (change.use === 'property') switching[change.id] = true;
  if (Object.keys(switching).length === 0) return out;
  for (let i = 0; i < changes.length; i++) {
    const { id } = changes[i];
    const node = out[id] ? null : ((await figma.getNodeByIdAsync(id)) as SceneNode | null);
    if (!node || node.removed) continue;
    const steps: Place['steps'] = [];
    for (let n = node; n.parent && n.parent.type !== 'PAGE' && n.parent.type !== 'DOCUMENT'; n = n.parent as SceneNode) {
      const parent = n.parent as SceneNode & ChildrenMixin;
      steps.unshift({ name: n.name, type: n.type, nth: sameName(parent, n.name, n.type).indexOf(n) });
      if (switching[parent.id]) out[id] = { root: parent.id, steps: steps.slice() };
    }
    if (i % 200 === 199) await pause();
  }
  return out;
}

/** The layer with this id, or the one that took its place when its instance switched to another variant. */
async function layerAt(id: string, place: Place | undefined): Promise<SceneNode | null> {
  const node = await figma.getNodeByIdAsync(id);
  if (node && !node.removed) return node.type === 'PAGE' || node.type === 'DOCUMENT' ? null : (node as SceneNode);
  const root = place ? await figma.getNodeByIdAsync(place.root) : null;
  if (!place || !root || root.removed || !('children' in root)) return null;
  let at: SceneNode | null = root as SceneNode;
  for (const step of place.steps) {
    const found: SceneNode[] = at && 'children' in at ? sameName(at, step.name, step.type) : [];
    at = found[Math.min(step.nth, found.length - 1)] || null;
  }
  if (at) return at;
  // The other variant is built differently. A name that is there once is still clear.
  const { name } = place.steps[place.steps.length - 1];
  const named = (root as InstanceNode).findAll((n) => n.name === name);
  return named.length === 1 ? named[0] : null;
}

async function applyOne(change: PopulateChange, layer: SceneNode): Promise<'changed' | 'same' | 'font' | 'refused' | 'gone'> {
  const value = change.value || '';
  if (change.use === undefined || change.use === 'text') return layer.type === 'TEXT' ? setText(layer, change.text || '') : 'gone';
  if (change.use === 'property') return layer.type === 'INSTANCE' ? setProperty(layer, change.property || '', value) : 'gone';
  if (change.use === 'image') return setPicture(layer, value);
  if (change.use === 'color') return setColor(layer, value);
  const visible = value === 'true';
  if (layer.visible === visible) return 'same';
  layer.visible = visible;
  return 'changed';
}

function readRow(node: BaseNode): { source: string; row: string } | null {
  const data = node.getPluginData(ROW_KEY);
  if (data === '') return null;
  try {
    const parsed = JSON.parse(data) as { source?: string; row?: string };
    return typeof parsed.source === 'string' && typeof parsed.row === 'string' ? { source: parsed.source, row: parsed.row } : null;
  } catch (_err) {
    return null;
  }
}

/** Layers on this page that were filled from this source. */
function filledFrom(source: string): SceneNode[] {
  return figma.currentPage.findAllWithCriteria({ pluginData: { keys: [ROW_KEY] } }).filter((node) => {
    const at = readRow(node);
    return at !== null && at.source === source;
  });
}

export const populateHandlers = {
  /** Each selected layer with what can be filled inside it. A selected text layer or shape is its own target. */
  'populate.scan': async (): Promise<ScanResult> => {
    const selection = figma.currentPage.selection;
    const result: ScanResult = { targets: [], hidden: 0, truncated: selection.length > MAX_TARGETS };
    const options: Record<string, Record<string, string[]>> = {};
    let layers = 0;
    let seen = 0;
    for (const root of selection.slice(0, MAX_TARGETS)) {
      const at = root.absoluteTransform;
      const target: ScanTarget = {
        id: root.id,
        name: root.name,
        x: Math.round(at[0][2]),
        y: Math.round(at[1][2]),
        direct: root.type === 'TEXT' || PLAIN_SHAPES.indexOf(root.type) !== -1 || ('children' in root && root.children.length === 0 && 'fills' in root),
        layers: [],
      };
      const from = readRow(root);
      if (from) {
        target.row = from.row;
        target.source = from.source;
      }
      const above = root.parent && root.parent.type !== 'PAGE' && root.parent.type !== 'DOCUMENT' ? isVisible(root.parent as SceneNode) : true;
      const stack: Array<{ node: SceneNode; visible: boolean }> = [{ node: root, visible: above }];
      while (stack.length > 0) {
        const visit = stack.pop() as { node: SceneNode; visible: boolean };
        const { node } = visit;
        const visible = visit.visible && node.visible;
        if (layers + target.layers.length >= MAX_LAYERS) {
          result.truncated = true;
          break;
        }
        let layer = await describe(node, !visible, options);
        // A selected path is there to be filled, tag or not.
        if (!layer && target.direct && node.type !== 'TEXT' && visible) layer = { id: node.id, name: node.name, text: '', kind: 'shape' };
        if (layer) target.layers.push(layer);
        else if (node.type === 'TEXT') result.hidden++;
        if ('children' in node) for (let i = node.children.length - 1; i >= 0; i--) stack.push({ node: node.children[i], visible });
        if (++seen % 400 === 0) await pause();
      }
      layers += target.layers.length;
      result.targets.push(target);
      if (layers >= MAX_LAYERS) break;
    }
    return result;
  },

  /** Put pictures in the file. Each comes back as the hash a fill points at; one that Figma cannot read comes back empty. */
  'populate.pictures': async (p: { pictures: Array<{ name: string; bytes: Uint8Array }> }): Promise<Array<{ name: string; hash: string }>> => {
    const out: Array<{ name: string; hash: string }> = [];
    for (const picture of p.pictures) {
      let hash = '';
      try {
        hash = figma.createImage(picture.bytes).hash;
      } catch (_err) {
        hash = '';
      }
      out.push({ name: picture.name, hash });
      await pause();
    }
    return out;
  },

  /** Write the plan. `rows` says which row each selected layer took, so it can be refreshed later. */
  'populate.apply': async (p: { changes: PopulateChange[]; source?: string; rows?: Array<{ id: string; row: string }> }): Promise<PopulateApplied> => {
    const out: PopulateApplied = { changed: 0, unchanged: 0, missingFont: 0, gone: 0, refused: 0, untied: 0 };
    // Properties go first: switching a variant after its layers were filled could undo that.
    const isProperty = (c: PopulateChange) => c.use === 'property';
    const changes = p.changes.filter(isProperty).concat(p.changes.filter((c) => !isProperty(c)));
    const places = await placesOf(changes);
    for (let i = 0; i < changes.length; i++) {
      let result: 'changed' | 'same' | 'font' | 'refused' | 'gone';
      try {
        const layer = await layerAt(changes[i].id, places[changes[i].id]);
        const ties = layer ? tiesOf(layer, changes[i]) : 0;
        result = layer ? await applyOne(changes[i], layer) : 'gone';
        if (layer && result === 'changed' && tiesOf(layer, changes[i]) < ties) out.untied++;
      } catch (_err) {
        result = 'refused';
      }
      if (result === 'changed') out.changed++;
      else if (result === 'same') out.unchanged++;
      else if (result === 'font') out.missingFont++;
      else if (result === 'refused') out.refused++;
      else out.gone++;
      if (i % 50 === 49) {
        emit('populate.progress', { done: i + 1, total: changes.length });
        await pause();
      }
    }
    let kept = 0;
    for (const row of p.rows || []) {
      const node = await layerAt(row.id, places[row.id]);
      if (!node) continue;
      node.setPluginData(ROW_KEY, JSON.stringify({ source: p.source || '', row: row.row }));
      kept++;
    }
    if (out.changed > 0 || kept > 0) figma.commitUndo();
    return out;
  },

  /** Add a tag to the selected layers, or take it away when all of them have it. */
  'populate.tag': async (p: { tag: string }): Promise<{ tagged: number; removed: number; locked: number }> => {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) throw new Error('Select the layers to tag first.');
    const out = { tagged: 0, removed: 0, locked: 0 };
    const has = (node: SceneNode) => tagsOf(node.name).some((tag) => fieldKey(tag) === fieldKey(p.tag));
    const remove = selection.every(has);
    for (const node of selection) {
      if (!remove && has(node)) continue;
      try {
        const named = node.type === 'TEXT' && node.autoRename;
        node.name = toggleTag(node.name, p.tag, named);
        if (remove) out.removed++;
        else out.tagged++;
      } catch (_err) {
        out.locked++;
      }
    }
    if (out.tagged + out.removed > 0) figma.commitUndo();
    return out;
  },

  /** How many layers on this page were filled from this source before. */
  'populate.filled': async (p: { source: string }): Promise<number> => filledFrom(p.source).length,

  /** Select them, so a refresh starts from what was filled. Keeps a selection that already holds some. */
  'populate.selectFilled': async (p: { source: string }): Promise<number> => {
    const picked = figma.currentPage.selection.filter((node) => {
      const at = readRow(node);
      return at !== null && at.source === p.source;
    });
    if (picked.length > 0 && picked.length === figma.currentPage.selection.length) return picked.length;
    const nodes = filledFrom(p.source).filter((node) => !insideInstance(node));
    if (nodes.length > 0) figma.currentPage.selection = nodes.slice(0, MAX_TARGETS);
    return Math.min(nodes.length, MAX_TARGETS);
  },
};
