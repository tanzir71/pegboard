// Charts, sandbox side: builds a scene as named layers, redraws a chart that is already placed, and reads colours from
// the selection, the colour styles and the colour variables of the file.
import { rgbToHex } from '@ofp/shared';
import { firstSolid, insideInstance, pause } from '@ofp/sandbox';
import { finish, paint } from '../canvas';
import { type ColorLink } from '../lib/charts/color';
import type { LineMark, Mark, Scene, TextMark } from '../lib/charts/scene';

/** Plugin data on a chart frame: the saved chart, split because one entry holds 100 kB at most. */
const KEY = 'chart';
const PIECE = 80000;
/** Marks the groups this tool drew, so that layers a person adds to the frame are left alone. */
const PART = 'chartPart';
/** What the drawn layers looked like, to notice changes made by hand. */
const STAMP = 'chartStamp';
/** The background this tool gave the frame: a hex colour, or "none". */
const GROUND = 'chartGround';

export type ChartLinks = Record<string, ColorLink>;

type ChartFrame = FrameNode | ComponentNode;

interface Pens {
  fill: (node: GeometryMixin & MinimalFillsMixin, hex: string, opacity?: number) => Promise<void>;
  stroke: (node: GeometryMixin & MinimalStrokesMixin, hex: string) => Promise<void>;
}

/** Paint with the file's own styles and variables where a colour came from one, so the chart follows them later. */
async function pensFor(links: ChartLinks): Promise<Pens> {
  const variables: Record<string, Variable> = {};
  const styles: Record<string, string> = {};
  for (const hex of Object.keys(links)) {
    const link = links[hex];
    try {
      if (link.kind === 'variable') {
        const found = await figma.variables.getVariableByIdAsync(link.id);
        if (found) variables[hex] = found;
      } else {
        const found = await figma.getStyleByIdAsync(link.id);
        if (found && found.type === 'PAINT') styles[hex] = found.id;
      }
    } catch (_err) {
      // The style or variable is gone. The plain colour still draws.
    }
  }
  const solid = (hex: string, opacity = 1): SolidPaint => (variables[hex] ? figma.variables.setBoundVariableForPaint(paint(hex, opacity), 'color', variables[hex]) : paint(hex, opacity));
  return {
    fill: async (node, hex, opacity = 1) => {
      // A style has no opacity of its own per layer, so a tint takes the plain colour.
      if (styles[hex] && opacity === 1) await node.setFillStyleIdAsync(styles[hex]);
      else node.fills = [solid(hex, opacity)];
    },
    stroke: async (node, hex) => {
      if (styles[hex]) await node.setStrokeStyleIdAsync(styles[hex]);
      else node.strokes = [solid(hex)];
    },
  };
}

function drawLine(m: LineMark): LineNode {
  const node = figma.createLine();
  const dx = m.x2 - m.x1;
  const dy = m.y2 - m.y1;
  const length = Math.sqrt(dx * dx + dy * dy);
  node.resize(Math.max(0.01, length), 0);
  // A line layer runs along its own x axis, so turn that axis to point from the start to the end.
  const ux = length === 0 ? 1 : dx / length;
  const uy = length === 0 ? 0 : dy / length;
  // Figma paints a line layer wholly on the upper side of its axis, whatever its stroke alignment says. Half the weight
  // to the other side puts the middle of the stroke on the points.
  node.relativeTransform = [
    [ux, -uy, m.x1 - (uy * m.weight) / 2],
    [uy, ux, m.y1 + (ux * m.weight) / 2],
  ];
  node.strokeWeight = m.weight;
  if (m.dash) node.dashPattern = m.dash;
  if (m.cap) node.strokeCap = 'ROUND';
  return node;
}

function placeText(node: TextNode, m: TextMark): void {
  // The scene says which edge of the text sits on the point. The real size of the layer decides the rest. The alignment
  // holds that edge later too: when the text is edited, or when the font for another script arrives after the layer.
  node.textAlignHorizontal = m.anchor === 'middle' ? 'CENTER' : m.anchor === 'end' ? 'RIGHT' : 'LEFT';
  node.x = m.x - (m.anchor === 'middle' ? node.width / 2 : m.anchor === 'end' ? node.width : 0);
  node.y = m.y - (m.baseline === 'middle' ? node.height / 2 : m.baseline === 'bottom' ? node.height : 0);
}

