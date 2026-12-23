// Turns a layer into an instance of a component and gives it back everything an instance can keep.
// Sandbox only. The rules for what can be kept are in lib/carry.
import { pause } from '@ofp/sandbox';
import { growOf, type Detail } from './lib/carry';
import { align, type Alignment, type Shape } from './lib/match';

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === 'symbol' ? 'mixed' : JSON.stringify(value) || '');
const same = (a: unknown, b: unknown): boolean => text(a) === text(b);
const BOXES: Record<string, boolean> = { FRAME: true, GROUP: true };

export const isBox = (node: BaseNode): node is FrameNode | GroupNode => BOXES[node.type] === true;
const holds = (node: BaseNode): node is SceneNode & ChildrenMixin => 'children' in node;
const lays = (node: BaseNode | null): boolean => !!node && 'layoutMode' in node && node.layoutMode !== 'NONE';

/** Where a layer sits inside its parent, and its turn. What is in a group counts from the group, although Figma counts from its frame. */
function placeOf(node: SceneNode, root: boolean): { x: number; y: number; turn: number } {
  if (root) return { x: 0, y: 0, turn: 0 };
  const turn = 'rotation' in node ? node.rotation : 0;
  const parent = node.parent;
  if (!parent || (parent.type !== 'GROUP' && parent.type !== 'BOOLEAN_OPERATION')) return { x: node.x, y: node.y, turn };
  const [[a, c, e], [b, d, f]] = parent.relativeTransform;
  const det = a * d - b * c || 1;
  const dx = node.x - e;
  const dy = node.y - f;
  return { x: (d * dx - c * dy) / det, y: (a * dy - b * dx) / det, turn: turn - parent.rotation };
}

/** The tree with types, names, places and sizes. Instances stay closed. Cheap enough for a whole page. */
export function readShape(node: SceneNode, root = true): Shape {
  const kids = holds(node) && node.type !== 'INSTANCE' ? node.children.map((kid) => readShape(kid, false)) : [];
  const { x, y } = placeOf(node, root);
  return { id: node.id, name: node.name, type: node.type, x, y, w: node.width, h: node.height, kids };
}

const TYPE_FIELDS = ['fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration', 'textStyleId'] as const;
/** Auto layout settings an instance may have of its own. Its direction is not one of them. */
const LAYOUT = ['layoutWrap', 'primaryAxisAlignItems', 'counterAxisAlignItems', 'counterAxisAlignContent', 'itemSpacing', 'counterAxisSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'gridRowGap', 'gridColumnGap', 'itemReverseZIndex', 'strokesIncludedInLayout'];
const PINS: Record<string, Detail['pinX']> = { MIN: 'MIN', CENTER: 'CENTER', MAX: 'MAX', STRETCH: 'STRETCH', SCALE: 'SCALE' };

/** Everything that decides how a layer looks, instances opened. `nodes` collects the layers by id. */
export async function readDetail(node: SceneNode, nodes: Map<string, SceneNode>, root = true): Promise<Detail> {
  nodes.set(node.id, node);
  const kids: Detail[] = [];
  if (holds(node)) for (const kid of node.children) kids.push(await readDetail(kid, nodes, false));
  const fills = 'fills' in node ? node.fills : [];
  const mode = 'layoutMode' in node ? node.layoutMode : 'NONE';
  const flow = mode === 'NONE' ? '' : text(LAYOUT.map((field) => (node as unknown as Loose)[field]));
  const flowing = lays(node.parent) && !('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE');
  let freeW = false;
  let freeH = false;
  if (node.type === 'TEXT') {
    freeW = node.textAutoResize === 'WIDTH_AND_HEIGHT';
    freeH = freeW || node.textAutoResize === 'HEIGHT';
  }
  if ('layoutSizingHorizontal' in node && (flow !== '' || flowing)) {
    freeW = freeW || node.layoutSizingHorizontal !== 'FIXED';
    freeH = freeH || node.layoutSizingVertical !== 'FIXED';
  }
  // A group is as big as what it holds.
  if (node.type === 'GROUP' && !root) {
    freeW = true;
    freeH = true;
  }
  const constraints = 'constraints' in node ? node.constraints : { horizontal: 'MIN', vertical: 'MIN' };
  const pinX = PINS[constraints.horizontal] || 'MIN';
  const pinY = PINS[constraints.vertical] || 'MIN';
  // Text grows away from the side it is aligned to, a hugging frame away from the side it is pinned to.
  let growX = 0;
  let growY = 0;
  if (node.type === 'TEXT') {
    growX = node.textAlignHorizontal === 'RIGHT' ? 1 : node.textAlignHorizontal === 'CENTER' ? 0.5 : 0;
    growY = node.textAlignVertical === 'BOTTOM' ? 1 : node.textAlignVertical === 'CENTER' ? 0.5 : 0;
  } else if (node.type !== 'GROUP') {
    growX = growOf(pinX);
    growY = growOf(pinY);
  }
  let main = '';
  if (node.type === 'INSTANCE') {
    const component = await node.getMainComponentAsync();
    main = component ? component.id : 'missing';
  }
  const { x, y, turn } = placeOf(node, root);
  let look = '';
  if (node.type === 'TEXT') look = TYPE_FIELDS.map((field) => (node[field] === figma.mixed ? text(node.getStyledTextSegments([field])) : text(node[field]))).join();
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    x,
    y,
    w: node.width,
    h: node.height,
    kids,
    visible: node.visible,
    fill: fills === figma.mixed ? (node.type === 'TEXT' ? text(node.getStyledTextSegments(['fills'])) : 'mixed') : text(fills),
    stroke: 'strokes' in node && node.strokes.length > 0 ? text([node.strokes, node.strokeWeight]) : '',
    effect: 'effects' in node ? text(node.effects) : '',
    corner: 'cornerRadius' in node ? (node.cornerRadius === figma.mixed && 'topLeftRadius' in node ? text([node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius]) : text(node.cornerRadius)) : '',
    opacity: 'opacity' in node ? node.opacity : 1,
    image: fills !== figma.mixed && fills.some((paint) => paint.type === 'IMAGE' || paint.type === 'VIDEO'),
    text: node.type === 'TEXT' ? node.characters : null,
    type_: look,
    main,
    mode,
    flow,
    flowing,
    freeW,
    freeH,
    growX,
    growY,
    pinX,
    pinY,
    mask: 'isMask' in node && node.isMask,
    rotation: turn,
  };
}

