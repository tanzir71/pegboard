// Flows, sandbox side: draws connectors between layers as vectors, restyles them, and routes them again when their ends
// move, either on request or by itself while the panel is open.
import { emit, focusNodes, loadFonts, pageOf, pause } from '@ofp/sandbox';
import { pagePaint, paint } from '../canvas';
import { boxesBetween } from '../lib/detour';
import { completeStyle, connectedLinks, mixedFields, toLink, type CapChoice, type DashChoice, type FlowStyle, type FullFlowStyle } from '../lib/flowStyle';
import { overlap, type Point, type Rect } from '../lib/geometry';
import { cornerRadii, labelPoint, layoutLinks, pairs, rectChanged, routePath, touchShapes, type ConnectMode, type Route } from '../lib/routing';

export type { CapChoice, DashChoice, FlowStyle, FullFlowStyle } from '../lib/flowStyle';

export interface FlowLayer {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FlowSelection {
  /** The selected layers in the order they will be connected, at most 60 of them, for the drawing. */
  layers: FlowLayer[];
  /** How many layers will be connected, which can be more than are drawn. */
  total: number;
  /** Connectors this tool has made on the current page. */
  connectors: number;
}

export interface FlowScan {
  total: number;
  /** Connectors whose ends moved or changed size since they were drawn. */
  moved: number;
  /** Connectors with an end that was deleted or moved to another page. */
  missing: number;
  /** Labels left behind by a connector that was deleted by hand. */
  strayLabels: number;
}

/** The selected connectors, with enough around them to draw them the way they are on the page. */
export interface FlowPicked {
  ids: string[];
  /** The style of the first one. */
  style: FullFlowStyle;
  /** The settings that differ between them. */
  mixed: Array<keyof FlowStyle>;
  layers: FlowLayer[];
  /** `faint` for a connector that is not selected but shares a side with one that is. */
  links: Array<{ from: number; to: number; style: FullFlowStyle; faint: boolean }>;
  others: Rect[];
}

export interface FlowItem {
  id: string;
  from: string;
  to: string;
  label: string;
  color: string;
  state: 'ok' | 'moved' | 'cut';
}

// Plugin data. A connector remembers both ends, how it was drawn and where the ends were.
const FLOW = 'flow';
const LABEL = 'flowLabel';

interface FlowData extends FlowStyle {
  from: string;
  to: string;
  labelId: string;
  /** The ends' boxes when the connector was last drawn: [x, y, w, h]. */
  a: number[];
  b: number[];
  /** The connector this was written on. A copy carries its original's id, and is left alone as an ordinary drawing. */
  self?: string;
  /** The path it was last drawn with, to tell whether a new layout changes it. */
  path?: string;
}

/** A connector with its two layers. A layer that is gone, or on another page, is null. */
interface Item {
  node: VectorNode;
  data: FlowData | null;
  a: SceneNode | null;
  b: SceneNode | null;
}

const CAPS: Record<CapChoice, StrokeCap> = {
  none: 'NONE',
  arrow: 'ARROW_LINES',
  triangle: 'ARROW_EQUILATERAL',
  reversed: 'TRIANGLE_FILLED',
  circle: 'CIRCLE_FILLED',
  diamond: 'DIAMOND_FILLED',
};

// The order layers were selected in. Figma does not promise an order for the selection, so it is tracked here.
let order: string[] = [];
let tracking = false;

function isOurs(node: SceneNode): boolean {
  return node.getPluginData(FLOW) !== '' || node.getPluginData(LABEL) !== '';
}

function wholeBox(node: SceneNode): Rect {
  const b = node.absoluteBoundingBox;
  if (b) return { x: b.x, y: b.y, w: b.width, h: b.height };
  const t = node.absoluteTransform;
  return { x: t[0][2], y: t[1][2], w: node.width, h: node.height };
}

/** The area in which the layers of this parent can be seen: what every clipping frame around them leaves open. */
function windowOf(parent: BaseNode | null): Rect | null {
  let open: Rect | null = null;
  for (let n = parent; n && n.type !== 'PAGE'; n = n.parent) {
    if (!('clipsContent' in n) || !n.clipsContent) continue;
    const box = wholeBox(n);
    open = open ? overlap(open, box) : box;
  }
  return open;
}

/** The box of the part of a layer that can be seen, so a connector does not start in thin air. The whole box if none can. */
function boxOf(node: SceneNode): Rect {
  const box = wholeBox(node);
  const open = windowOf(node.parent);
  const part = open ? overlap(box, open) : box;
  return part.w >= 1 && part.h >= 1 ? part : box;
}

/** The outline of a layer that does not fill its box: a turned one, or an ellipse. Null for all others, and for one that is cut off. */
function outlineOf(node: SceneNode): Point[] | null {
  const t = node.absoluteTransform;
  const round = node.type === 'ELLIPSE';
  const turned = Math.abs(t[0][1]) > 0.001 && Math.abs(t[0][0]) > 0.001;
  if (!round && !turned) return null;
  const box = wholeBox(node);
  if (rectChanged([box.x, box.y, box.w, box.h], boxOf(node))) return null;
  const w = node.width;
  const h = node.height;
  const local: Point[] = [];
  if (round) for (let i = 0; i < 72; i++) local.push({ x: (w / 2) * (1 + Math.cos((i * Math.PI) / 36)), y: (h / 2) * (1 + Math.sin((i * Math.PI) / 36)) });
  else local.push({ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h });
  return local.map((p) => ({ x: t[0][0] * p.x + t[0][1] * p.y + t[0][2], y: t[1][0] * p.x + t[1][1] * p.y + t[1][2] }));
}

function layerOf(node: SceneNode): FlowLayer {
  const b = boxOf(node);
  return { id: node.id, name: node.name, x: b.x, y: b.y, w: b.w, h: b.h };
}

/** Bring the tracked order in line with the selection: keep what is still selected, add what is new. */
function reconcile(): SceneNode[] {
  const selected = figma.currentPage.selection.filter((n) => !isOurs(n));
  const byId: Record<string, SceneNode> = {};
  for (const n of selected) byId[n.id] = n;
  const kept = order.filter((id) => byId[id] !== undefined);
  const added = selected.filter((n) => kept.indexOf(n.id) === -1);
  // Layers picked together in one drag have no click order, so read them like text: top to bottom, left to right.
  if (added.length > 1) {
    added.sort((p, q) => {
      const a = boxOf(p);
      const b = boxOf(q);
      return Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x;
    });
  }
  order = kept.concat(added.map((n) => n.id));
  return order.map((id) => byId[id]);
}

function track(): void {
  if (tracking) return;
  tracking = true;
  figma.on('selectionchange', reconcile);
  figma.on('currentpagechange', () => {
    order = [];
    reconcile();
    if (following) follow();
  });
}

function readData(node: SceneNode): FlowData | null {
  try {
    const data = JSON.parse(node.getPluginData(FLOW)) as FlowData;
    return data && typeof data.from === 'string' && typeof data.to === 'string' ? data : null;
  } catch (_err) {
    return null;
  }
}

/** The connectors on this page, without copies of them. */
function connectorsOnPage(): Array<{ node: VectorNode; data: FlowData | null }> {
  const out: Array<{ node: VectorNode; data: FlowData | null }> = [];
  for (const node of figma.currentPage.findAllWithCriteria({ types: ['VECTOR'], pluginData: { keys: [FLOW] } })) {
    const data = readData(node);
    if (data && data.self && data.self !== node.id) continue;
    out.push({ node, data });
  }
  return out;
}

/** A layer by id, if it still exists on the current page. */
async function liveNode(id: string): Promise<SceneNode | null> {
  if (!id) return null;
  const n = await figma.getNodeByIdAsync(id);
  if (!n || n.removed || n.type === 'PAGE' || n.type === 'DOCUMENT') return null;
  return pageOf(n) === figma.currentPage ? (n as SceneNode) : null;
}

/** Every connector on the page with the layers it joins. */
async function gather(): Promise<Item[]> {
  const found: Record<string, SceneNode | null> = {};
  const live = async (id: string) => (id in found ? found[id] : (found[id] = await liveNode(id)));
  const out: Item[] = [];
  for (const { node, data } of connectorsOnPage()) {
    out.push({ node, data, a: data ? await live(data.from) : null, b: data ? await live(data.to) : null });
  }
  return out;
}

// -------------------------------------------------------------------------------------------------------------------
// The layers in between
// -------------------------------------------------------------------------------------------------------------------

/** The boxes inside each parent that has been looked at. Reading them is the slow part on a large page, so it happens once. */
type Surroundings = Record<string, Record<string, Rect>>;

/** Whether a layer takes up its whole box. A line or an unfilled vector does not, and neither does a connector's label. */
function isSolid(n: SceneNode): boolean {
  if (n.visible === false || n.type === 'LINE' || n.type === 'CONNECTOR' || n.type === 'SLICE') return false;
  if (n.type === 'VECTOR') return !(Array.isArray(n.fills) && n.fills.length === 0);
  if (n.type === 'FRAME' && n.name.slice(0, 12) === 'Flow label: ') return n.getPluginData(LABEL) === '';
  return true;
}

/** The box others have to go around, inside the area where the layers of its parent can be seen. */
function solidBox(n: SceneNode, open: Rect | null): Rect | null {
  if (!isSolid(n)) return null;
  const b = open ? overlap(wholeBox(n), open) : wholeBox(n);
  return b.w >= 1 && b.h >= 1 ? b : null;
}

async function boxesIn(parent: BaseNode & ChildrenMixin, known: Surroundings): Promise<Record<string, Rect>> {
  if (known[parent.id]) return known[parent.id];
  const out: Record<string, Rect> = {};
  const open = windowOf(parent);
  let i = 0;
  for (const kid of parent.children) {
    if (++i % 500 === 0) await pause();
    if (kid.removed) continue;
    const box = solidBox(kid as SceneNode, open);
    if (box) out[kid.id] = box;
  }
  known[parent.id] = out;
  return out;
}

/** The boxes on the page and inside the parents of these layers, without the layers themselves and what they sit in. */
async function boxesAround(ends: ReadonlyArray<SceneNode>, known: Surroundings): Promise<{ ids: string[]; boxes: Rect[] }> {
  const own: Record<string, boolean> = {};
  const parents: Array<BaseNode & ChildrenMixin> = [];
  for (const end of ends) {
    own[end.id] = true;
    for (let p = end.parent; p; p = p.parent) {
      if (own[p.id]) break;
      own[p.id] = true;
      if (p.type !== 'DOCUMENT') parents.push(p as BaseNode & ChildrenMixin);
      if (p.type === 'PAGE') break;
    }
  }
  const ids: string[] = [];
  const boxes: Rect[] = [];
  for (const parent of parents) {
    const inside = await boxesIn(parent, known);
    for (const id of Object.keys(inside)) {
      if (own[id]) continue;
      ids.push(id);
      boxes.push(inside[id]);
    }
  }
  return { ids, boxes };
}

// -------------------------------------------------------------------------------------------------------------------
// Drawing
// -------------------------------------------------------------------------------------------------------------------

function dashPattern(dash: DashChoice, weight: number): number[] {
  if (dash === 'dashed') return [weight * 4, weight * 3];
  if (dash === 'dotted') return [weight, weight * 2];
  return [];
}

/** Write a route into a connector. Vertices are in page coordinates, with the vector reset to the page origin. */
async function drawRoute(vector: VectorNode, r: Route, style: FullFlowStyle): Promise<void> {
  // A connector dragged into a frame would read these coordinates against that frame, so bring it back to the page.
  if (vector.parent !== figma.currentPage) figma.currentPage.appendChild(vector);
  vector.relativeTransform = [
    [1, 0, 0],
    [0, 1, 0],
  ];
  const last = r.points.length - 1;
  // Rounded bends stay corners with a radius, so they can still be changed by hand in Figma.
  const radii = cornerRadii(r.points, r.radius);
  const vertices: VectorVertex[] = r.points.map((p, i) => ({
    x: p.x,
    y: p.y,
    strokeCap: i === 0 ? CAPS[style.start] : i === last ? CAPS[style.end] : 'NONE',
    strokeJoin: 'ROUND' as StrokeJoin,
    cornerRadius: radii[i],
  }));
  const segments: VectorSegment[] = [];
  if (r.style === 'curved' && r.c1 && r.c2) {
    segments.push({
      start: 0,
      end: 1,
      tangentStart: { x: r.c1.x - r.points[0].x, y: r.c1.y - r.points[0].y },
      tangentEnd: { x: r.c2.x - r.points[1].x, y: r.c2.y - r.points[1].y },
    });
  } else {
    for (let i = 0; i < last; i++) segments.push({ start: i, end: i + 1 });
  }
  await vector.setVectorNetworkAsync({ vertices, segments, regions: [] });
  const weight = Math.max(0.5, style.weight);
  vector.fills = [];
  vector.strokes = [paint(style.color)];
  vector.strokeWeight = weight;
  vector.dashPattern = dashPattern(style.dash, weight);
}

/** The colour behind both layers: that of the nearest frame or section around the two, or of the page. */
function groundPaint(a: SceneNode, b: SceneNode): SolidPaint {
  const around: Record<string, boolean> = {};
  for (let n = a.parent; n && n.type !== 'PAGE'; n = n.parent) around[n.id] = true;
  for (let n = b.parent; n && n.type !== 'PAGE'; n = n.parent) {
    if (!around[n.id] || !('fills' in n) || !Array.isArray(n.fills)) continue;
    const top = (n.fills as Paint[]).filter((p): p is SolidPaint => p.type === 'SOLID' && p.visible !== false && (p.opacity === undefined || p.opacity === 1)).pop();
    if (top) return top;
  }
  return pagePaint();
}

/** Create, move or remove the label of a connector. Returns the label's id, or '' when there is none. */
async function syncLabel(connector: VectorNode, data: FlowData, r: Route, a: SceneNode, b: SceneNode): Promise<string> {
  const existing = await liveNode(data.labelId);
  if (data.label.trim() === '') {
    if (existing) existing.remove();
    return '';
  }
  let frame: FrameNode;
  let textNode: TextNode;
  if (existing && existing.type === 'FRAME' && existing.children[0] && existing.children[0].type === 'TEXT') {
    frame = existing;
    textNode = existing.children[0] as TextNode;
  } else {
    if (existing) existing.remove();
    await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });
    textNode = figma.createText();
    textNode.fontName = { family: 'Inter', style: 'Medium' };
    textNode.fontSize = 11;
    frame = figma.createFrame();
    frame.layoutMode = 'HORIZONTAL';
    frame.primaryAxisSizingMode = 'AUTO';
    frame.counterAxisSizingMode = 'AUTO';
    frame.paddingLeft = 6;
    frame.paddingRight = 6;
    frame.paddingTop = 2;
    frame.paddingBottom = 2;
    // The colour of what is behind it hides the stretch of line the label sits on.
    frame.fills = [groundPaint(a, b)];
    frame.appendChild(textNode);
    figma.currentPage.appendChild(frame);
  }
  if (textNode.characters !== data.label && (await loadFonts(textNode))) textNode.characters = data.label;
  textNode.fills = [paint(data.color)];
  if (frame.parent !== figma.currentPage) figma.currentPage.appendChild(frame);
  frame.name = `Flow label: ${data.label}`;
  frame.setPluginData(LABEL, connector.id);
  // An arrowhead is about four times as long as its line is thick.
  const heads = [data.start, data.end].map((cap) => (cap === 'none' ? 4 : data.weight * 4 + 4));
  const at = labelPoint(r, data.labelAt || 'middle', { w: frame.width, h: frame.height }, [boxOf(a), boxOf(b)], heads);
  frame.x = at.x - frame.width / 2;
  frame.y = at.y - frame.height / 2;
  return frame.id;
}

