// Clean, sandbox side: snapshots the layer tree for the rules in lib/clean, then carries out the plan.
import { emit, insideInstance, nodePath, pause } from '@ofp/sandbox';
import { CLEAN_KINDS, NO_COUNTS, countClean, dropTwins, planClean, reportLines, roundBox, type CleanAction, type CleanCounts, type CleanKept, type CleanKind, type CleanNode, type RoundAllow } from '../lib/clean';
import { num } from '@ofp/shared';
import { sortStack, type StackBy, type StackItem } from '../lib/stack';
import { rootsFor } from '../sandbox';

export type CleanScope = 'page' | 'selection';

export interface CleanScan {
  scope: CleanScope;
  /** Layers looked at. */
  scanned: number;
  /** Instances met on the way. Their insides are never opened. */
  instances: number;
  /** Selected layers left out because they sit inside an instance. */
  insideInstance: number;
  /** How many layers each rule would touch on its own. */
  counts: CleanCounts;
  kept: CleanKept;
  /** Pictures that did not answer in time, so nobody can say whether they are broken. */
  uncheckedImages?: number;
}

/** One finding, for the list behind a rule. */
export interface CleanFinding {
  id: string;
  name: string;
  type: string;
  path: string;
  /** What is wrong with it or what it becomes, when the rule alone does not say. */
  detail: string;
}

/** A list of layers that could be in a better order. */
export interface StackRow {
  id: string;
  name: string;
  type: string;
  path: string;
  total: number;
  moved: number;
  held: number;
  /** Top of the panel first, cut after a while. */
  before: StackEntry[];
  after: StackEntry[];
}

export interface StackEntry {
  id: string;
  name: string;
  type: string;
  /** It gets another place. Everything else only makes room. */
  moves?: boolean;
}

export interface StackScan {
  rows: StackRow[];
  /** Lists that already are in order. */
  sorted: number;
  /** Frames with auto layout. Their layer order is their layout. */
  autoLayout: number;
  /** Lists where so much overlaps that sorting them was not tried. */
  tangled: number;
}

export interface CleanDone {
  done: CleanCounts;
  /** Invisible paints removed, over `done.paints` layers. */
  paints: number;
  /** Changes Figma refused. */
  failed: number;
  /** One sentence per rule that did something. */
  lines: string[];
  kept: CleanKept;
  instances: number;
  insideInstance: number;
}

interface Context {
  /** Inside a component or component set. */
  definition: boolean;
  /** Inside a boolean operation: moving or resizing a part would bend the shape. */
  artwork: boolean;
  /** The parent lays its children out itself. */
  parentAuto: boolean;
  masks: Masks;
}

/** What the masks among some siblings do. */
interface Masks {
  /** Layers a mask below them cuts out. */
  reached: Set<string>;
  /** Layers at which a mask ends: the next mask, or a layer that clips its own content. */
  ends: Set<string>;
  top: string;
}

const isMask = (node: SceneNode): boolean => 'isMask' in node && node.isMask;
const clips = (node: SceneNode): boolean => 'clipsContent' in node && node.clipsContent;
const NO_MASKS: Masks = { reached: new Set<string>(), ends: new Set<string>(), top: '' };

function masksAmong(kids: ReadonlyArray<SceneNode>): Masks {
  let at = 0;
  while (at < kids.length && !isMask(kids[at])) at++;
  if (at === kids.length) return NO_MASKS;
  const out: Masks = { reached: new Set<string>(), ends: new Set<string>(), top: kids[kids.length - 1].id };
  let active = false;
  for (; at < kids.length; at++) {
    const node = kids[at];
    const mask = isMask(node);
    if (active && (mask || clips(node))) {
      out.ends.add(node.id);
      active = false;
    } else if (active) out.reached.add(node.id);
    if (mask && node.visible) active = true;
  }
  return out;
}

interface Snapshot {
  roots: CleanNode[];
  nodes: Map<string, SceneNode>;
  instances: number;
  insideInstance: number;
  /** The page itself, when it is the scope. It has guides too. */
  page: PageNode | null;
  uncheckedImages: number;
}