/** Load every font in a layer. Throws with the font's name when one is missing, because its text could not be set. */
export async function loadFontsIn(node: SceneNode, done: Set<string>): Promise<void> {
  const texts: TextNode[] = node.type === 'TEXT' ? [node] : 'findAllWithCriteria' in node ? node.findAllWithCriteria({ types: ['TEXT'] }) : [];
  for (const layer of texts) {
    if (layer.characters.length === 0) continue;
    for (const font of layer.getRangeAllFontNames(0, layer.characters.length)) {
      const key = `${font.family}\n${font.style}`;
      if (done.has(key)) continue;
      try {
        await figma.loadFontAsync(font);
      } catch (_err) {
        throw new Error(`${font.family} ${font.style} is missing`);
      }
      done.add(key);
    }
  }
}

/** Settings an instance may have of its own, copied one by one where they differ. */
const PLAIN = ['visible', 'opacity', 'blendMode', 'strokeWeight', 'strokeAlign', 'strokeCap', 'strokeJoin', 'dashPattern', 'cornerSmoothing', 'clipsContent', 'exportSettings', 'textAlignHorizontal', 'textAlignVertical', 'textTruncation', 'maxLines', 'paragraphSpacing', 'paragraphIndent', 'leadingTrim'];
const CORNERS = ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius'];
const SIDES = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
const RANGES: ReadonlyArray<[string, string]> = [
  ['fontName', 'setRangeFontName'],
  ['fontSize', 'setRangeFontSize'],
  ['lineHeight', 'setRangeLineHeight'],
  ['letterSpacing', 'setRangeLetterSpacing'],
  ['textCase', 'setRangeTextCase'],
  ['textDecoration', 'setRangeTextDecoration'],
  ['listOptions', 'setRangeListOptions'],
  ['indentation', 'setRangeIndentation'],
  ['hyperlink', 'setRangeHyperlink'],
];

/**
 * Give `to` the look of `from`. Returns how many settings Figma refused.
 * With `shared`, what a component property decides stays: in a set that would change the other variants too.
 */