async function write(item: Item, a: SceneNode, b: SceneNode, r: Route, style: FullFlowStyle, path: string): Promise<void> {
  const boxA = boxOf(a);
  const boxB = boxOf(b);
  await drawRoute(item.node, r, style);
  item.node.name = `Flow: ${a.name} to ${b.name}`;
  const data: FlowData = Object.assign({}, style, {
    from: a.id,
    to: b.id,
    labelId: item.data ? item.data.labelId : '',
    a: [boxA.x, boxA.y, boxA.w, boxA.h],
    b: [boxB.x, boxB.y, boxB.w, boxB.h],
    self: item.node.id,
    path,
  });
  data.labelId = await syncLabel(item.node, data, r, a, b);
  item.node.setPluginData(FLOW, JSON.stringify(data));
  item.data = data;
}

interface Laid {
  /** Places in the list of connectors that were drawn. */
  drawn: number[];
  /** Per connector that was laid out: the route, and the boxes near it that it looked at. */
  routes: Record<number, { route: Route; near: string[] }>;
}

/**
 * Lay out the connectors in `due` together with every connector that hangs together with them, since those share sides
 * and make room for each other. The ones in `due` are drawn; the rest only when their path came out different.
 */
async function lay(items: ReadonlyArray<Item>, due: ReadonlyArray<number>, touched: ReadonlyArray<number>, known: Surroundings): Promise<Laid> {
  const edges = items.map((it) => (it.data && it.a && it.b ? { from: it.data.from, to: it.data.to } : { from: '', to: '' }));
  const usable = (i: number) => edges[i].from !== '';
  const places = connectedLinks(edges, due.concat(touched).filter(usable)).filter(usable);
  const near: string[][] = [];
  const links = [];
  for (const i of places) {
    const { data, a, b } = items[i] as { data: FlowData; a: SceneNode; b: SceneNode };
    const style = completeStyle(data);
    const boxA = boxOf(a);
    const boxB = boxOf(b);
    let boxes: Rect[] = [];
    const ids: string[] = [];
    if (style.avoid && style.style !== 'straight') {
      const all = await boxesAround([a, b], known);
      boxes = boxesBetween(boxA, boxB, all.boxes);
      for (const box of boxes) ids.push(all.ids[all.boxes.indexOf(box)]);
    }
    near.push(ids);
    links.push(toLink(data.from, data.to, boxA, boxB, style, boxes));
  }
  const routes = layoutLinks(links);
  const out: Laid = { drawn: [], routes: {} };
  for (let k = 0; k < places.length; k++) {
    const i = places[k];
    const it = items[i] as { node: VectorNode; data: FlowData; a: SceneNode; b: SceneNode };
    const route = touchShapes(routes[k], outlineOf(it.a), outlineOf(it.b));
    const path = routePath(route);
    out.routes[i] = { route, near: near[k] };
    if (due.indexOf(i) === -1 && it.data.path === path) continue;
    await write(it, it.a, it.b, route, completeStyle(it.data), path);
    out.drawn.push(i);
    if (out.drawn.length % 50 === 0) await pause();
  }
  return out;
}

