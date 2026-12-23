// Right to left, sandbox side: turn a frame, or a copy of it, into its right-to-left layout.
// Inside an instance Figma lets a plugin change some things and not others: what is refused is left alone and reported.
import { emit, insideInstance, loadFonts, pause, walk } from '@ofp/sandbox';
import { edges, facing, flipMatrix, keepsOrder, linesOf, mirrorOrder, mirrorShift, rtlValue, type Matrix } from '../lib/mirror';
import { duplicateBeside } from '../sandbox/duplicate';
import { fullPath } from '../sandbox/scope';

/** Icons are looked for among layers up to this size. */
const ICON_MAX = 96;
const LIST_MAX = 300;
/** Frames with more layers than this are not drawn as a preview, which would hold Figma up. */
const PREVIEW_LAYERS = 1500;
const PREVIEW_SIDE = 640;
const DRAWN = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON'];

export interface MirrorIcon {
  id: string;
  name: string;
  path: string;
  /** Sits inside an instance, where Figma does not allow a plugin to flip it. */
  locked: boolean;
}

export interface MirrorScan {
  frames: Array<{ id: string; name: string; width: number; height: number; layers: number }>;
  icons: MirrorIcon[];
  /** More icons than are listed. They are flipped as well. */
  moreIcons: number;
}

export interface MirrorLocked {
  id: string;
  name: string;
  path: string;
  /** order: its children cannot be reversed. icon: it cannot be flipped. place: it cannot be moved. */
  why: 'order' | 'icon' | 'place';
}

export interface MirrorResult {
  frames: Array<{ id: string; name: string }>;
  /** Layers that changed in some way. */
  changed: number;
  icons: number;
  /** Instances switched to their own right-to-left version. */
  switched: number;
  missingFont: number;
  locked: MirrorLocked[];
  lockedCount: number;
}

type Children = SceneNode & ChildrenMixin;
const kidsOf = (node: SceneNode): ReadonlyArray<SceneNode> => ('children' in node ? node.children : []);
/** Section, component set and page hold frames side by side. They are not a layout to turn around. */
const isHolder = (node: SceneNode): boolean => node.type === 'SECTION' || node.type === 'COMPONENT_SET';

/** What an instance is called: its layer, its component and its component set. */
async function namesOf(node: SceneNode): Promise<string[]> {
  if (node.type !== 'INSTANCE') return [node.name];
  const main = await node.getMainComponentAsync();
  if (!main) return [node.name];
  return [node.name, main.name].concat(main.parent && main.parent.type === 'COMPONENT_SET' ? [main.parent.name] : []);
}

const hasInside = (node: SceneNode, types: ReadonlyArray<string>): boolean => 'findOne' in node && (node as Children).findOne((n) => types.indexOf(n.type) !== -1) !== null;

/** A small layer without text in it. */
function isSmall(node: SceneNode): boolean {
  return node.type !== 'TEXT' && node.width <= ICON_MAX && node.height <= ICON_MAX && !hasInside(node, ['TEXT']);
}

const isPicture = (node: SceneNode): boolean => 'fills' in node && Array.isArray(node.fills) && (node.fills as ReadonlyArray<Paint>).some((f) => f.type === 'IMAGE');

/**
 * A drawing made of paths. Its parts belong together, so it is moved as one piece.
 * Text, components, photos, auto layout or an icon that points mean it is a layout after all.
 */
function isArtwork(node: SceneNode): boolean {
  if (DRAWN.indexOf(node.type) !== -1) return true;
  if (!('findOne' in node) || ('layoutMode' in node && node.layoutMode !== 'NONE') || !hasInside(node, DRAWN)) return false;
  return (node as Children).findOne((n) => n.type === 'TEXT' || n.type === 'INSTANCE' || isPicture(n) || facing([n.name]) === 'flip') === null;
}