async function dress(to: SceneNode, from: SceneNode, shared = false): Promise<number> {
  let refused = 0;
  const kept = (shared && to.componentPropertyReferences) || {};
  const target = to as unknown as Loose;
  const source = from as unknown as Loose;
  const attempt = async (work: () => unknown): Promise<void> => {
    try {
      await work();
    } catch (_err) {
      refused++;
    }
  };
  const copy = async (field: string): Promise<void> => {
    if (field in target && field in source && typeof source[field] !== 'symbol' && source[field] !== undefined && !same(target[field], source[field])) {
      await attempt(() => {
        target[field] = source[field];
      });
    }
  };

  if (to.type === 'INSTANCE' && from.type === 'INSTANCE') {
    const wanted = await from.getMainComponentAsync();
    const now = await to.getMainComponentAsync();
    if (wanted && now && wanted.id !== now.id && !kept.mainComponent) await attempt(() => to.swapComponent(wanted));
    const values: Record<string, string | boolean> = {};
    const have = to.componentProperties;
    const want = from.componentProperties;
    for (const name of Object.keys(want)) if (want[name].type !== 'VARIANT' && have[name] && !same(have[name].value, want[name].value)) values[name] = want[name].value as string | boolean;
    if (Object.keys(values).length > 0) await attempt(() => to.setProperties(values));
  }

  if (to.type === 'TEXT' && from.type === 'TEXT') {
    if (to.characters !== from.characters && !kept.characters) await attempt(() => void (to.characters = from.characters));
    const length = to.characters.length;
    // Text that stays what it is takes over a style only when the other one has it from start to end.
    const runs = <T extends { start: number; end: number }>(all: T[]): T[] => (to.characters === from.characters ? all : all.length === 1 ? [{ ...all[0], start: 0, end: length }] : []);
    if (length > 0) {
      const named = runs(from.getStyledTextSegments(['textStyleId']));
      if (!same(to.getStyledTextSegments(['textStyleId']), named)) {
        for (const s of named) await attempt(() => to.setRangeTextStyleIdAsync(s.start, s.end, s.textStyleId));
      }
      for (const [field, setter] of RANGES) {
        const key = field as 'fontSize';
        const wanted = runs(from.getStyledTextSegments([key]));
        if (same(to.getStyledTextSegments([key]), wanted)) continue;
        for (const s of wanted) await attempt(() => (target[setter] as (a: number, b: number, v: unknown) => void).call(to, s.start, s.end, s[key]));
      }
      const paints = runs(from.getStyledTextSegments(['fills', 'fillStyleId']));
      if (!same(to.getStyledTextSegments(['fills', 'fillStyleId']), paints)) {
        for (const s of paints) await attempt(() => (s.fillStyleId ? to.setRangeFillStyleIdAsync(s.start, s.end, s.fillStyleId) : to.setRangeFills(s.start, s.end, s.fills)));
      }
    }
  } else if ('fills' in to && 'fills' in from && from.fills !== figma.mixed && (!same(to.fills, from.fills) || !same(target.fillStyleId, source.fillStyleId))) {
    const style = source.fillStyleId;
    await attempt(() => (typeof style === 'string' && style !== '' ? (to as GeometryMixin).setFillStyleIdAsync(style) : void ((to as GeometryMixin).fills = (from as GeometryMixin).fills)));
  }
  if ('strokes' in to && 'strokes' in from && (!same(to.strokes, from.strokes) || !same(target.strokeStyleId, source.strokeStyleId))) {
    await attempt(() => (from.strokeStyleId ? to.setStrokeStyleIdAsync(from.strokeStyleId) : void (to.strokes = from.strokes)));
  }
  if ('effects' in to && 'effects' in from && (!same(to.effects, from.effects) || !same(target.effectStyleId, source.effectStyleId))) {
    await attempt(() => (from.effectStyleId ? to.setEffectStyleIdAsync(from.effectStyleId) : void (to.effects = from.effects)));
  }
  for (const field of PLAIN) if (field !== 'visible' || !kept.visible) await copy(field);
  if (source.cornerRadius === figma.mixed) for (const field of CORNERS) await copy(field);
  else await copy('cornerRadius');
  if (source.strokeWeight === figma.mixed) for (const field of SIDES) await copy(field);
  if (lays(to) && target.layoutMode === source.layoutMode) for (const field of LAYOUT) if (source.layoutWrap === 'WRAP' || field.indexOf('counterAxis') !== 0 || field === 'counterAxisAlignItems') await copy(field);
  if ('reactions' in to && 'reactions' in from && !same(to.reactions, from.reactions)) await attempt(() => to.setReactionsAsync(from.reactions.slice()));

  // Numbers, visibility and the like that a variable decides.
  const bound = (from.boundVariables || {}) as Record<string, unknown>;
  const now = (to.boundVariables || {}) as Record<string, unknown>;
  for (const field of Object.keys(bound)) {
    const alias = bound[field] as { id?: string } | undefined;
    if (!alias || typeof alias.id !== 'string' || same(alias, now[field])) continue;
    const variable = await figma.variables.getVariableByIdAsync(alias.id);
    if (variable && 'setBoundVariable' in to) await attempt(() => to.setBoundVariable(field as VariableBindableNodeField, variable));
  }
  return refused;
}