const hasMoved = (it: Item): boolean => !!it.data && !!it.a && !!it.b && (rectChanged(it.data.a, boxOf(it.a)) || rectChanged(it.data.b, boxOf(it.b)));

async function scan(): Promise<{ scan: FlowScan; items: Item[]; moved: number[]; dead: SceneNode[] }> {
  const items = await gather();
  const moved: number[] = [];
  const dead: SceneNode[] = [];
  const alive: Record<string, boolean> = {};
  let missing = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.data || !it.a || !it.b) {
      missing++;
      dead.push(it.node);
      const label = it.data ? await liveNode(it.data.labelId) : null;
      if (label) dead.push(label);
      continue;
    }
    alive[it.node.id] = true;
    if (hasMoved(it)) moved.push(i);
  }
  let strayLabels = 0;
  for (const label of figma.currentPage.findAllWithCriteria({ types: ['FRAME'], pluginData: { keys: [LABEL] } })) {
    const owner = label.getPluginData(LABEL);
    if (alive[owner] || dead.indexOf(label) !== -1) continue;
    // The owner may be a connector that is about to be removed; its label is already on the list.
    if (await liveNode(owner)) continue;
    strayLabels++;
    dead.push(label);
  }
  return { scan: { total: items.length, moved: moved.length, missing, strayLabels }, items, moved, dead };
}

