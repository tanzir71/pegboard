// Flows, sandbox side: draws connectors between layers as vectors and reroutes them when their ends move.
import { loadFonts, pageOf } from '@ofp/sandbox';
import { pagePaint, paint } from '../canvas';
import type { Rect } from '../lib/geometry';
import { pairs, rectChanged, route, type Route, type RouteStyle } from '../lib/routing';

export type CapChoice = 'none' | 'arrow' | 'triangle';
export type DashChoice = 'solid' | 'dashed' | 'dotted';

export interface FlowStyle {
  style: RouteStyle;
  start: CapChoice;
  end: CapChoice;
  weight: number;
  color: string;
  dash: DashChoice;
  label: string;
}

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
}

const CAPS: Record<CapChoice, StrokeCap> = { none: 'NONE', arrow: 'ARROW_LINES', triangle: 'ARROW_EQUILATERAL' };

// The order layers were selected in. Figma does not promise an order for the selection, so it is tracked here.
let order: string[] = [];
let tracking = false;

function isOurs(node: SceneNode): boolean {
  return node.getPluginData(FLOW) !== '' || node.getPluginData(LABEL) !== '';
}

function boxOf(node: SceneNode): Rect {
  const b = node.absoluteBoundingBox;
  if (b) return { x: b.x, y: b.y, w: b.width, h: b.height };
  const t = node.absoluteTransform;
  return { x: t[0][2], y: t[1][2], w: node.width, h: node.height };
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
  });
}

function connectorsOnPage(): VectorNode[] {
  return figma.currentPage.findAllWithCriteria({ types: ['VECTOR'], pluginData: { keys: [FLOW] } });
}

function readData(node: SceneNode): FlowData | null {
  try {
    const data = JSON.parse(node.getPluginData(FLOW)) as FlowData;
    return data && typeof data.from === 'string' && typeof data.to === 'string' ? data : null;
  } catch (_err) {
    return null;
  }
}

/** A layer by id, if it still exists on the current page. */
async function liveNode(id: string): Promise<SceneNode | null> {
  if (!id) return null;
  const n = await figma.getNodeByIdAsync(id);
  if (!n || n.removed || n.type === 'PAGE' || n.type === 'DOCUMENT') return null;
  return pageOf(n) === figma.currentPage ? (n as SceneNode) : null;
}

function dashPattern(dash: DashChoice, weight: number): number[] {
  if (dash === 'dashed') return [weight * 4, weight * 3];
  if (dash === 'dotted') return [weight, weight * 2];
  return [];
}