const ARTWORK: Record<string, boolean> = { VECTOR: true, BOOLEAN_OPERATION: true, LINE: true, STAR: true, POLYGON: true };
const SIZABLE: Record<string, boolean> = { FRAME: true, RECTANGLE: true, ELLIPSE: true, COMPONENT: true, COMPONENT_SET: true, INSTANCE: true, TEXT: true, SECTION: true };

const draws = (paint: Paint): boolean => paint.visible !== false && (paint.opacity === undefined || paint.opacity > 0);
const lays = (node: BaseNode): boolean => 'layoutMode' in node && node.layoutMode !== 'NONE';

const TINY = 0.011;

/** Nothing to see and nothing to grab: a lone point, a layer without a size, or a text without words. */
function isStray(node: SceneNode, strokes: boolean): boolean {
  if (node.type === 'TEXT') return node.characters.trim() === '';
  if (node.type === 'SECTION' || ('children' in node && node.children.length > 0)) return false;
  const thinW = node.width <= TINY;
  const thinH = node.height <= TINY;
  if (thinW && thinH) return true;
  if (!thinW && !thinH) return false;
  // One side is zero: a line. It only counts when it has no path or no stroke to draw it with.
  if (node.type === 'VECTOR') return !strokes || node.vectorNetwork.segments.length === 0;
  return !strokes;
}

/** Whether each picture is still there, by hash. Asked once per picture and remembered while the plugin is open. */
const pictures = new Map<string, boolean>();
const PICTURE_WAIT = 4000;

async function checkPictures(hashes: ReadonlyArray<string>): Promise<number> {
  const open = hashes.filter((hash) => !pictures.has(hash));
  let unchecked = 0;
  const until = Date.now() + PICTURE_WAIT * 2;
  for (let i = 0; i < open.length; i += 12) {
    if (Date.now() > until) return unchecked + open.length - i;
    await Promise.all(
      open.slice(i, i + 12).map((hash) => {
        const image = figma.getImageByHash(hash);
        if (!image) {
          pictures.set(hash, false);
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          let answered = false;
          const answer = (ok: boolean | null) => {
            if (answered) return;
            answered = true;
            clearTimeout(timer);
            if (ok === null) unchecked++;
            else pictures.set(hash, ok);
            resolve();
          };
          const timer = setTimeout(() => answer(null), PICTURE_WAIT);
          image.getSizeAsync().then(
            () => answer(true),
            () => answer(false),
          );
        });
      }),
    );
  }
  return unchecked;
}

const broken = (paint: Paint): boolean => paint.type === 'IMAGE' && (paint.imageHash === null || pictures.get(paint.imageHash) === false);

/** The paints of a layer that can be changed: not mixed, not a style's, not an instance's. */
function ownPaints(node: SceneNode, field: 'fills' | 'strokes'): ReadonlyArray<Paint> {
  if (node.type === 'INSTANCE' || !(field in node)) return [];
  const paints = (node as GeometryMixin)[field];
  const style = field === 'fills' ? 'fillStyleId' : 'strokeStyleId';
  if (typeof paints === 'symbol' || (style in node && (node as unknown as Record<string, unknown>)[style] !== '')) return [];
  return paints as ReadonlyArray<Paint>;
}