// -------------------------------------------------------------------------------------------------------------------
// Following: routes connectors again by itself while the panel is open
//
// Undo: a connector that follows is redrawn without figma.commitUndo(). The change waits in the open undo step and goes
// back with the next Ctrl+Z, instead of putting a step of the plugin's own after every move the person makes. Stepping
// back never starts a new redraw either: undo restores the saved boxes on a connector together with its path, so it
// matches its layers again and nothing is written, which would have thrown the redo history away.
// -------------------------------------------------------------------------------------------------------------------

interface Index {
  items: Item[];
  /** Connected layers and everything they sit in, with the connectors that depend on them. */
  watch: Record<string, number[]>;
  /** Our own vectors and labels, whose changes are ignored. */
  own: Record<string, boolean>;
  /** Boxes a connector goes around or could run into, with those connectors. */
  near: Record<string, number[]>;
  /** The area each connector with "go around" switched on covers. */
  areas: Record<number, Rect>;
  known: Surroundings;
}

let following = false;
let page: PageNode | null = null;
let index: Index | null = null;
let changed: Record<string, boolean> = {};
let timer: ReturnType<typeof setTimeout> | null = null;
const QUIET = 120;

const GEOMETRY: Record<string, boolean> = { x: true, y: true, width: true, height: true, relativeTransform: true, rotation: true, parent: true, visible: true };