async function drawMark(m: Mark, pens: Pens, parent: ChartFrame): Promise<SceneNode> {
  if (m.kind === 'text') {
    const node = figma.createText();
    node.fontName = { family: 'Inter', style: m.weight === 500 ? 'Medium' : 'Regular' };
    node.fontSize = m.size;
    node.characters = m.text;
    node.fills = [paint(m.color)];
    parent.appendChild(node);
    placeText(node, m);
    return node;
  }
  if (m.kind === 'line') {
    const node = drawLine(m);
    node.name = m.name;
    const at = node.relativeTransform;
    parent.appendChild(node);
    node.relativeTransform = at;
    await pens.stroke(node, m.color);
    return node;
  }
  if (m.kind === 'path') {
    const node = figma.createVector();
    parent.appendChild(node);
    node.name = m.name;
    node.vectorPaths = [{ windingRule: m.fill ? 'NONZERO' : 'NONE', data: m.d }];
    if (m.fill) await pens.fill(node, m.fill, m.opacity);
    else node.fills = [];
    if (m.stroke) {
      await pens.stroke(node, m.stroke);
      node.strokeWeight = m.weight || 1;
      node.strokeJoin = 'ROUND';
      node.strokeCap = 'ROUND';
      if (m.dash) node.dashPattern = m.dash;
    } else node.strokes = [];
    return node;
  }
  if (m.kind === 'rect') {
    const node = figma.createRectangle();
    parent.appendChild(node);
    node.name = m.name;
    node.resize(Math.max(0.01, m.w), Math.max(0.01, m.h));
    node.x = m.x;
    node.y = m.y;
    if (m.r) {
      node.topLeftRadius = m.r[0];
      node.topRightRadius = m.r[1];
      node.bottomRightRadius = m.r[2];
      node.bottomLeftRadius = m.r[3];
    }
    await pens.fill(node, m.fill, m.opacity);
    return node;
  }
  // A dot is a whole ellipse. A slice is an ellipse with an arc, which keeps its handles: it can be dragged wider later.
  const node = figma.createEllipse();
  parent.appendChild(node);
  node.name = m.name;
  node.resize(Math.max(0.01, m.r * 2), Math.max(0.01, m.r * 2));
  node.x = m.cx - m.r;
  node.y = m.cy - m.r;
  if (m.kind === 'arc') node.arcData = { startingAngle: m.start, endingAngle: m.end, innerRadius: m.inner };
  await pens.fill(node, m.fill, m.opacity);
  if (m.kind === 'dot' && m.ring) {
    node.strokes = [paint(m.ring)];
    node.strokeAlign = 'OUTSIDE';
    node.strokeWeight = 1.5;
  }
  return node;
}

/** Draw every group of a scene into the frame from `index` up. Returns how many layers that took. */
async function drawScene(scene: Scene, frame: ChartFrame, index: number, pens: Pens): Promise<number> {
  let made = 0;
  let at = index;
  for (const group of scene.groups) {
    const nodes: SceneNode[] = [];
    for (const m of group.marks) {
      nodes.push(await drawMark(m, pens, frame));
      made++;
      if (made % 200 === 0) await pause();
    }
    if (nodes.length === 0) continue;
    const g = figma.group(nodes, frame, at++);
    g.name = group.name;
    g.setPluginData(PART, '1');
  }
  return made;
}

const isPart = (node: SceneNode): boolean => node.getPluginData(PART) === '1';

/** Layers looked at for the stamp. It is read on every selection, so a huge chart only counts the rest. */
const STAMPED = 3000;

/** The colour of a layer as a word. A style or variable counts by itself, as its colour may change without anyone touching the chart. */
function inkOf(paints: ReadonlyArray<Paint> | PluginAPI['mixed'], style: string | PluginAPI['mixed']): string {
  if (typeof style === 'string' && style !== '') return style;
  const found = paints === figma.mixed ? undefined : (paints as ReadonlyArray<Paint>).filter((p): p is SolidPaint => p.type === 'SOLID' && p.visible !== false)[0];
  if (!found) return '';
  const bound = found.boundVariables && found.boundVariables.color;
  return bound ? bound.id : rgbToHex(found.color);
}

/** A short number for the names, texts and colours of the drawn layers. Sizes are left out, so resizing changes nothing. */
function stampOf(frame: ChartFrame): string {
  let hash = 2166136261;
  let count = 0;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  };
  const visit = (node: SceneNode) => {
    if (++count > STAMPED) return;
    feed(`${node.type}|${node.name}|${'fills' in node ? inkOf(node.fills, node.fillStyleId) : ''}|${'strokes' in node ? inkOf(node.strokes, node.strokeStyleId) : ''}`);
    if (node.type === 'TEXT') {
      feed(node.characters);
      if (node.fontName !== figma.mixed) feed((node.fontName as FontName).family + (node.fontName as FontName).style);
    }
    if ('children' in node) for (const kid of node.children) visit(kid);
  };
  let parts = 0;
  for (const kid of frame.children) {
    if (!isPart(kid)) continue;
    parts += 'children' in kid ? kid.children.length : 1;
    visit(kid);
  }
  return `${parts}-${(hash >>> 0).toString(36)}`;
}