/**
 * Let a layer inside an instance fill or hug like the one it stands for. Returns how many times Figma refused.
 * A fixed size of its own is not possible there: Figma ignores it without an error.
 */
function fit(to: SceneNode, from: SceneNode): number {
  let refused = 0;
  const target = to as unknown as Loose;
  const source = from as unknown as Loose;
  if (to.type === 'TEXT' && from.type === 'TEXT' && to.textAutoResize !== from.textAutoResize && from.textAutoResize !== 'NONE') {
    try {
      to.textAutoResize = from.textAutoResize;
    } catch (_err) {
      refused++;
    }
  }
  for (const side of ['layoutSizingHorizontal', 'layoutSizingVertical']) {
    if (source[side] === undefined || source[side] === 'FIXED' || target[side] === source[side]) continue;
    try {
      target[side] = source[side];
    } catch (_err) {
      refused++;
    }
  }
  return refused;
}

/** Dress a layer and everything in it. Both have the same structure, so children pair up by their place. */
export async function dressTree(to: SceneNode, from: SceneNode, shared = false): Promise<number> {
  let refused = await dress(to, from, shared);
  if (holds(to) && holds(from) && to.children.length === from.children.length) {
    for (let i = 0; i < from.children.length; i++) refused += (await dressTree(to.children[i], from.children[i], shared)) + fit(to.children[i], from.children[i]);
  }
  return refused;
}

/** Give a box the size of another one. A side that hugs its content there hugs here too, whatever that content is. */
export function sizeLike(to: SceneNode, from: SceneNode): void {
  const target = to as unknown as Loose;
  const source = from as unknown as Loose;
  const hugs = (side: string): boolean => lays(to) && source[side] === 'HUG';
  const wide = hugs('layoutSizingHorizontal');
  const tall = hugs('layoutSizingVertical');
  const w = wide ? to.width : from.width;
  const h = tall ? to.height : from.height;
  // Resizing fixes both sides, so hugging is set again after it.
  if ('resize' in to && (Math.abs(to.width - w) > 0.01 || Math.abs(to.height - h) > 0.01)) to.resize(w, h);
  if (wide && target.layoutSizingHorizontal !== 'HUG') target.layoutSizingHorizontal = 'HUG';
  if (tall && target.layoutSizingVertical !== 'HUG') target.layoutSizingVertical = 'HUG';
}

/** The layer at a path of child indexes. */
export function layerAt(root: SceneNode, path: ReadonlyArray<number>): SceneNode | null {
  let node: SceneNode = root;
  for (const i of path) {
    const kid: SceneNode | undefined = holds(node) ? node.children[i] : undefined;
    if (!kid) return null;
    node = kid;
  }
  return node;
}

/** Every layer of a tree by its path. Asking Figma for the children of the same layers again and again is slow. */
function layersIn(root: SceneNode): Map<string, SceneNode> {
  const out = new Map<string, SceneNode>();
  const visit = (node: SceneNode, path: string): void => {
    out.set(path, node);
    if (holds(node)) node.children.forEach((kid, i) => visit(kid, path === '' ? String(i) : `${path}.${i}`));
  };
  visit(root, '');
  return out;
}

/** A component property and the layer it drives. */
export interface PropertyAt {
  path: number[];
  kind: 'text' | 'toggle';
  /** The full name with its id, as Figma returns it. */
  property: string;
}

const LIMITS = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'];

/** Where a layer sits in its parent, and how its size comes about. */
export interface Spot {
  /** Placed by the auto layout around it. */
  flow: boolean;
  place: Loose;
  /** FIXED, HUG or FILL. */
  across: string;
  down: string;
  w: number;
  h: number;
  limits: Loose;
}