function areaOf(it: Item): Rect {
  const a = boxOf(it.a as SceneNode);
  const b = boxOf(it.b as SceneNode);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** List the connectors of the page, so a change elsewhere on it can be waved through with one lookup. */
async function buildIndex(): Promise<Index> {
  const items = await gather();
  const next: Index = { items, watch: {}, own: {}, near: {}, areas: {}, known: {} };
  items.forEach((it, i) => {
    next.own[it.node.id] = true;
    if (it.data && it.data.labelId) next.own[it.data.labelId] = true;
    if (it.data && it.a && it.b && it.data.avoid === true) next.areas[i] = areaOf(it);
  });
  refreshWatch(next);
  return next;
}

function onNodeChange(event: NodeChangeEvent): void {
  let relevant = false;
  const nothing = index !== null && index.items.length === 0;
  for (const change of event.nodeChanges) {
    const id = change.id;
    if (index && index.own[id]) {
      // Only a connector or label deleted by hand matters here. Everything else on these is our own drawing.
      if (change.type !== 'DELETE') continue;
      index = null;
      relevant = true;
      continue;
    }
    if (change.type === 'CREATE') {
      const node = change.node;
      // A connector can come back through undo or redo.
      const isFlow = !node.removed && node.type === 'VECTOR' && node.getPluginData(FLOW) !== '';
      if (isFlow) index = null;
      else if (nothing) continue;
    } else if (nothing) {
      // No connectors on this page, so no change matters.
      continue;
    } else if (change.type === 'PROPERTY_CHANGE' && !(index && index.watch[id])) {
      let moves = false;
      for (const p of change.properties) if (GEOMETRY[p]) moves = true;
      if (!moves) continue;
    }
    changed[id] = true;
    relevant = true;
  }
  if (!relevant) return;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(settle, QUIET);
}

/** One job at a time: a connector that follows and one that is being restyled must not be drawn by two at once. */
let work: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = work.then(job, job);
  work = run.catch(() => undefined);
  return run;
}