/** Write a route into a connector. Vertices are in page coordinates, with the vector reset to the page origin. */
async function drawRoute(vector: VectorNode, r: Route, style: FlowStyle): Promise<void> {
  // A connector dragged into a frame would read these coordinates against that frame, so bring it back to the page.
  if (vector.parent !== figma.currentPage) figma.currentPage.appendChild(vector);
  vector.relativeTransform = [
    [1, 0, 0],
    [0, 1, 0],
  ];
  const last = r.points.length - 1;
  const vertices: VectorVertex[] = r.points.map((p, i) => ({
    x: p.x,
    y: p.y,
    strokeCap: i === 0 ? CAPS[style.start] : i === last ? CAPS[style.end] : 'NONE',
    strokeJoin: 'ROUND' as StrokeJoin,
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

/** Create, move or remove the label of a connector. Returns the label's id, or '' when there is none. */
async function syncLabel(connector: VectorNode, data: FlowData, r: Route): Promise<string> {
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
    // The page colour behind the text hides the stretch of line the label sits on.
    frame.fills = [pagePaint()];
    frame.appendChild(textNode);
    figma.currentPage.appendChild(frame);
  }
  if (textNode.characters !== data.label && (await loadFonts(textNode))) textNode.characters = data.label;
  textNode.fills = [paint(data.color)];
  if (frame.parent !== figma.currentPage) figma.currentPage.appendChild(frame);
  frame.name = `Flow label: ${data.label}`;
  frame.setPluginData(LABEL, connector.id);
  frame.x = r.mid.x - frame.width / 2;
  frame.y = r.mid.y - frame.height / 2;
  return frame.id;
}

/** `twoWay` when b is also connected back to a, so the two connectors keep out of each other's way. */
async function draw(vector: VectorNode, a: SceneNode, b: SceneNode, style: FlowStyle, labelId: string, twoWay: boolean): Promise<void> {
  const boxA = boxOf(a);
  const boxB = boxOf(b);
  const r = route(boxA, boxB, style.style, twoWay);
  await drawRoute(vector, r, style);
  vector.name = `Flow: ${a.name} to ${b.name}`;
  const data: FlowData = {
    style: style.style,
    start: style.start,
    end: style.end,
    weight: style.weight,
    color: style.color,
    dash: style.dash,
    label: style.label,
    from: a.id,
    to: b.id,
    labelId,
    a: [boxA.x, boxA.y, boxA.w, boxA.h],
    b: [boxB.x, boxB.y, boxB.w, boxB.h],
  };
  data.labelId = await syncLabel(vector, data, r);
  vector.setPluginData(FLOW, JSON.stringify(data));
}

interface Moved {
  node: VectorNode;
  data: FlowData;
  a: SceneNode;
  b: SceneNode;
  twoWay: boolean;
}

async function scan(): Promise<{ scan: FlowScan; moved: Moved[]; dead: SceneNode[] }> {
  const all = connectorsOnPage();
  const moved: Moved[] = [];
  const ways: Record<string, boolean> = {};
  for (const node of all) {
    const data = readData(node);
    if (data) ways[`${data.from}>${data.to}`] = true;
  }
  const dead: SceneNode[] = [];
  let missing = 0;
  const alive: Record<string, boolean> = {};
  for (const node of all) {
    const data = readData(node);
    const a = data ? await liveNode(data.from) : null;
    const b = data ? await liveNode(data.to) : null;
    if (!data || !a || !b) {
      missing++;
      dead.push(node);
      const label = data ? await liveNode(data.labelId) : null;
      if (label) dead.push(label);
      continue;
    }
    alive[node.id] = true;
    if (rectChanged(data.a, boxOf(a)) || rectChanged(data.b, boxOf(b))) moved.push({ node, data, a, b, twoWay: !!ways[`${data.to}>${data.from}`] });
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
  return { scan: { total: all.length, moved: moved.length, missing, strayLabels }, moved, dead };
}

export const flowsHandlers = {
  /** The selected layers in connection order, plus how many connectors this page already has. */
  'flows.selection': (): FlowSelection => {
    track();
    const all = reconcile();
    const layers = all
      .slice(0, 60)
      .map((n) => {
        const b = boxOf(n);
        return { id: n.id, name: n.name, x: b.x, y: b.y, w: b.w, h: b.h };
      });
    return { layers, total: all.length, connectors: connectorsOnPage().length };
  },

  /** Connect the selected layers, each to the next or the first to all others. A pair that is already connected is restyled. */
  'flows.connect': async (p: { mode: 'chain' | 'hub'; style: FlowStyle }): Promise<{ created: number; updated: number }> => {
    track();
    const layers = reconcile();
    if (layers.length < 2) throw new Error('Select two or more layers to connect.');
    const existing: Record<string, VectorNode> = {};
    for (const node of connectorsOnPage()) {
      const data = readData(node);
      if (data) existing[`${data.from}>${data.to}`] = node;
    }
    let created = 0;
    let updated = 0;
    for (const [i, j] of pairs(layers.length, p.mode)) {
      const a = layers[i];
      const b = layers[j];
      const old = existing[`${a.id}>${b.id}`];
      const back = existing[`${b.id}>${a.id}`];
      if (old) {
        const data = readData(old);
        await draw(old, a, b, p.style, data ? data.labelId : '', !!back);
        updated++;
      } else {
        const vector = figma.createVector();
        figma.currentPage.appendChild(vector);
        await draw(vector, a, b, p.style, '', !!back);
        created++;
        // The one that was already there moves over to its own side.
        const data = back ? readData(back) : null;
        if (back && data) await draw(back, b, a, data, data.labelId, true);
      }
    }
    figma.commitUndo();
    return { created, updated };
  },

  /** Count what a reroute would change, without changing anything. */
  'flows.scan': async (): Promise<FlowScan> => (await scan()).scan,

  /** Redraw connectors whose ends moved; remove connectors that lost an end, and labels that lost their connector. */
  'flows.reroute': async (): Promise<{ rerouted: number; removed: number; strayLabels: number }> => {
    const found = await scan();
    for (const item of found.moved) await draw(item.node, item.a, item.b, item.data, item.data.labelId, item.twoWay);
    for (const node of found.dead) if (!node.removed) node.remove();
    if (found.moved.length > 0 || found.dead.length > 0) figma.commitUndo();
    return { rerouted: found.moved.length, removed: found.scan.missing, strayLabels: found.scan.strayLabels };
  },
};