/** What happens to a layer: flipped as an icon, moved as one piece, or gone into (null). */
async function treatment(node: SceneNode, root: boolean): Promise<'flip' | 'whole' | null> {
  const names = await namesOf(node);
  if (isSmall(node)) {
    const answer = facing(names);
    if (answer !== null) return answer === 'flip' ? 'flip' : 'whole';
  }
  return !root && (keepsOrder(names) || isArtwork(node)) ? 'whole' : null;
}

interface Run {
  /** Layers that stay as they are, by the person's choice. */
  skip: Record<string, boolean>;
  out: MirrorResult;
  seen: number;
  quiet: boolean;
  /** Components in this run. Their insides wait in `later` until every instance is done, or those would be turned back. */
  mains: Record<string, boolean>;
  later: ComponentNode[];
  /** True inside an instance whose component is turned in this run: what cannot be changed here follows from there. */
  follows: boolean;
}

function lock(run: Run, node: SceneNode, why: MirrorLocked['why']): void {
  if (run.follows) return;
  run.out.lockedCount++;
  if (run.out.locked.length < LIST_MAX) run.out.locked.push({ id: node.id, name: node.name, path: fullPath(node, 4), why });
}

/** Try a change that an instance may refuse. */
function attempt(change: () => void): boolean {
  try {
    change();
    return true;
  } catch (_err) {
    return false;
  }
}

/** Swap two number fields, and the variables they are tied to. */
async function swapFields(node: SceneNode, a: string, b: string): Promise<boolean> {
  const fields = node as unknown as Record<string, unknown>;
  if (typeof fields[a] !== 'number' || typeof fields[b] !== 'number') return false;
  const bound = (node.boundVariables || {}) as Record<string, VariableAlias | undefined>;
  const varA = bound[a];
  const varB = bound[b];
  if (fields[a] === fields[b] && (varA ? varA.id : '') === (varB ? varB.id : '')) return false;
  const [one, two] = [fields[a], fields[b]];
  const tied: Array<[string, Variable | null]> = [];
  if (varA || varB) {
    tied.push([a, varB ? await figma.variables.getVariableByIdAsync(varB.id) : null]);
    tied.push([b, varA ? await figma.variables.getVariableByIdAsync(varA.id) : null]);
  }
  return attempt(() => {
    fields[a] = two;
    fields[b] = one;
    for (const [field, variable] of tied) if (variable) node.setBoundVariable(field as VariableBindableNodeField, variable);
  });
}

const turnedSide: Record<string, 'MIN' | 'MAX'> = { MIN: 'MAX', MAX: 'MIN' };

/** Corners and strokes that are not the same on both sides. */
async function mirrorBox(node: SceneNode): Promise<boolean> {
  let changed = false;
  if ('topLeftRadius' in node) {
    changed = (await swapFields(node, 'topLeftRadius', 'topRightRadius')) || changed;
    changed = (await swapFields(node, 'bottomLeftRadius', 'bottomRightRadius')) || changed;
  }
  if ('strokeLeftWeight' in node) changed = (await swapFields(node, 'strokeLeftWeight', 'strokeRightWeight')) || changed;
  return changed;
}

async function mirrorText(node: TextNode, run: Run): Promise<void> {
  const align = node.textAlignHorizontal;
  if (align !== 'LEFT' && align !== 'RIGHT') return;
  if (!(await loadFonts(node))) {
    run.out.missingFont++;
    return;
  }
  if (attempt(() => (node.textAlignHorizontal = align === 'LEFT' ? 'RIGHT' : 'LEFT'))) run.out.changed++;
}

/** Move children that are placed by hand to the other side of `area`, and turn their constraints. */
function mirrorPlaces(children: ReadonlyArray<SceneNode>, area: { left: number; right: number }, locked: boolean, run: Run): void {
  let mask: number | null = null;
  for (const child of children) {
    if ('constraints' in child && turnedSide[child.constraints.horizontal]) {
      const { horizontal, vertical } = child.constraints;
      attempt(() => (child.constraints = { horizontal: turnedSide[horizontal], vertical }));
    }
    const box = edges(child.relativeTransform as unknown as Matrix, child.width, child.height);
    let shift = mirrorShift(area, box);
    if ('isMask' in child && child.isMask) mask = shift;
    // A picture is not flipped, so it has to show the same part as before: it moves with its mask, or stays when it covers the frame.
    else if (child.type !== 'TEXT' && !hasInside(child, ['TEXT', 'INSTANCE'])) {
      if (mask !== null) shift = mask;
      else if (box.left < area.left && box.right > area.right) shift = 0;
    }
    if (Math.abs(shift) < 0.01) continue;
    if (locked || !attempt(() => (child.x += shift))) lock(run, child, 'place');
    else run.out.changed++;
  }
}