function settle(): void {
  timer = null;
  if (following) inTurn(catchUp);
}

/** Work out which connectors the changed layers touch, and draw those again. */
async function catchUp(): Promise<void> {
  if (!following) return;
  try {
    const ids = Object.keys(changed);
    changed = {};
    const rebuilt = index === null;
    if (index === null) index = await buildIndex();
    const here = index;
    const due: Record<number, boolean> = {};
    const check: Record<number, boolean> = {};
    let structure = rebuilt;
    let seen = 0;
    for (const id of here.items.length === 0 ? [] : ids) {
      if (++seen % 500 === 0) await pause();
      const node = await liveNode(id);
      for (const i of here.watch[id] || []) due[i] = true;
      if (here.watch[id] && !node) structure = true;
      for (const i of here.near[id] || []) check[i] = true;
      // Boxes inside a layer that moved have moved with it.
      if (here.known[id]) delete here.known[id];
      if (!node) {
        for (const key of Object.keys(here.known)) delete here.known[key][id];
        continue;
      }
      const parent = node.parent;
      if (!parent || here.own[parent.id]) continue;
      // Inside auto layout a change to one layer moves the ones beside it.
      if (!here.watch[id] && here.watch[parent.id] && 'layoutMode' in parent && parent.layoutMode !== 'NONE') for (const i of here.watch[parent.id]) due[i] = true;
      const box = solidBox(node, windowOf(parent));
      const beside = here.known[parent.id];
      if (beside) {
        if (box) beside[id] = box;
        else delete beside[id];
      }
      if (!box || here.watch[id]) continue;
      for (const key of Object.keys(here.areas)) {
        const area = here.areas[Number(key)];
        if (box.x < area.x + area.w + 200 && box.x + box.w > area.x - 200 && box.y < area.y + area.h + 200 && box.y + box.h > area.y - 200) check[Number(key)] = true;
      }
    }
    if (Object.keys(due).length > 0 || Object.keys(check).length > 0) {
      // Read what each connector says about itself again: undo may have put it back since.
      for (const it of here.items) if (!it.node.removed) it.data = readData(it.node) || it.data;
    }
    const isMoved = Object.keys(due).map(Number).filter((i) => hasMoved(here.items[i]));
    const touched = Object.keys(check).map(Number);
    let drawn = 0;
    if (isMoved.length > 0 || touched.length > 0) {
      const laid = await lay(here.items, isMoved, touched, here.known);
      drawn = laid.drawn.length;
      for (const key of Object.keys(laid.routes)) {
        const i = Number(key);
        const it = here.items[i];
        if (it.data && it.data.labelId) here.own[it.data.labelId] = true;
        if (here.areas[i]) here.areas[i] = areaOf(it);
        for (const id of laid.routes[i].near) {
          const list = (here.near[id] = here.near[id] || []);
          if (list.indexOf(i) === -1) list.push(i);
        }
      }
    }
    if (structure || Object.keys(due).length > 0) refreshWatch(here);
    if (drawn > 0 || structure) emit('flows.changed', { rerouted: drawn });
  } catch (_err) {
    // A layer can disappear half-way. Start from a fresh list at the next change.
    index = null;
  }
}