function readNode(node: SceneNode, ctx: Context): CleanNode {
  const isInstance = node.type === 'INSTANCE';
  let inUse = false;
  let dead = 0;
  let styled = 0;

  if ('fills' in node) {
    const fills = node.fills;
    if (fills === figma.mixed) {
      inUse = true;
    } else {
      let hidden = 0;
      for (const paint of fills) {
        if (draws(paint)) inUse = true;
        else hidden++;
      }
      // An instance's paints belong to its component, and a style's paints to the style.
      if (hidden > 0 && !isInstance) {
        if ('fillStyleId' in node && node.fillStyleId !== '') styled += hidden;
        else dead += hidden;
      }
    }
  }
  if ('strokes' in node) {
    let hidden = 0;
    for (const paint of node.strokes) {
      if (draws(paint)) inUse = true;
      else hidden++;
    }
    if (hidden > 0 && !isInstance) {
      if ('strokeStyleId' in node && node.strokeStyleId !== '') styled += hidden;
      else dead += hidden;
    }
  }
  if (!inUse && 'exportSettings' in node && node.exportSettings.length > 0) inUse = true;
  if (!inUse && 'reactions' in node && node.reactions.length > 0) inUse = true;

  const artwork = ctx.artwork || ARTWORK[node.type] === true;
  const placed = ctx.parentAuto && !('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE');
  let canW = !artwork && SIZABLE[node.type] === true;
  let canH = canW;
  // Text that sizes itself would stop doing so if it were resized.
  if (node.type === 'TEXT' && node.textAutoResize !== 'NONE' && node.textAutoResize !== 'TRUNCATE') {
    canW = false;
    canH = false;
  }
  // Hug and fill would turn into fixed sizes.
  if ((canW || canH) && 'layoutSizingHorizontal' in node) {
    try {
      if (node.layoutSizingHorizontal !== 'FIXED') canW = false;
      if (node.layoutSizingVertical !== 'FIXED') canH = false;
    } catch (_err) {
      canW = false;
      canH = false;
    }
  }

  let plain = false;
  if (node.type === 'GROUP') {
    plain =
      node.opacity === 1 &&
      node.effects.length === 0 &&
      (node.blendMode === 'PASS_THROUGH' || node.blendMode === 'NORMAL') &&
      !node.locked &&
      !node.isMask &&
      node.exportSettings.length === 0 &&
      node.reactions.length === 0 &&
      !node.children.some(isMask) &&
      // On its own, a layer that clips would no longer be cut out by the mask, nor would the layers above it.
      !(ctx.masks.reached.has(node.id) && node.children.some(clips));
  }

  let twins = 0;
  let stacked = 0;
  for (const field of ['fills', 'strokes'] as const) {
    const paints = ownPaints(node, field);
    if (paints.length < 2) continue;
    const result = dropTwins(paints);
    twins += result.removed;
    stacked += result.stacked;
  }
  const strokes = 'strokes' in node && node.strokes.length > 0;

  return {
    id: node.id,
    type: node.type,
    visible: node.visible,
    locked: node.locked,
    opacity: 'opacity' in node ? node.opacity : 1,
    children: [],
    inUse,
    deadPaints: dead,
    styledPaints: styled,
    x: node.x,
    y: node.y,
    w: node.width,
    h: node.height,
    canMove: !artwork && !placed,
    canResizeW: canW,
    canResizeH: canH,
    definition: ctx.definition || node.type === 'COMPONENT' || node.type === 'COMPONENT_SET',
    inAutoLayout: placed,
    plain,
    switched: !node.visible && !!node.boundVariables && !!node.boundVariables.visible,
    mask: isMask(node),
    endsMask: ctx.masks.ends.has(node.id) && ctx.masks.top !== node.id,
    stray: !ctx.artwork && !isInstance && isStray(node, strokes),
    twinPaints: twins,
    stackedPaints: stacked,
    brokenImages: 0,
    guides: 'guides' in node && !isInstance ? node.guides.length : 0,
  };
}

/** What a root inherits from the layers above it. */
function contextOf(node: SceneNode): Context {
  const ctx: Context = { definition: false, artwork: false, parentAuto: node.parent ? lays(node.parent) : false, masks: NO_MASKS };
  let p: BaseNode | null = node.parent;
  while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
    if (p.type === 'COMPONENT' || p.type === 'COMPONENT_SET') ctx.definition = true;
    if (p.type === 'BOOLEAN_OPERATION') ctx.artwork = true;
    p = p.parent;
  }
  return ctx;
}