/** Give every child of a grid the cell on the other side, and every column the size of the one it swaps with. */
function mirrorGrid(node: SceneNode & GridLayoutMixin, children: ReadonlyArray<SceneNode>): boolean {
  const cellsOf = () =>
    (children as ReadonlyArray<SceneNode & GridChildrenMixin>)
      .map((child) => ({ child, row: child.gridRowAnchorIndex, column: child.gridColumnAnchorIndex, span: child.gridColumnSpan }))
      .filter((c) => c.row >= 0 && c.column >= 0);
  return attempt(() => {
    const columns = node.gridColumnCount;
    // A grid that was taken out of auto flow by a plugin has children without a cell. Auto flow gives them one.
    if (cellsOf().length === 0) node.gridItemsPositioning = 'ROW_AUTO_FLOW';
    const cells = cellsOf();
    if (node.gridItemsPositioning === 'ROW_AUTO_FLOW') {
      // In a flowing grid the last row would fill from the left again, so every child keeps its cell instead.
      const rows = node.gridRowCount;
      node.gridItemsPositioning = 'MANUAL';
      if (node.gridAutoTracks !== 'NONE') node.gridAutoTracks = 'NONE';
      if (node.gridRowCount !== rows) node.gridRowCount = rows;
    }
    // Two children cannot share a cell on the way, so all of them step aside into spare columns first.
    node.gridColumnCount = columns * 2;
    for (const c of cells) c.child.setGridChildPosition(c.row, columns * 2 - c.column - c.span);
    for (const c of cells) c.child.setGridChildPosition(c.row, columns - c.column - c.span);
    node.gridColumnCount = columns;
    const sizes = node.gridColumnSizes.map((track) => ({ type: track.type, value: track.value }));
    node.gridColumnSizes.forEach((track, i) => {
      const { type, value } = sizes[columns - 1 - i];
      if (track.type !== type) track.type = type;
      if (value !== undefined && track.value !== value) track.value = value;
    });
    for (const child of children) {
      if (!('gridChildHorizontalAlign' in child)) continue;
      const align = child.gridChildHorizontalAlign;
      if (align === 'MIN' || align === 'MAX') child.gridChildHorizontalAlign = turnedSide[align];
    }
  });
}

const isFlow = (child: SceneNode): boolean => !('layoutPositioning' in child && child.layoutPositioning === 'ABSOLUTE');