/** A layer that was put somewhere else has other parents to watch from now on. */
function refreshWatch(here: Index): void {
  here.watch = {};
  here.items.forEach((it, i) => {
    if (!it.data || !it.a || !it.b || it.a.removed || it.b.removed) return;
    for (const end of [it.a, it.b]) {
      for (let n: BaseNode | null = end; n && n.type !== 'PAGE'; n = n.parent) (here.watch[n.id] = here.watch[n.id] || []).push(i);
    }
  });
}

function unfollow(): void {
  if (page) page.off('nodechange', onNodeChange);
  if (timer !== null) clearTimeout(timer);
  page = null;
  timer = null;
  index = null;
  changed = {};
}

/** Listen to the page that is open now, instead of the one that was. */
function follow(): void {
  unfollow();
  page = figma.currentPage;
  page.on('nodechange', onNodeChange);
  buildIndex().then(
    (built) => {
      if (following && page === figma.currentPage) index = built;
    },
    () => undefined,
  );
}

/** After an action of our own the list of connectors is out of date. */
function stale(): void {
  index = null;
}

/** The selected connectors, by themselves or through their label. */
async function pickedNodes(): Promise<string[]> {
  const out: string[] = [];
  for (const n of figma.currentPage.selection) {
    let node: SceneNode | null = n;
    const owner = n.getPluginData(LABEL);
    if (owner !== '') node = await liveNode(owner);
    if (!node || node.type !== 'VECTOR' || out.indexOf(node.id) !== -1) continue;
    const data = readData(node);
    if (data && (!data.self || data.self === node.id)) out.push(node.id);
  }
  return out;
}