/** Copy the scope into plain data. Instances are recorded but never opened. */
async function snapshot(scope: CleanScope): Promise<Snapshot> {
  const snap: Snapshot = { roots: [], nodes: new Map<string, SceneNode>(), instances: 0, insideInstance: 0, page: null, uncheckedImages: 0 };
  const withPictures: Array<{ entry: CleanNode; paints: Paint[] }> = [];
  const hashes = new Set<string>();
  const stack: Array<{ node: SceneNode; parent: CleanNode | null; ctx: Context }> = [];
  const roots = rootsFor(scope);
  const siblings = new Map<string, Masks>();
  for (let i = roots.length - 1; i >= 0; i--) {
    if (scope === 'selection' && insideInstance(roots[i])) snap.insideInstance++;
    else {
      const parent = roots[i].parent as (BaseNode & ChildrenMixin) | null;
      const masks = parent ? siblings.get(parent.id) || masksAmong(parent.children) : NO_MASKS;
      if (parent) siblings.set(parent.id, masks);
      stack.push({ node: roots[i], parent: null, ctx: { ...contextOf(roots[i]), masks } });
    }
  }
  let seen = 0;
  while (stack.length > 0) {
    const item = stack.pop() as { node: SceneNode; parent: CleanNode | null; ctx: Context };
    const node = item.node;
    const entry = readNode(node, item.ctx);
    if (item.parent) item.parent.children.push(entry);
    else snap.roots.push(entry);
    snap.nodes.set(entry.id, node);
    const images = ownPaints(node, 'fills').concat(ownPaints(node, 'strokes')).filter((paint) => paint.type === 'IMAGE');
    if (images.length > 0) {
      withPictures.push({ entry, paints: images });
      for (const paint of images) if (paint.type === 'IMAGE' && paint.imageHash) hashes.add(paint.imageHash);
    }
    if (node.type === 'INSTANCE') {
      snap.instances++;
    } else if ('children' in node) {
      const kids = node.children;
      const ctx: Context = { definition: entry.definition, artwork: item.ctx.artwork || node.type === 'BOOLEAN_OPERATION', parentAuto: lays(node), masks: masksAmong(kids) };
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], parent: entry, ctx });
    }
    if (++seen % 400 === 0) {
      emit('clean.progress', { scanned: seen });
      await pause();
    }
  }
  if (hashes.size > 0) {
    snap.uncheckedImages = await checkPictures(Array.from(hashes));
    for (const { entry, paints } of withPictures) entry.brokenImages = paints.filter(broken).length;
  }
  if (scope === 'page' && figma.currentPage.guides.length > 0) {
    // The page's own guides, as a layer that has nothing but guides.
    snap.page = figma.currentPage;
    snap.roots.unshift({ ...PAGE_ENTRY, id: figma.currentPage.id, guides: figma.currentPage.guides.length });
  }
  return snap;
}

const PAGE_ENTRY: CleanNode = {
  id: '', type: 'PAGE', visible: true, locked: false, opacity: 1, children: [], inUse: true, deadPaints: 0, styledPaints: 0, x: 0, y: 0, w: 0, h: 0,
  canMove: false, canResizeW: false, canResizeH: false, definition: false, inAutoLayout: false, plain: false,
};

const KEEP_PAINTS: Record<'paints' | 'twins' | 'images', (paints: ReadonlyArray<Paint>) => Paint[]> = {
  paints: (paints) => paints.filter(draws),
  twins: (paints) => dropTwins(paints).keep,
  images: (paints) => paints.filter((paint) => !broken(paint)),
};

/** Remove the fills and strokes a rule is about. Returns how many paints went. */
function removePaints(node: SceneNode, kind: 'paints' | 'twins' | 'images'): number {
  let removed = 0;
  for (const field of ['fills', 'strokes'] as const) {
    const paints = ownPaints(node, field);
    const keep = KEEP_PAINTS[kind](paints);
    if (keep.length === paints.length) continue;
    removed += paints.length - keep.length;
    (node as GeometryMixin & { fills: ReadonlyArray<Paint> })[field] = keep;
  }
  return removed;
}

/** Where a layer is once the groups around it are on whole pixels. They go first and take it along. */
function settled(node: SceneNode, rounded: ReadonlySet<string>): { x: number; y: number } {
  const parent = node.parent;
  if (!parent || parent.type !== 'GROUP' || !rounded.has(parent.id)) return { x: node.x, y: node.y };
  const at = settled(parent, rounded);
  return { x: node.x + Math.round(at.x) - parent.x, y: node.y + Math.round(at.y) - parent.y };
}