/** Everything about a frame that has a left and a right: order, alignment, padding, places and layout guides. */
async function mirrorLayout(node: SceneNode & AutoLayoutMixin & ChildrenMixin, locked: boolean, run: Run): Promise<void> {
  const children = node.children;
  const width = { left: 0, right: node.width };
  let changed = false;
  if (!('layoutMode' in node) || node.layoutMode === 'NONE') {
    mirrorPlaces(children, width, locked, run);
  } else {
    // A hidden child takes no room, but it has to land on the right side for when it is shown.
    const flow = children.filter(isFlow);
    const many = flow.filter((c) => c.visible).length > 1;
    let turned = true;
    if (node.layoutMode === 'GRID') {
      turned = !many || (!locked && mirrorGrid(node as unknown as SceneNode & GridLayoutMixin, flow));
      if (turned && many) changed = true;
    } else if (node.layoutMode === 'HORIZONTAL') {
      if (flow.length > 1) {
        turned = !locked;
        if (turned) {
          const wraps = node.layoutWrap === 'WRAP';
          const lines = linesOf(children.map((c) => (wraps && isFlow(c) && c.visible ? c.x : null)));
          const order = mirrorOrder(children.map((c, i) => ({ flow: isFlow(c), line: lines[i] })));
          const next = order.map((i) => children[i]);
          turned = attempt(() => next.forEach((child) => node.appendChild(child)));
          // Overlapping children, such as a stack of avatars, keep the same one on top.
          if (turned && node.itemSpacing < 0) attempt(() => (node.itemReverseZIndex = !node.itemReverseZIndex));
        }
        changed = turned || changed;
      }
      const align = node.primaryAxisAlignItems;
      // A single child in "space between" sits at the start.
      const to = align === 'SPACE_BETWEEN' && flow.length === 1 ? 'MAX' : align === 'MIN' || align === 'MAX' ? turnedSide[align] : null;
      if (to) changed = attempt(() => (node.primaryAxisAlignItems = to)) || changed;
    } else {
      const align = node.counterAxisAlignItems;
      if (align === 'MIN' || align === 'MAX') changed = attempt(() => (node.counterAxisAlignItems = turnedSide[align])) || changed;
    }
    // Padding belongs to the side its child is on. When the order could not be turned, it stays with them.
    if (turned) changed = (await swapFields(node, 'paddingLeft', 'paddingRight')) || changed;
    else if (many) lock(run, node, 'order');
    mirrorPlaces(
      node.children.filter((c) => !isFlow(c)),
      width,
      locked,
      run,
    );
  }
  if ('layoutGrids' in node && !locked) {
    const guides = (node as unknown as { layoutGrids: ReadonlyArray<LayoutGrid> }).layoutGrids;
    if (guides.some((g) => g.pattern === 'COLUMNS' && turnedSide[g.alignment])) {
      const turnedGuides = guides.map((g) => (g.pattern === 'COLUMNS' && turnedSide[g.alignment] ? { ...g, alignment: turnedSide[g.alignment] } : g));
      changed = attempt(() => ((node as unknown as { layoutGrids: ReadonlyArray<LayoutGrid> }).layoutGrids = turnedGuides as ReadonlyArray<LayoutGrid>)) || changed;
    }
  }
  if (changed) run.out.changed++;
}