function save(frame: ChartFrame, text: string): void {
  const pieces = Math.max(1, Math.ceil(text.length / PIECE));
  const had = parseInt(frame.getPluginData(KEY), 10) || 0;
  for (let i = 0; i < pieces; i++) frame.setPluginData(`${KEY}.${i}`, text.slice(i * PIECE, (i + 1) * PIECE));
  for (let i = pieces; i < had; i++) frame.setPluginData(`${KEY}.${i}`, '');
  frame.setPluginData(KEY, String(pieces));
}

function saved(node: BaseNode): string | null {
  const pieces = parseInt(node.getPluginData(KEY), 10) || 0;
  if (pieces === 0) return null;
  let text = '';
  for (let i = 0; i < pieces; i++) text += node.getPluginData(`${KEY}.${i}`);
  return text;
}

export interface PlacedChart {
  id: string;
  name: string;
  width: number;
  height: number;
  /** The chart as the panel wrote it. */
  saved: string;
  /** Whether the drawn layers were changed since. Drawing again replaces them. */
  edited: boolean;
  /** Part of an instance, which only its main component can change. */
  locked: boolean;
}

/** The chart that the selection is, or sits in. */
function selectedChart(): PlacedChart | null {
  const sel = figma.currentPage.selection;
  if (sel.length === 0) return null;
  let found: SceneNode | null = null;
  for (const start of sel.slice(0, 200)) {
    let node: BaseNode | null = start;
    while (node && node.type !== 'PAGE' && saved(node) === null) node = node.parent;
    if (!node || node.type === 'PAGE') return null;
    // Two charts at once would leave it open which one the panel shows.
    if (found && found.id !== node.id) return null;
    found = node as SceneNode;
  }
  if (!found) return null;
  const locked = (found.type !== 'FRAME' && found.type !== 'COMPONENT') || insideInstance(found);
  return {
    id: found.id,
    name: found.name,
    width: Math.round(found.width * 100) / 100,
    height: Math.round(found.height * 100) / 100,
    saved: saved(found) as string,
    edited: !locked && found.getPluginData(STAMP) !== stampOf(found as ChartFrame),
    locked,
  };
}

async function fonts(): Promise<void> {
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
  await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });
}

const groundOf = (frame: ChartFrame): string => {
  const fill = firstSolid(frame.fills);
  return fill ? rgbToHex({ r: fill.r, g: fill.g, b: fill.b }) : 'none';
};

export interface ColorSet {
  name: string;
  from: 'style' | 'variable';
  colors: Array<{ name: string; hex: string; id: string }>;
}

/** "Brand / Blue / 500" belongs to "Brand / Blue". A colour outside any folder goes with the rest of its kind. */
const folderOf = (name: string, loose: string): [string, string] => {
  const parts = name.split('/').map((p) => p.trim());
  const last = parts.pop() as string;
  return [parts.length > 0 ? parts.join(' / ') : loose, last];
};