/** What a finding becomes, in a few words. */
function describe(action: CleanAction, node: SceneNode | PageNode, rounded: ReadonlySet<string>): string {
  if (action.op === 'round' && node.type !== 'PAGE') {
    const box = { x: node.x, y: node.y, w: node.width, h: node.height };
    const at = { ...box, ...settled(node, rounded) };
    const next = { ...at, ...roundBox(at, action) };
    const side = (key: 'x' | 'y' | 'w' | 'h') => (Math.abs(next[key] - box[key]) < 0.001 ? '' : `${key.toUpperCase()} ${num(box[key], 2)} → ${num(next[key], 2)}`);
    return [side('x'), side('y'), side('w'), side('h')].filter((part) => part !== '').join(', ');
  }
  if (action.op === 'guides') return `${action.count} ${action.count === 1 ? 'guide' : 'guides'}`;
  if (action.op === 'paints' && action.count > 1) return `${action.count} paints`;
  if (action.op === 'ungroup' && 'children' in node && node.children[0]) return `holds ${node.children[0].name}`;
  return '';
}

/** Where a layer sits: the names above it. */
const parentPath = (node: SceneNode): string => (node.parent && node.parent.type !== 'PAGE' && node.parent.type !== 'DOCUMENT' ? nodePath(node.parent as SceneNode) : 'On the page');

const asSkip = (skip: ReadonlyArray<string> | undefined): Set<string> => new Set<string>(skip || []);

// ---------------------------------------------------------------------------------- the layer order

const STACK_ROWS = 40;