export function spotOf(node: SceneNode): Spot {
  const source = node as unknown as Loose;
  const inFlow = lays(node.parent);
  const flow = inFlow && source.layoutPositioning !== 'ABSOLUTE';
  const place: Loose = {};
  const fields = (inFlow ? ['layoutPositioning'] : []).concat(flow ? ['layoutAlign', 'layoutGrow'] : ['constraints', 'relativeTransform']);
  for (const field of fields) if (field in source) place[field] = source[field];
  const sizing = (side: string): string => (side in source && (lays(node) || inFlow) ? String(source[side]) : 'FIXED');
  const limits: Loose = {};
  for (const limit of LIMITS) limits[limit] = limit in source ? source[limit] : null;
  return { flow, place, across: sizing('layoutSizingHorizontal'), down: sizing('layoutSizingVertical'), w: node.width, h: node.height, limits };
}

/** Give a layer a place in the parent it is in now. */
function takePlace(to: SceneNode, spot: Spot): void {
  for (const field of Object.keys(spot.place)) (to as unknown as Loose)[field] = spot.place[field];
}

/** Give a component or an instance a size. Sides that hug or fill do so again. */
function takeSize(to: InstanceNode | ComponentNode, spot: Spot): void {
  const target = to as unknown as Loose;
  if (lays(to) || lays(to.parent)) {
    // Limits first, so none of the main component's stops the size below.
    for (const limit of LIMITS) if (limit in to && target[limit] !== spot.limits[limit]) target[limit] = spot.limits[limit];
    if (to.layoutSizingHorizontal !== spot.across) to.layoutSizingHorizontal = spot.across as 'FIXED';
    if (to.layoutSizingVertical !== spot.down) to.layoutSizingVertical = spot.down as 'FIXED';
  }
  const wide = spot.across === 'FIXED' ? spot.w : to.width;
  const high = spot.down === 'FIXED' ? spot.h : to.height;
  if (Math.abs(to.width - wide) > 0.01 || Math.abs(to.height - high) > 0.01) to.resize(Math.max(0.01, wide), Math.max(0.01, high));
}

export interface Placed {
  instance: InstanceNode;
  /** Layers that ended up more than a pixel away from where they were, or at another size. */
  shifted: number;
  /** Settings Figma would not take as an override. */
  refused: number;
}

/**
 * Put an instance where a layer is and dress it like that layer, then remove the layer.
 * The layer is only removed once its replacement is complete. When anything fails, the instance goes instead.
 */
export async function becomeInstance(member: SceneNode, main: ComponentNode, plan: Alignment<Detail, Detail>, nodes: Map<string, SceneNode>, properties: ReadonlyArray<PropertyAt>): Promise<Placed> {
  const parent = member.parent as (BaseNode & ChildrenMixin) | null;
  if (!parent) throw new Error('This layer is gone');
  const instance = main.createInstance();
  try {
    parent.insertChild(parent.children.indexOf(member), instance);
    instance.name = member.name;
    const spot = spotOf(member);
    takeSize(instance, spot);
    let refused = 0;

    // Properties first: a layer they drive then already has the right text or visibility.
    const values: Record<string, string | boolean> = {};
    for (const property of properties) {
      const key = property.path.join('.');
      const pair = plan.pairs.filter((p) => p.path.join('.') === key)[0];
      const layer = pair ? nodes.get(pair.b.id) : undefined;
      if (property.kind === 'toggle') values[property.property] = !!layer && layer.visible;
      else if (layer && layer.type === 'TEXT') values[property.property] = layer.characters;
    }
    if (Object.keys(values).length > 0) {
      try {
        instance.setProperties(values);
      } catch (_err) {
        refused++;
      }
    }

    // What is inside a nested instance follows from that instance, so it is dressed together with it.
    const nested = new Set<string>();
    const layers = layersIn(instance);
    for (const { a, b, path } of plan.pairs) {
      const key = path.join('.');
      if (path.some((_step, i) => i > 0 && nested.has(path.slice(0, i).join('.')))) continue;
      const to = layers.get(key);
      const from = nodes.get(b.id);
      if (!to || !from) continue;
      if (path.length > 0 && a.type === 'INSTANCE') {
        nested.add(key);
        refused += await dressTree(to, from);
      } else refused += await dress(to, from);
      if (path.length > 0) refused += fit(to, from);
    }
    for (const { path } of plan.missing) {
      const layer = layers.get(path.join('.'));
      if (layer && layer.visible) layer.visible = false;
    }
    takePlace(instance, spot);

    let shifted = 0;
    const at = member.absoluteBoundingBox;
    const now = instance.absoluteBoundingBox;
    // Read again: a nested instance may have been swapped.
    const placed = layersIn(instance);
    for (const { b, path } of plan.pairs) {
      const to = placed.get(path.join('.'));
      const from = nodes.get(b.id);
      const x = from && 'absoluteBoundingBox' in from ? from.absoluteBoundingBox : null;
      const y = to && 'absoluteBoundingBox' in to ? to.absoluteBoundingBox : null;
      if (!at || !now || !x || !y || !from || !from.visible) continue;
      if (Math.abs(x.x - at.x - (y.x - now.x)) > 1.01 || Math.abs(x.y - at.y - (y.y - now.y)) > 1.01 || Math.abs(x.width - y.width) > 1.01 || Math.abs(x.height - y.height) > 1.01) shifted++;
    }
    if (member.locked) instance.locked = true;
    member.remove();
    return { instance, shifted, refused };
  } catch (err) {
    if (!instance.removed) instance.remove();
    throw err;
  }
}