/** Switch an instance to its own right-to-left version, when its component has one. */
async function switchInstance(node: InstanceNode): Promise<boolean> {
  try {
    const props = node.componentProperties;
    const names = Object.keys(props).filter((key) => props[key].type === 'VARIANT' || props[key].type === 'BOOLEAN');
    if (!names.some((key) => rtlValue(key.replace(/#[^#]*$/, ''), ['RTL', 'true']) !== null)) return false;
    const main = await node.getMainComponentAsync();
    const set = main && main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null;
    for (const key of names) {
      const variant = props[key].type === 'VARIANT';
      const options = variant ? (set && set.componentPropertyDefinitions[key] && set.componentPropertyDefinitions[key].variantOptions) || [] : ['true', 'false'];
      const value = rtlValue(key.replace(/#[^#]*$/, ''), options);
      if (value === null) continue;
      if (String(props[key].value) !== value) node.setProperties({ [key]: variant ? value : true });
      return true;
    }
  } catch (_err) {
    return false;
  }
  return false;
}

/** True for a component set that has its own right-to-left variants. Turning those would undo them. */
function hasOwnSides(node: ComponentSetNode): boolean {
  try {
    const defs = node.componentPropertyDefinitions;
    return Object.keys(defs).some((key) => rtlValue(key, defs[key].variantOptions || []) !== null);
  } catch (_err) {
    return false;
  }
}

async function mirrorNode(node: SceneNode, locked: boolean, run: Run, root = false): Promise<void> {
  if (node.type === 'COMPONENT' && run.mains[node.id]) {
    run.later.push(node);
    return;
  }
  if (node.type === 'COMPONENT_SET' && hasOwnSides(node)) return;
  if (++run.seen % 200 === 0) {
    if (!run.quiet) emit('mirror.progress', { done: run.seen });
    await pause();
  }
  if (node.type === 'TEXT') return mirrorText(node, run);
  if (run.skip[node.id]) return;
  const how = await treatment(node, root);
  if (how === 'flip') {
    if (locked || !attempt(() => (node as LayoutMixin & SceneNode).relativeTransform = flipMatrix((node as LayoutMixin & SceneNode).relativeTransform as unknown as Matrix, node.width) as unknown as Transform)) lock(run, node, 'icon');
    else {
      run.out.icons++;
      run.out.changed++;
    }
    return;
  }
  if (how === 'whole') return;
  if (node.type === 'INSTANCE' && (await switchInstance(node))) {
    run.out.switched++;
    run.out.changed++;
    return;
  }
  const inner = locked || node.type === 'INSTANCE';
  const { follows } = run;
  if (node.type === 'INSTANCE' && !follows) {
    const main = Object.keys(run.mains).length > 0 ? await node.getMainComponentAsync() : null;
    run.follows = main !== null && run.mains[main.id] === true;
  }
  for (const child of kidsOf(node).slice()) await mirrorNode(child, inner, run);
  await mirrorSelf(node, inner, run);
  run.follows = follows;
}

async function mirrorSelf(node: SceneNode, inner: boolean, run: Run): Promise<void> {
  if (isHolder(node)) return;
  if (node.type === 'GROUP') mirrorPlaces(node.children, { left: node.x, right: node.x + node.width }, inner, run);
  else if ('children' in node) await mirrorLayout(node as SceneNode & AutoLayoutMixin & ChildrenMixin, inner, run);
  if (await mirrorBox(node)) run.out.changed++;
}

/** Turn layers around: everything but the components first, then those, each one before the components it uses. */
async function mirrorAll(roots: ReadonlyArray<SceneNode>, run: Run): Promise<void> {
  const mains = componentsIn(roots);
  for (const main of mains) run.mains[main.id] = true;
  for (const root of roots) await mirrorNode(root, insideInstance(root), run, true);
  const byId: Record<string, ComponentNode> = {};
  for (const main of run.later) byId[main.id] = main;
  const order: ComponentNode[] = [];
  const seen: Record<string, boolean> = {};
  const visit = async (main: ComponentNode): Promise<void> => {
    if (seen[main.id]) return;
    seen[main.id] = true;
    for (const inside of main.findAllWithCriteria({ types: ['INSTANCE'] })) {
      const used = await inside.getMainComponentAsync();
      if (used && byId[used.id]) await visit(byId[used.id]);
    }
    order.unshift(main);
  };
  for (const main of run.later.slice()) await visit(main);
  for (const main of order) {
    run.mains[main.id] = false;
    await mirrorNode(main, false, run, roots.indexOf(main) !== -1);
    run.mains[main.id] = true;
  }
}

function componentsIn(roots: ReadonlyArray<SceneNode>): ComponentNode[] {
  const out: ComponentNode[] = [];
  for (const root of roots) {
    if (root.type === 'COMPONENT') out.push(root);
    if ('findAllWithCriteria' in root) out.push(...(root as ChildrenMixin).findAllWithCriteria({ types: ['COMPONENT'] }));
  }
  return out;
}

const newRun = (skip: Record<string, boolean>, quiet: boolean): Run => ({ skip, out: newResult(), seen: 0, quiet, mains: {}, later: [], follows: false });
const newResult = (): MirrorResult => ({ frames: [], changed: 0, icons: 0, switched: 0, missingFont: 0, locked: [], lockedCount: 0 });

/** The chosen layers of the original, as the ids of the same layers in its copy. */
function skipIn(original: SceneNode, target: SceneNode, skip: ReadonlyArray<string>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (skip.length === 0) return out;
  if (original === target) {
    for (const id of skip) out[id] = true;
    return out;
  }
  const copies = walk([target]);
  for (const node of walk([original])) {
    const twin = copies.next();
    if (!twin.done && skip.indexOf(node.id) !== -1) out[twin.value.id] = true;
  }
  return out;
}

const canMirror = (node: SceneNode): boolean => 'children' in node || node.type === 'TEXT';

/** The copy a preview is drawn from. It goes when the picture is made, and also when the plugin is closed half way. */
let draft: SceneNode | null = null;
let cleansUp = false;
function dropDraft(): void {
  if (draft && !draft.removed) draft.remove();
  draft = null;
}

export const mirrorHandlers = {
  /** The selected frames and the icons in them that point somewhere. */
  'mirror.scan': async (): Promise<MirrorScan> => {
    const out: MirrorScan = { frames: [], icons: [], moreIcons: 0 };
    let seen = 0;
    for (const root of figma.currentPage.selection) {
      if (!canMirror(root)) continue;
      const frame = { id: root.id, name: root.name, width: Math.round(root.width), height: Math.round(root.height), layers: 0 };
      const stack: Array<{ node: SceneNode; locked: boolean }> = [{ node: root, locked: insideInstance(root) }];
      while (stack.length > 0) {
        const { node, locked } = stack.pop() as { node: SceneNode; locked: boolean };
        frame.layers++;
        if (++seen % 300 === 0) await pause();
        if (node.type === 'TEXT') continue;
        const how = await treatment(node, node === root);
        if (how === 'flip') {
          if (out.icons.length < LIST_MAX) out.icons.push({ id: node.id, name: node.name, path: fullPath(node, 4), locked });
          else out.moreIcons++;
        }
        if (how !== null) continue;
        const kids = kidsOf(node);
        for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], locked: locked || node.type === 'INSTANCE' });
      }
      out.frames.push(frame);
    }
    return out;
  },

  /** Pictures of a frame now and turned around. The turned one is made on a copy that is removed again. */
  'mirror.preview': async (p: { id: string; skip: string[] }): Promise<{ before: { bytes: Uint8Array }; after: { bytes: Uint8Array } | null } | null> => {
    const node = (await figma.getNodeByIdAsync(p.id)) as SceneNode | null;
    if (!node || node.removed || !('exportAsync' in node)) return null;
    const wide = node.width >= node.height;
    const settings: ExportSettingsImage = { format: 'PNG', constraint: { type: wide ? 'WIDTH' : 'HEIGHT', value: Math.min(PREVIEW_SIDE, Math.ceil((wide ? node.width : node.height) * 2)) } };
    const before = { bytes: await node.exportAsync(settings) };
    let count = 0;
    for (const _layer of walk([node])) if (++count > PREVIEW_LAYERS) return { before, after: null };
    if (!cleansUp) figma.on('close', dropDraft);
    cleansUp = true;
    dropDraft();
    try {
      const copy = node.clone();
      draft = copy;
      // Out of the way, so nothing flashes over the design while it is drawn.
      if (copy.parent !== figma.currentPage) figma.currentPage.appendChild(copy);
      copy.x = -100000;
      copy.y = -100000;
      await mirrorAll([copy], newRun(skipIn(node, copy, p.skip), true));
      return { before, after: { bytes: await copy.exportAsync(settings) } };
    } catch (_err) {
      // A newer preview took over, or the frame went away while it was drawn.
      return { before, after: null };
    } finally {
      dropDraft();
    }
  },

  /** Mirror the given layers, or copies of them placed beside the originals. */
  'mirror.apply': async (p: { ids: string[]; skip: string[]; inPlace: boolean }): Promise<MirrorResult> => {
    const run = newRun({}, false);
    const targets: SceneNode[] = [];
    for (const id of p.ids) {
      const node = (await figma.getNodeByIdAsync(id)) as SceneNode | null;
      if (!node || node.removed || !canMirror(node)) continue;
      const target = p.inPlace ? node : duplicateBeside(node, 'RTL');
      Object.assign(run.skip, skipIn(node, target, p.skip));
      targets.push(target);
      run.out.frames.push({ id: target.id, name: target.name });
    }
    if (targets.length === 0) throw new Error('Select the frames to turn around first.');
    await mirrorAll(targets, run);
    figma.currentPage.selection = targets.filter((t) => t.parent !== null);
    figma.commitUndo();
    return run.out;
  },
};