export const flowsHandlers = {
  /** The selected layers in connection order, plus how many connectors this page already has. */
  'flows.selection': (): FlowSelection => {
    track();
    const all = reconcile();
    return { layers: all.slice(0, 60).map(layerOf), total: all.length, connectors: connectorsOnPage().length };
  },

  /** The layers in between the selected ones, which connectors would go around. At most 40, nearest first. */
  'flows.around': async (): Promise<Rect[]> => {
    const layers = reconcile().slice(0, 60);
    if (layers.length < 2) return [];
    const { boxes } = await boxesAround(layers, index ? index.known : {});
    const rects = layers.map(boxOf);
    const near: Rect[] = [];
    for (let i = 1; i < rects.length; i++) for (const box of boxesBetween(rects[i - 1], rects[i], boxes)) if (near.indexOf(box) === -1) near.push(box);
    return near.slice(0, 40);
  },

  /**
   * Connect the selected layers: each to the next, the first to all others, or all others to the last. A pair that is
   * already connected is restyled.
   */
  'flows.connect': (p: { mode: ConnectMode; style: FlowStyle }): Promise<{ created: number; updated: number }> => inTurn(async () => {
    track();
    const layers = reconcile();
    if (layers.length < 2) throw new Error('Select two or more layers to connect.');
    const items = await gather();
    const existing: Record<string, number> = {};
    items.forEach((it, i) => {
      if (it.data) existing[`${it.data.from}>${it.data.to}`] = i;
    });
    const style = completeStyle(p.style);
    const due: number[] = [];
    let created = 0;
    let updated = 0;
    for (const [i, j] of pairs(layers.length, p.mode)) {
      const a = layers[i];
      const b = layers[j];
      const old = existing[`${a.id}>${b.id}`];
      if (old !== undefined) {
        const it = items[old];
        items[old] = { node: it.node, a, b, data: Object.assign({}, it.data as FlowData, style) };
        due.push(old);
        updated++;
      } else {
        const node = figma.createVector();
        figma.currentPage.appendChild(node);
        due.push(items.length);
        items.push({ node, a, b, data: Object.assign({}, style, { from: a.id, to: b.id, labelId: '', a: [0, 0, 0, 0], b: [0, 0, 0, 0] }) });
        created++;
      }
    }
    await lay(items, due, [], {});
    stale();
    figma.commitUndo();
    return { created, updated };
  }),

  /** The connectors in the selection, with their style and what is around them. Null when there are none. */
  'flows.picked': async (): Promise<FlowPicked | null> => {
    const ids = await pickedNodes();
    if (ids.length === 0) return null;
    const items = (await gather()).filter((it) => it.data && it.a && it.b) as Array<{ node: VectorNode; data: FlowData; a: SceneNode; b: SceneNode }>;
    const chosen = items.filter((it) => ids.indexOf(it.node.id) !== -1).slice(0, 60);
    if (chosen.length === 0) return null;
    const ends: Record<string, boolean> = {};
    for (const it of chosen) ends[it.data.from] = ends[it.data.to] = true;
    const beside = items.filter((it) => chosen.indexOf(it) === -1 && (ends[it.data.from] || ends[it.data.to])).slice(0, 60);
    const layers: SceneNode[] = [];
    const place = (n: SceneNode): number => {
      for (let i = 0; i < layers.length; i++) if (layers[i].id === n.id) return i;
      return layers.push(n) - 1;
    };
    // Keep the order the connectors have on the page: it decides which of two equal ones comes first on a side.
    const shown = items.filter((it) => chosen.indexOf(it) !== -1 || beside.indexOf(it) !== -1);
    const links = shown.map((it) => ({ from: place(it.a), to: place(it.b), style: completeStyle(it.data), faint: chosen.indexOf(it) === -1 }));
    const others: Rect[] = [];
    if (chosen.some((it) => it.data.avoid === true)) {
      const known: Surroundings = index ? index.known : {};
      for (const it of chosen) {
        const { boxes } = await boxesAround([it.a, it.b], known);
        for (const box of boxesBetween(boxOf(it.a), boxOf(it.b), boxes)) {
          const isLayer = layers.some((n) => !rectChanged([box.x, box.y, box.w, box.h], boxOf(n)));
          if (!isLayer && others.indexOf(box) === -1 && others.length < 40) others.push(box);
        }
      }
    }
    const styles = chosen.map((it) => completeStyle(it.data));
    return { ids: chosen.map((it) => it.node.id), style: styles[0], mixed: mixedFields(styles), layers: layers.map(layerOf), links, others };
  },

  /** Change some settings of a number of connectors and keep the rest of each as it is. */
  'flows.restyle': (p: { ids: string[]; patch: Partial<FlowStyle> }): Promise<{ updated: number }> => inTurn(async () => {
    const items = await gather();
    const due: number[] = [];
    items.forEach((it, i) => {
      if (!it.data || !it.a || !it.b || p.ids.indexOf(it.node.id) === -1) return;
      it.data = Object.assign({}, it.data, p.patch);
      due.push(i);
    });
    if (due.length === 0) throw new Error('These connectors are no longer on this page.');
    await lay(items, due, [], {});
    stale();
    figma.commitUndo();
    return { updated: due.length };
  }),

  /** The connectors on this page by name, the ones that need attention first. At most 200. */
  'flows.list': async (): Promise<FlowItem[]> => {
    const rank = { cut: 0, moved: 1, ok: 2 };
    return (await gather())
      .map((it): FlowItem => {
        const style = completeStyle(it.data || {});
        // The names as they were when it was drawn, for an end that is gone.
        const names = it.node.name.replace(/^Flow: /, '').split(' to ');
        return {
          id: it.node.id,
          from: it.a ? it.a.name : names[0],
          to: it.b ? it.b.name : names.slice(1).join(' to '),
          label: style.label,
          color: style.color,
          state: !it.a || !it.b ? 'cut' : hasMoved(it) ? 'moved' : 'ok',
        };
      })
      .sort((p, q) => rank[p.state] - rank[q.state])
      .slice(0, 200);
  },

  /** Select a connector and bring it into view. */
  'flows.focus': (p: { id: string }): Promise<number> => focusNodes([p.id]),

  /** Count what a reroute would change, without changing anything. */
  'flows.scan': async (): Promise<FlowScan> => (await scan()).scan,

  /**
   * Redraw connectors whose ends moved, or with `all` every one of them, which also takes in layers that now stand in
   * the way. Remove connectors that lost an end, and labels that lost their connector.
   */
  'flows.reroute': (p?: { all?: boolean }): Promise<{ rerouted: number; removed: number; strayLabels: number }> => inTurn(async () => {
    const found = await scan();
    const due = p && p.all ? found.items.map((_, i) => i) : found.moved;
    const laid = await lay(found.items, due, [], {});
    for (const node of found.dead) if (!node.removed) node.remove();
    if (laid.drawn.length > 0 || found.dead.length > 0) figma.commitUndo();
    stale();
    return { rerouted: laid.drawn.length, removed: found.scan.missing, strayLabels: found.scan.strayLabels };
  }),

  /** Switch following on or off. The panel switches it off when it closes; closing the plugin ends it as well. */
  'flows.follow': (p: { on: boolean }): { on: boolean } => {
    track();
    following = p.on;
    if (p.on) follow();
    else unfollow();
    return { on: following };
  },
};