/** Replace a layer by an instance of a component it resembles, working out the pairs on the way. `detail` saves reading the component again. */
export async function attachTo(member: SceneNode, main: ComponentNode, fonts: Set<string>, properties: ReadonlyArray<PropertyAt> = [], detail?: Detail): Promise<Placed> {
  if (!detail) await loadFontsIn(main, fonts);
  await loadFontsIn(member, fonts);
  const nodes = new Map<string, SceneNode>();
  const plan = align(detail || (await readDetail(main, new Map<string, SceneNode>())), await readDetail(member, nodes));
  const placed = await becomeInstance(member, main, plan, nodes, properties);
  await pause();
  return placed;
}

/**
 * Trade the places of a main component and an instance, with their order, position and sizing.
 * The spots are read by the caller, before it changes how the two look.
 */
export function tradePlaces(a: ComponentNode, spotA: Spot, b: InstanceNode, spotB: Spot): void {
  const parentA = a.parent as BaseNode & ChildrenMixin;
  const parentB = b.parent as BaseNode & ChildrenMixin;
  // Two empty stand-ins remember the order.
  const markA = figma.createFrame();
  const markB = figma.createFrame();
  try {
    parentA.insertChild(parentA.children.indexOf(a), markA);
    parentB.insertChild(parentB.children.indexOf(b), markB);
    parentA.insertChild(parentA.children.indexOf(markA), b);
    parentB.insertChild(parentB.children.indexOf(markB), a);
  } finally {
    markA.remove();
    markB.remove();
  }
  takeSize(b, spotA);
  takePlace(b, spotA);
  takeSize(a, spotB);
  takePlace(a, spotB);
}

/**
 * Point prototype links and flow starts at the layers that took the place of others. Replacing a layer gives it a new id,
 * so links to it would otherwise go nowhere. Returns how many links were moved over.
 */
export async function relink(pages: ReadonlyArray<PageNode>, moved: ReadonlyMap<string, string>): Promise<number> {
  let done = 0;
  if (moved.size === 0) return done;
  for (const page of pages) {
    if (page.flowStartingPoints.some((flow) => moved.has(flow.nodeId))) {
      page.flowStartingPoints = page.flowStartingPoints.map((flow) => ({ nodeId: moved.get(flow.nodeId) || flow.nodeId, name: flow.name }));
      done++;
    }
    const stack: SceneNode[] = page.children.slice();
    let seen = 0;
    while (stack.length > 0) {
      const node = stack.pop() as SceneNode;
      if (++seen % 1000 === 0) await pause();
      if ('reactions' in node && node.reactions.length > 0) {
        let hits = 0;
        const next = node.reactions.map((reaction) => {
          const actions = (reaction.actions || (reaction.action ? [reaction.action] : [])).map((action) => {
            const to = action.type === 'NODE' && action.destinationId ? moved.get(action.destinationId) : undefined;
            if (to === undefined || action.type !== 'NODE') return action;
            hits++;
            return { ...action, destinationId: to };
          });
          return { trigger: reaction.trigger, actions };
        });
        if (hits > 0) {
          try {
            await node.setReactionsAsync(next);
            done += hits;
          } catch (_err) {
            // The link stays as it was. Figma shows it as a link without a target.
          }
        }
      }
      // What is inside an instance follows its main component.
      if (node.type !== 'INSTANCE' && 'children' in node) for (const kid of node.children) stack.push(kid);
    }
  }
  return done;
}