export const chartsHandlers = {
  /** The solid fills of the selected layers, in order and without repeats, as a palette. */
  'charts.palette': (): string[] => {
    const out: string[] = [];
    for (const node of figma.currentPage.selection) {
      const fill = 'fills' in node ? firstSolid(node.fills) : null;
      if (!fill) continue;
      const hex = rgbToHex({ r: fill.r, g: fill.g, b: fill.b });
      if (out.indexOf(hex) === -1) out.push(hex);
    }
    if (out.length === 0) throw new Error('Select one or more layers with a solid fill to use their colours.');
    return out.slice(0, 12);
  },

  /** The colour styles and variables of the file, one set per folder. */
  'charts.colors': async (): Promise<ColorSet[]> => {
    const sets: ColorSet[] = [];
    const put = (name: string, from: ColorSet['from'], color: ColorSet['colors'][number]) => {
      let set = sets.filter((s) => s.name === name && s.from === from)[0];
      if (!set) {
        set = { name, from, colors: [] };
        sets.push(set);
      }
      if (set.colors.length < 24 && !set.colors.some((c) => c.hex === color.hex)) set.colors.push(color);
    };
    for (const style of await figma.getLocalPaintStylesAsync()) {
      const fill = firstSolid(style.paints);
      if (!fill) continue;
      const [folder, name] = folderOf(style.name, 'Colour styles');
      put(folder, 'style', { name, hex: rgbToHex({ r: fill.r, g: fill.g, b: fill.b }), id: style.id });
    }
    const collections = await figma.variables.getLocalVariableCollectionsAsync();
    const modes: Record<string, string> = {};
    for (const c of collections) modes[c.id] = c.defaultModeId;
    const variables = await figma.variables.getLocalVariablesAsync('COLOR');
    let seen = 0;
    for (const v of variables) {
      if (++seen % 200 === 0) await pause();
      // Follow aliases to the colour behind them. Ten steps is more than any real chain.
      let target: Variable | null = v;
      let value: VariableValue | undefined = v.valuesByMode[modes[v.variableCollectionId]];
      for (let i = 0; i < 10 && target && value && typeof value === 'object' && 'id' in value; i++) {
        target = await figma.variables.getVariableByIdAsync(value.id);
        if (!target) break;
        const mode: string = modes[target.variableCollectionId] || Object.keys(target.valuesByMode)[0];
        value = target.valuesByMode[mode];
      }
      // A colour with an opacity set beside it: the colour is what a palette needs.
      if (value && typeof value === 'object' && 'color' in value) value = value.color;
      if (!value || typeof value !== 'object' || !('r' in value)) continue;
      const [folder, name] = folderOf(v.name, 'Colour variables');
      put(folder, 'variable', { name, hex: rgbToHex({ r: value.r, g: value.g, b: value.b }), id: v.id });
    }
    return sets;
  },

  /** The placed chart that is selected, with what it was made from. */
  'charts.selected': (): PlacedChart | null => selectedChart(),

  /** Build the chart on the canvas from the scene the panel previewed, and keep the data with it. */
  'charts.draw': async (p: { scene: Scene; saved: string; links?: ChartLinks }): Promise<{ layers: number; id: string }> => {
    await fonts();
    const pens = await pensFor(p.links || {});
    const frame = figma.createFrame();
    frame.name = p.scene.name;
    frame.resize(Math.max(1, p.scene.width), Math.max(1, p.scene.height));
    frame.fills = p.scene.background ? [paint(p.scene.background)] : [];
    frame.clipsContent = false;
    const layers = await drawScene(p.scene, frame, 0, pens);
    save(frame, p.saved);
    frame.setPluginData(GROUND, p.scene.background || 'none');
    frame.setPluginData(STAMP, stampOf(frame));
    finish(frame);
    return { layers, id: frame.id };
  },

  /** Draw a placed chart again in its own frame. Name, place, parent and any layers added to it stay as they are. */
  'charts.update': async (p: { id: string; scene: Scene; saved: string; links?: ChartLinks }): Promise<{ layers: number }> => {
    const node = await figma.getNodeByIdAsync(p.id);
    if (!node || node.removed || saved(node) === null) throw new Error('That chart is no longer on the canvas. Insert it as a new one.');
    if ((node.type !== 'FRAME' && node.type !== 'COMPONENT') || insideInstance(node)) throw new Error('This chart is part of an instance. Open its main component to change it.');
    const frame = node;
    await fonts();
    const pens = await pensFor(p.links || {});
    const old = frame.children.filter(isPart);
    const index = old.length > 0 ? frame.children.indexOf(old[0]) : 0;
    // Auto layout would line the parts up in a row.
    if (frame.layoutMode !== 'NONE') frame.layoutMode = 'NONE';
    if (Math.abs(frame.width - p.scene.width) > 0.01 || Math.abs(frame.height - p.scene.height) > 0.01) frame.resize(Math.max(1, p.scene.width), Math.max(1, p.scene.height));
    // The new layers go in first, so a failure part of the way leaves the old chart whole.
    const layers = await drawScene(p.scene, frame, index, pens);
    // A layer that is about to go may be the selected one. The chart takes over, so the panel stays on it.
    const inside = figma.currentPage.selection.some((s) => {
      for (let n: BaseNode | null = s; n; n = n.parent) if (old.some((part) => part.id === (n as BaseNode).id)) return true;
      return false;
    });
    for (const part of old) if (!part.removed) part.remove();
    if (inside) figma.currentPage.selection = [frame];
    // A background that was changed by hand is the person's own.
    const ground = p.scene.background || 'none';
    if (groundOf(frame) === frame.getPluginData(GROUND)) frame.fills = p.scene.background ? [paint(p.scene.background)] : [];
    frame.setPluginData(GROUND, ground);
    save(frame, p.saved);
    frame.setPluginData(STAMP, stampOf(frame));
    figma.commitUndo();
    return { layers };
  },
};