/** Everything a layer draws, together with its own box, so hidden layers have a place too. */
function inkOf(node: SceneNode, box: { x: number; y: number; w: number; h: number }): StackItem['ink'] {
  const drawn = 'absoluteRenderBounds' in node ? node.absoluteRenderBounds : null;
  let x0 = box.x;
  let y0 = box.y;
  let x1 = box.x + box.w;
  let y1 = box.y + box.h;
  if (drawn) {
    x0 = Math.min(x0, drawn.x);
    y0 = Math.min(y0, drawn.y);
    x1 = Math.max(x1, drawn.x + drawn.width);
    y1 = Math.max(y1, drawn.y + drawn.height);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function stackOf(parent: BaseNode & ChildrenMixin): StackItem[] {
  const masks = masksAmong(parent.children);
  return parent.children.map((node) => {
    const abs = 'absoluteBoundingBox' in node ? node.absoluteBoundingBox : null;
    const box = abs ? { x: abs.x, y: abs.y, w: abs.width, h: abs.height } : { x: node.x, y: node.y, w: node.width, h: node.height };
    return { id: node.id, name: node.name, ...box, ink: inkOf(node, box), anchors: isMask(node) || masks.ends.has(node.id) };
  });
}

type StackParent = PageNode | FrameNode | GroupNode | SectionNode | ComponentNode;
const STACKS: Record<string, boolean> = { FRAME: true, GROUP: true, SECTION: true, COMPONENT: true };

/** Every list of layers in the scope that may be sorted, the page's own first. */
async function stackParents(scope: CleanScope): Promise<{ parents: StackParent[]; autoLayout: number }> {
  const parents: StackParent[] = scope === 'page' ? [figma.currentPage] : [];
  let autoLayout = 0;
  let seen = 0;
  const stack = rootsFor(scope).reverse();
  while (stack.length > 0) {
    const node = stack.pop() as SceneNode;
    // What is inside an instance follows its component, and the parts of a boolean shape make up its outline.
    if (node.type === 'INSTANCE' || node.type === 'BOOLEAN_OPERATION' || !('children' in node) || (scope === 'selection' && insideInstance(node))) continue;
    if (STACKS[node.type]) {
      if (lays(node)) autoLayout++;
      else if (node.children.length > 1) parents.push(node as StackParent);
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    if (++seen % 400 === 0) await pause();
  }
  return { parents, autoLayout };
}

/** Put a layer on whole pixels, measuring it as it is now. */
function roundNode(node: SceneNode, allow: RoundAllow): void {
  const next = roundBox({ x: node.x, y: node.y, w: node.width, h: node.height }, allow);
  if (!next) return;
  if (next.w !== undefined || next.h !== undefined) {
    const w = next.w !== undefined ? next.w : node.width;
    const h = next.h !== undefined ? next.h : node.height;
    // Without constraints, so the children do not slide when their parent moves by a fraction.
    if ('resizeWithoutConstraints' in node) node.resizeWithoutConstraints(w, h);
    else if ('resize' in node) node.resize(w, h);
  }
  if (next.x !== undefined) node.x = next.x;
  if (next.y !== undefined) node.y = next.y;
}

export const cleanHandlers = {
  /** Count what each rule would touch. Nothing is changed. */
  'clean.scan': async (p: { scope: CleanScope }): Promise<CleanScan> => {
    const snap = await snapshot(p.scope);
    const { counts, kept } = countClean(snap.roots);
    return { scope: p.scope, scanned: snap.nodes.size, instances: snap.instances, insideInstance: snap.insideInstance, counts, kept, uncheckedImages: snap.uncheckedImages };
  },

  /** The layers one rule would touch, to look through and leave some out. */
  'clean.list': async (p: { scope: CleanScope; kind: CleanKind }): Promise<CleanFinding[]> => {
    const snap = await snapshot(p.scope);
    const out: CleanFinding[] = [];
    const { actions } = planClean(snap.roots, [p.kind]);
    const rounded = new Set<string>(actions.filter((action) => action.op === 'round').map((action) => action.id));
    for (const action of actions) {
      const node = snap.page && snap.page.id === action.id ? snap.page : snap.nodes.get(action.id);
      if (!node) continue;
      out.push({ id: node.id, name: node.name, type: node.type, path: node.type === 'PAGE' ? 'The page itself' : parentPath(node), detail: describe(action, node, rounded) });
      if (out.length % 500 === 0) await pause();
    }
    return out;
  },

  /** Select the layers one rule would touch, so they can be looked at first. */
  'clean.select': async (p: { scope: CleanScope; kind: CleanKind; skip?: string[] }): Promise<{ selected: number }> => {
    const snap = await snapshot(p.scope);
    const nodes: SceneNode[] = [];
    for (const action of planClean(snap.roots, [p.kind], asSkip(p.skip)).actions) {
      const node = snap.nodes.get(action.id);
      if (node && !node.removed) nodes.push(node);
    }
    if (nodes.length === 0) return { selected: 0 };
    figma.currentPage.selection = nodes;
    figma.viewport.scrollAndZoomIntoView(nodes);
    // Figma leaves out layers whose parent is selected too.
    return { selected: figma.currentPage.selection.length };
  },

  /** Apply the ticked rules on a fresh snapshot: structure first and bottom-up, rounding last and top-down. */
  'clean.apply': async (p: { scope: CleanScope; kinds: CleanKind[]; skip?: string[] }): Promise<CleanDone> => {
    const kinds = CLEAN_KINDS.filter((kind) => p.kinds.indexOf(kind) !== -1);
    if (kinds.length === 0) throw new Error('Tick at least one thing to clean.');
    const snap = await snapshot(p.scope);
    const plan = planClean(snap.roots, kinds, asSkip(p.skip));
    const done: CleanCounts = { ...NO_COUNTS };
    let paints = 0;
    let failed = 0;
    const rounds: Array<Extract<CleanAction, { op: 'round' }>> = [];
    const total = plan.actions.length;

    for (let i = 0; i < total; i++) {
      const action = plan.actions[i];
      if (action.op === 'round') {
        rounds.push(action);
        continue;
      }
      if (action.op === 'guides') {
        const holder = snap.page && snap.page.id === action.id ? snap.page : snap.nodes.get(action.id);
        if (holder && !holder.removed && 'guides' in holder) {
          try {
            holder.guides = [];
            done.guides += action.count;
          } catch (_err) {
            failed++;
          }
        }
        continue;
      }
      const node = snap.nodes.get(action.id);
      if (!node) continue;
      if (node.removed) {
        // Figma deletes a group by itself when its last child goes, which is the result this action wanted.
        if (action.op === 'remove' && action.kind === 'empty') done.empty++;
        continue;
      }
      try {
        if (action.op === 'remove') {
          node.remove();
          done[action.kind]++;
        } else if (action.op === 'ungroup') {
          if ('children' in node) {
            figma.ungroup(node);
            done.single++;
          }
        } else if (action.op === 'unlock') {
          node.locked = false;
          done.locked++;
        } else {
          const removed = removePaints(node, action.kind);
          if (removed > 0) {
            if (action.kind === 'paints') paints += removed;
            done[action.kind]++;
          }
        }
      } catch (_err) {
        failed++;
      }
      if (i % 200 === 199) {
        emit('clean.progress', { done: i + 1, total });
        await pause();
      }
    }

    for (let i = rounds.length - 1; i >= 0; i--) {
      const action = rounds[i];
      const node = snap.nodes.get(action.id);
      if (!node || node.removed) continue;
      try {
        // A layer that a rounded group took along may be on whole pixels by now. It still counts.
        roundNode(node, action);
        done.fraction++;
      } catch (_err) {
        failed++;
      }
      if (i % 200 === 199) await pause();
    }

    const changed = CLEAN_KINDS.some((kind) => done[kind] > 0);
    if (changed) figma.commitUndo();
    return { done, paints, failed, lines: reportLines(done, paints), kept: plan.kept, instances: snap.instances, insideInstance: snap.insideInstance };
  },

  /** Lists of layers that would read better in another order, with what they look like before and after. */
  'clean.order': async (p: { scope: CleanScope; by: StackBy }): Promise<StackScan> => {
    const { parents, autoLayout } = await stackParents(p.scope);
    const out: StackScan = { rows: [], sorted: 0, autoLayout, tangled: 0 };
    for (let i = 0; i < parents.length; i++) {
      const parent = parents[i];
      const items = stackOf(parent);
      const result = sortStack(items, p.by);
      if (!result) out.tangled++;
      else if (result.moved === 0) out.sorted++;
      else {
        const byId: Record<string, StackEntry> = {};
        for (const kid of parent.children) byId[kid.id] = { id: kid.id, name: kid.name, type: kid.type };
        for (const id of result.movers) byId[id].moves = true;
        const top = (ids: string[]) => ids.slice(-STACK_ROWS).reverse().map((id) => byId[id]);
        out.rows.push({
          id: parent.id,
          name: parent.name,
          type: parent.type,
          path: parent.type === 'PAGE' ? '' : parentPath(parent),
          total: items.length,
          moved: result.moved,
          held: result.held,
          before: top(items.map((item) => item.id)),
          after: top(result.order),
        });
      }
      if (i % 50 === 49 || items.length > 500) {
        emit('clean.progress', { done: i + 1, total: parents.length });
        await pause();
      }
    }
    return out;
  },

  /** Put the layers of the given parents in order. Layers that overlap keep theirs, so the picture stays the same. */
  'clean.sort': async (p: { parents: string[]; by: StackBy }): Promise<{ lists: number; moved: number; failed: number }> => {
    const done = { lists: 0, moved: 0, failed: 0 };
    let touched = 0;
    for (const id of p.parents) {
      const parent = await figma.getNodeByIdAsync(id);
      if (!parent || parent.removed || !('children' in parent) || parent.type === 'DOCUMENT' || lays(parent)) {
        done.failed++;
        continue;
      }
      const kids = parent.children.slice() as SceneNode[];
      const result = sortStack(stackOf(parent as StackParent), p.by);
      if (!result || result.moved === 0) continue;
      const byId: Record<string, SceneNode> = {};
      for (const kid of kids) byId[kid.id] = kid;
      // Everything below the first difference can stay. The rest is put back on top, one by one.
      let from = 0;
      while (from < kids.length && kids[from].id === result.order[from]) from++;
      try {
        for (let i = from; i < result.order.length; i++) {
          (parent as StackParent).appendChild(byId[result.order[i]]);
          if (++touched % 200 === 0) await pause();
        }
        done.lists++;
        done.moved += result.moved;
      } catch (_err) {
        done.failed++;
      }
    }
    if (done.lists > 0) figma.commitUndo();
    return done;
  },
};
