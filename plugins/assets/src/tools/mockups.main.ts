// Mockups, sandbox side. A flat mockup is drawn here as native layers. The 3D views and the photos are drawn in the panel,
// which sends the finished picture; this half exports the frames, places the picture and keeps on it what it was made from,
// so it can be made again when a frame changes.
import { emit, insideInstance, pause, placeOnPage, solidPaint } from '@ofp/sandbox';
import { hexToRgb, rgbToHex, type RGB as Colour } from '@ofp/shared';
import { deviceGeometry, SHADE, fitCover, mockupName, screenSize, shellPalette, snapshotScale, type DeviceKind, type FitMode, type Part, type ShellPalette } from '../lib/devices';
import { contains, readingOrder } from '../lib/layout';
import { readRecipe } from '../lib/mockupPlan';
import type { Radii } from '../lib/svg';
import { clampTilt, placeTilted, tiltedBounds } from '../lib/tilt';

export interface FrameInfo {
  id: string;
  name: string;
  width: number;
  height: number;
}

export interface PhotoInfo extends FrameInfo {
  /** The same for the same picture in the same crop, wherever the layer is. */
  key: string;
  /** Pixels of the picture itself. */
  pixels: { width: number; height: number };
}

/** A mockup this tool placed before. */
export interface PlacedInfo {
  id: string;
  name: string;
  mode: 'solid' | 'photo' | 'flat';
  recipe: string;
  /** The frames in it that are still in the file, and how many are gone. */
  sources: FrameInfo[];
  missing: number;
}

export interface SourceInfo {
  ok: boolean;
  id: string;
  name: string;
  width: number;
  height: number;
  /** What to select instead, when ok is false. */
  reason: string;
  /** Up to three selected frames in reading order, for views with more than one device. */
  frames?: FrameInfo[];
  /** A selected layer with a picture in it. */
  photo?: PhotoInfo | null;
  /** Selected mockups. */
  placed?: PlacedInfo[];
}

export interface BuildParams {
  device: DeviceKind;
  /** Shell colour as hex. */
  shell: string;
  fit: FitMode;
  /** True: a live copy of the frame's layers. False: a PNG snapshot. */
  live: boolean;
  /** Backdrop colour as hex, or null for none. */
  backdrop: string | null;
  /** Degrees, -30 to 30. */
  tilt: number;
  /** What the panel needs to show these settings again. */
  recipe?: string;
}

export interface BuildResult {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Export scale of the snapshot, or 0 for a live copy. */
  snapshotScale: number;
}

export interface PlaceParams {
  image: Uint8Array;
  /** The photo, when photo and screen go into one layer: it becomes the fill under the screen. */
  under?: Uint8Array;
  multiply?: boolean;
  /** 0 to 1. */
  opacity?: number;
  width: number;
  height: number;
  name: string;
  recipe: string;
  /** Ids of the frames in it. */
  sources: string[];
  /** Lay the picture over a photo that is already in the file. The box is in shares of the photo. */
  over?: { id: string; x: number; y: number; width: number; height: number };
}

export interface SwapParams {
  id: string;
  image: Uint8Array;
  width: number;
  height: number;
  recipe: string;
  multiply?: boolean;
  opacity?: number;
  /** Where a layer over a photo goes now. */
  over?: PlaceParams['over'];
}

type Source = FrameNode | ComponentNode | InstanceNode | GroupNode;

const SOURCE_TYPES = ['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP'];
const WHITE = { r: 1, g: 1, b: 1 };
const BLACK = { r: 0, g: 0, b: 0 };

/** On every mockup: the recipe, the ids of its frames and a print of how each of them looked. */
const MARK = 'pegboard-mockup';

interface Mark {
  recipe: string;
  sources: string[];
  prints: string[];
  /** Id of the layer this was written on. A duplicate carries the id of the layer it was copied from. */
  self?: string;
}

const isCopy = (node: SceneNode, mark: Mark): boolean => !!mark.self && mark.self !== node.id;

function readMark(node: SceneNode): Mark | null {
  const text = node.getPluginData(MARK);
  if (text === '') return null;
  try {
    const m = JSON.parse(text) as Partial<Mark>;
    if (typeof m.recipe !== 'string' || !Array.isArray(m.sources)) return null;
    return { recipe: m.recipe, sources: m.sources, prints: Array.isArray(m.prints) ? m.prints : [], self: typeof m.self === 'string' ? m.self : undefined };
  } catch (_err) {
    return null;
  }
}

/** A short print of how a layer looks: a hash of a small export. Two prints differ when the layer looks different. */
async function printOf(node: Source): Promise<string> {
  try {
    const value = Math.min(1, 160 / Math.max(node.width, node.height, 1));
    const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value }, useAbsoluteBounds: true });
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
    return `${bytes.length}-${(h >>> 0).toString(36)}`;
  } catch (_err) {
    return '';
  }
}

async function sourceById(id: string): Promise<Source | null> {
  const node = await figma.getNodeByIdAsync(id);
  return node && !node.removed && SOURCE_TYPES.indexOf(node.type) !== -1 ? (node as Source) : null;
}

async function writeMark(node: SceneNode, recipe: string, sources: string[], self = node.id): Promise<void> {
  const prints: string[] = [];
  for (const id of sources) {
    const source = await sourceById(id);
    prints.push(source ? await printOf(source) : '');
  }
  node.setPluginData(MARK, JSON.stringify({ recipe, sources, prints, self }));
}

/** What shows where a frame is clear, such as outside its own rounded corners: the colour it is filled with, else white. */
function groundOf(node: Source): Colour {
  const fills = 'fills' in node && Array.isArray(node.fills) ? (node.fills as ReadonlyArray<Paint>) : [];
  for (let i = fills.length - 1; i >= 0; i--) {
    const paint = fills[i];
    if (paint.visible === false) continue;
    return paint.type === 'SOLID' && (paint.opacity === undefined || paint.opacity === 1) ? paint.color : WHITE;
  }
  return WHITE;
}

const infoOf = (n: SceneNode): FrameInfo => ({ id: n.id, name: n.name, width: Math.round(n.width), height: Math.round(n.height) });

function imagePaint(node: SceneNode): ImagePaint | null {
  if (!('fills' in node) || !Array.isArray(node.fills)) return null;
  const fills = node.fills as ReadonlyArray<Paint>;
  for (let i = fills.length - 1; i >= 0; i--) {
    const paint = fills[i];
    if (paint.type === 'IMAGE' && paint.visible !== false && paint.imageHash) return paint;
  }
  return null;
}

/** A layer that is a picture: it has an image fill and nothing inside it that would be a design. */
function isPhoto(node: SceneNode): boolean {
  if (!imagePaint(node)) return false;
  return SOURCE_TYPES.indexOf(node.type) === -1 || ('children' in node && node.children.length === 0);
}

async function photoInfo(node: SceneNode): Promise<PhotoInfo | null> {
  const paint = imagePaint(node);
  if (!paint || !paint.imageHash) return null;
  const image = figma.getImageByHash(paint.imageHash);
  let pixels = { width: Math.round(node.width), height: Math.round(node.height) };
  try {
    if (image) pixels = await image.getSizeAsync();
  } catch (_err) {
    // The picture is still loading. The layer's own size will do.
  }
  return { ...infoOf(node), key: `${paint.imageHash}/${Math.round((node.width / Math.max(1, node.height)) * 100)}`, pixels };
}

/** The photo under a duplicated screen: the topmost picture below it in the same parent that holds its middle. The screen
 * itself still names the photo it was copied from. */
function photoBelow(node: SceneNode): SceneNode | null {
  const at = node.absoluteBoundingBox;
  if (!at || !node.parent || !('children' in node.parent)) return null;
  const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2, width: 0, height: 0 };
  let found: SceneNode | null = null;
  for (const kid of node.parent.children as ReadonlyArray<SceneNode>) {
    if (kid.id === node.id) break;
    const box = isPhoto(kid) && kid.getPluginData(MARK) === '' ? kid.absoluteBoundingBox : null;
    if (box && contains(box, middle)) found = kid;
  }
  return found;
}

const withOver = (recipe: string, over: string): string => JSON.stringify({ ...(JSON.parse(recipe) as object), over });

async function placedInfo(node: SceneNode): Promise<PlacedInfo | null> {
  const mark = readMark(node);
  const recipe = mark && readRecipe(mark.recipe);
  if (!mark || !recipe) return null;
  const sources: FrameInfo[] = [];
  let missing = 0;
  for (const id of mark.sources) {
    const source = await sourceById(id);
    if (source) sources.push(infoOf(source));
    else missing++;
  }
  const below = recipe.over && isCopy(node, mark) ? photoBelow(node) : null;
  return { id: node.id, name: node.name, mode: recipe.mode, recipe: below ? withOver(mark.recipe, below.id) : mark.recipe, sources, missing };
}

/** Multiplies two transforms: the right one is applied first. */
function multiply(a: Transform, b: Transform): Transform {
  const row = (r: readonly [number, number, number] | number[]): [number, number, number] => [r[0] * b[0][0] + r[1] * b[1][0], r[0] * b[0][1] + r[1] * b[1][1], r[0] * b[0][2] + r[1] * b[1][2] + r[2]];
  return [row(a[0] as number[]), row(a[1] as number[])];
}

function invert(m: Transform): Transform {
  const [[a, c, e], [b, d, f]] = m;
  const det = a * d - b * c || 1;
  return [[d / det, -c / det, (c * f - d * e) / det], [-b / det, a / det, (b * e - a * f) / det]];
}

/** Puts a layer over part of a photo, right above it in the same parent when that can be edited, else on the page. */
function layOver(node: RectangleNode, photo: SceneNode, box: { x: number; y: number; width: number; height: number }): boolean {
  const at = photo.absoluteBoundingBox || { x: photo.absoluteTransform[0][2], y: photo.absoluteTransform[1][2], width: photo.width, height: photo.height };
  node.resize(Math.max(0.01, box.width * at.width), Math.max(0.01, box.height * at.height));
  const spot: Transform = [[1, 0, at.x + box.x * at.width], [0, 1, at.y + box.y * at.height]];
  const parent = photo.parent;
  const open = !!parent && 'insertChild' in parent && parent.type !== 'INSTANCE' && !insideInstance(photo);
  if (!open || !parent || !('insertChild' in parent)) {
    figma.currentPage.appendChild(node);
    node.relativeTransform = spot;
    return false;
  }
  if (node.parent !== parent) parent.insertChild(parent.children.indexOf(photo) + 1, node);
  if ('layoutMode' in parent && parent.layoutMode !== 'NONE') node.layoutPositioning = 'ABSOLUTE';
  // Groups and pages do not move their children; every other parent does.
  let holder: BaseNode | null = parent;
  while (holder && (holder.type === 'GROUP' || holder.type === 'BOOLEAN_OPERATION')) holder = holder.parent;
  node.relativeTransform = holder && holder.type !== 'PAGE' && 'absoluteTransform' in holder ? multiply(invert(holder.absoluteTransform), spot) : spot;
  return true;
}

function picturePaint(bytes: Uint8Array, blend = false): ImagePaint {
  let hash: string;
  try {
    hash = figma.createImage(bytes).hash;
  } catch (_err) {
    throw new Error('Figma could not read the finished picture. Try a smaller size.');
  }
  return { type: 'IMAGE', imageHash: hash, scaleMode: 'FILL', blendMode: blend ? 'MULTIPLY' : 'NORMAL' };
}

/** Selected layers sorted by what they are here. A mockup is never a frame for another mockup, and a picture is a photo. */
function sortSelection(): { frames: Source[]; photo: SceneNode | null; placed: SceneNode[] } {
  const frames: Source[] = [];
  const placed: SceneNode[] = [];
  let photo: SceneNode | null = null;
  for (const node of figma.currentPage.selection) {
    if (node.getPluginData(MARK) !== '') placed.push(node);
    else if (isPhoto(node)) photo = photo || node;
    else if (SOURCE_TYPES.indexOf(node.type) !== -1 && node.width >= 1 && node.height >= 1) frames.push(node as Source);
  }
  return { frames, photo, placed };
}

function readSource(): { node: Source | null; reason: string } {
  const selection = figma.currentPage.selection.filter((n) => n.getPluginData(MARK) === '');
  if (selection.length === 0 && figma.currentPage.selection.length > 0) return { node: null, reason: 'Select a frame to make a new one.' };
  if (selection.length === 0) return { node: null, reason: 'Select the frame to put in the device.' };
  if (selection.length > 1) return { node: null, reason: 'Select one frame at a time.' };
  const node = selection[0];
  if (SOURCE_TYPES.indexOf(node.type) === -1) return { node: null, reason: 'Select a frame, component, instance or group.' };
  if (node.width < 1 || node.height < 1) return { node: null, reason: 'That layer is too small to put in a device.' };
  return { node: node as Source, reason: '' };
}

function setRadii(node: RectangleNode | FrameNode, radii: Radii): void {
  node.topLeftRadius = radii[0];
  node.topRightRadius = radii[1];
  node.bottomRightRadius = radii[2];
  node.bottomLeftRadius = radii[3];
}

const SCALE: Constraints = { horizontal: 'SCALE', vertical: 'SCALE' };

/** A fold is only a shade over the picture and an edge only a line around it; everything else has a colour of its own. */
function partPaints(part: Part, palette: ShellPalette): SolidPaint[] {
  if (part.role === 'edge') return [];
  return [part.role === 'fold' ? solidPaint(BLACK, SHADE) : solidPaint(palette[part.role])];
}

function drawPart(parent: FrameNode, part: Part, palette: ShellPalette): void {
  const node = part.shape === 'ellipse' ? figma.createEllipse() : figma.createRectangle();
  parent.appendChild(node);
  node.name = part.name;
  node.x = part.x;
  node.y = part.y;
  node.resize(part.width, part.height);
  if (node.type === 'RECTANGLE') setRadii(node, part.radii);
  node.fills = partPaints(part, palette);
  if (part.outline > 0) {
    node.strokes = [part.role === 'edge' ? solidPaint(BLACK, SHADE) : solidPaint(palette.line)];
    node.strokeWeight = part.outline;
    node.strokeAlign = 'INSIDE';
  }
  node.constraints = SCALE;
}

/** A copy of the source that can live inside the screen: an instance for a component, a clone for everything else. */
function liveCopy(source: Source): SceneNode {
  return source.type === 'COMPONENT' ? source.createInstance() : source.clone();
}

/** Mockups looked at in one go. */
const MAX_PLACED = 40;
/** Pixels in one export: a page 2,400 wide and 16,000 long still fits. */
const MAX_PIXELS = 40000000;

/** Puts the frame on the screen: a copy of its layers, or a PNG. Returns the scale of the PNG, or 0. */
async function fillScreen(screen: FrameNode, source: Source, live: boolean): Promise<number> {
  // A snapshot shows the layer as it renders, so it is measured by its box on the page. A live copy is laid in unrotated.
  const box = live ? null : source.absoluteBoundingBox;
  const content = box ? { width: box.width, height: box.height } : { width: source.width, height: source.height };
  const fit = fitCover(content, screen);
  screen.fills = [solidPaint(groundOf(source))];
  if (live) {
    const copy = liveCopy(source);
    screen.appendChild(copy);
    copy.locked = false;
    if ('rescale' in copy && Math.abs(fit.scale - 1) > 0.0001) copy.rescale(Math.max(0.01, fit.scale));
    copy.relativeTransform = [[1, 0, fit.x], [0, 1, fit.y]];
    return 0;
  }
  const scale = snapshotScale(content.width, content.height);
  const bytes = await source.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, useAbsoluteBounds: true });
  const image = figma.createImage(bytes);
  const shot = figma.createRectangle();
  screen.appendChild(shot);
  shot.name = 'Snapshot';
  shot.x = fit.x;
  shot.y = fit.y;
  shot.resize(fit.width, fit.height);
  shot.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
  shot.constraints = SCALE;
  return scale;
}

export const mockupsHandlers = {
  /** What is selected, so the panel can preview the right proportions. */
  'mockups.source': async (): Promise<SourceInfo> => {
    const { node, reason } = readSource();
    const sorted = sortSelection();
    const boxes = sorted.frames.slice(0, 200).map((f) => {
      const at = f.absoluteBoundingBox || { x: f.x, y: f.y, width: f.width, height: f.height };
      return { x: at.x, y: at.y, width: at.width, height: at.height, node: f };
    });
    const frames = readingOrder(boxes).slice(0, 3).map((b) => infoOf(b.node));
    const placed: PlacedInfo[] = [];
    for (const one of sorted.placed.slice(0, MAX_PLACED)) {
      const info = await placedInfo(one);
      if (info) placed.push(info);
    }
    const more = { frames, photo: sorted.photo ? await photoInfo(sorted.photo) : null, placed };
    if (!node) return { ok: false, id: '', name: '', width: 0, height: 0, reason, ...more };
    return { ok: true, ...infoOf(node), reason: '', ...more };
  },

  /** The photo of a layer as it looks on the page, or the photo under a mockup made in one layer. */
  'mockups.photo': async (p: { id: string; under?: boolean }): Promise<{ bytes: Uint8Array } | null> => {
    const node = await figma.getNodeByIdAsync(p.id);
    if (!node || node.removed || !('exportAsync' in node) || !('fills' in node)) return null;
    if (p.under) {
      const first = Array.isArray(node.fills) ? (node.fills as ReadonlyArray<Paint>)[0] : null;
      const image = first && first.type === 'IMAGE' && first.imageHash ? figma.getImageByHash(first.imageHash) : null;
      return image ? { bytes: await image.getBytesAsync() } : null;
    }
    const info = await photoInfo(node as SceneNode);
    if (!info) return null;
    const value = Math.max(0.01, Math.min(Math.max(1, info.pixels.width / node.width, info.pixels.height / node.height), 4096 / Math.max(node.width, node.height)));
    return { bytes: await (node as SceneNode).exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value }, useAbsoluteBounds: true }) };
  },

  /** Which of these mockups show a frame that looks different now. */
  'mockups.check': async (ids: string[]): Promise<Array<{ id: string; changed: boolean }>> => {
    const out: Array<{ id: string; changed: boolean }> = [];
    for (const id of ids.slice(0, MAX_PLACED)) {
      const node = await figma.getNodeByIdAsync(id);
      const mark = node && !node.removed ? readMark(node as SceneNode) : null;
      if (!mark) continue;
      let changed = false;
      for (let i = 0; i < mark.sources.length && !changed; i++) {
        const source = await sourceById(mark.sources[i]);
        const now = source ? await printOf(source) : '';
        changed = now !== '' && !!mark.prints[i] && now !== mark.prints[i];
      }
      out.push({ id, changed });
      await pause();
    }
    return out;
  },

  /** Places a finished picture as one layer: a new one on the page, or over a photo. */
  'mockups.place': async (p: PlaceParams): Promise<{ id: string; name: string; width: number; height: number; beside: boolean }> => {
    const photo = p.over ? await figma.getNodeByIdAsync(p.over.id) : null;
    if (p.over && (!photo || photo.removed)) throw new Error('The photo layer is no longer in the file. Put the screen and the photo in one layer instead.');
    const paint = picturePaint(p.image, p.multiply && !p.over);
    const under = p.under ? picturePaint(p.under) : null;
    const node = figma.createRectangle();
    node.name = p.name;
    let beside = false;
    if (under) node.fills = [under, { ...paint, opacity: p.opacity === undefined ? 1 : p.opacity }];
    else {
      node.fills = [paint];
      if (p.opacity !== undefined) node.opacity = p.opacity;
    }
    if (photo && p.over) {
      if (p.multiply) node.blendMode = 'MULTIPLY';
      beside = !layOver(node, photo as SceneNode, p.over);
    } else {
      node.resize(Math.max(1, p.width), Math.max(1, p.height));
      placeOnPage(node);
    }
    await writeMark(node, p.recipe, p.sources);
    figma.currentPage.selection = [node];
    figma.commitUndo();
    return { id: node.id, name: node.name, width: Math.round(node.width), height: Math.round(node.height), beside };
  },

  /** Puts a new picture into a mockup that is already placed. It keeps its place, its width and its other fills. The panel calls
   * mockups.commit when all of them are done, so a whole update is one undo step. */
  'mockups.swap': async (p: SwapParams): Promise<{ ok: boolean; reason: string }> => {
    const node = await figma.getNodeByIdAsync(p.id);
    if (!node || node.removed) return { ok: false, reason: 'The mockup is no longer in the file.' };
    const mark = readMark(node as SceneNode);
    if (node.type !== 'RECTANGLE' || !mark) return { ok: false, reason: 'The layer is no longer a mockup.' };
    const paint = picturePaint(p.image, p.multiply && !p.over);
    const copy = isCopy(node, mark);
    let recipe = p.recipe;
    // A copy with no photo under it stays where it is, and stays a copy.
    let self: string | undefined = copy && p.over ? mark.self : node.id;
    try {
      const fills = Array.isArray(node.fills) ? (node.fills as Paint[]).slice() : [];
      if (fills.length > 1) node.fills = [...fills.slice(0, -1), { ...paint, opacity: p.opacity === undefined ? 1 : p.opacity }];
      else {
        node.fills = [paint];
        if (p.opacity !== undefined) node.opacity = p.opacity;
      }
      const photo = !p.over ? null : copy ? photoBelow(node) : await figma.getNodeByIdAsync(p.over.id);
      if (p.over && photo && !photo.removed) {
        node.blendMode = p.multiply ? 'MULTIPLY' : 'PASS_THROUGH';
        // Layers in an instance keep the place their component gives them.
        if (!insideInstance(node)) layOver(node, photo as SceneNode, p.over);
        recipe = withOver(recipe, photo.id);
        self = node.id;
      } else if (!p.over) {
        const height = (node.width * p.height) / Math.max(1, p.width);
        if (Math.abs(height - node.height) > 0.5) node.resize(node.width, height);
      }
    } catch (_err) {
      return { ok: false, reason: 'The layer does not allow its fill to be changed.' };
    }
    await writeMark(node, recipe, mark.sources, self);
    return { ok: true, reason: '' };
  },

  /** Takes a new snapshot, or a new live copy, for flat mockups. */
  'mockups.refresh': async (id: string): Promise<{ ok: boolean; reason: string }> => {
    const root = await figma.getNodeByIdAsync(id);
    const mark = root && !root.removed ? readMark(root as SceneNode) : null;
    if (!root || root.type !== 'FRAME' || !mark) return { ok: false, reason: 'The mockup is no longer in the file.' };
    const source = await sourceById(mark.sources[0]);
    if (!source) return { ok: false, reason: 'Its frame is no longer in the file.' };
    const screen = root.findOne((n) => n.type === 'FRAME' && n.name === 'Screen') as FrameNode | null;
    if (!screen) return { ok: false, reason: 'Its screen layer was removed or renamed.' };
    const live = !screen.children.some((n) => n.name === 'Snapshot');
    const old = screen.children.slice();
    try {
      await fillScreen(screen, source, live);
    } catch (_err) {
      return { ok: false, reason: 'Figma could not export its frame.' };
    }
    for (const n of old) n.remove();
    await writeMark(root, mark.recipe, mark.sources);
    return { ok: true, reason: '' };
  },

  'mockups.commit': (): void => {
    figma.commitUndo();
  },

  /** A frame as a PNG about `width` pixels wide, and the colour behind it: the one with this id, or the selected one. Null
   * when there is nothing to draw. Changes nothing. */
  'mockups.thumb': async (p?: { id?: string; width?: number }): Promise<{ id: string; bytes: Uint8Array; ground?: string } | null> => {
    const node = p && p.id ? await sourceById(p.id) : readSource().node;
    if (!node) return null;
    const w = Math.max(1, node.width);
    const h = Math.max(1, node.height);
    // At most four times its size, and never more pixels than the panel can hold.
    const value = Math.max(0.01, Math.min(4, ((p && p.width) || 720) / w, Math.sqrt(MAX_PIXELS / (w * h)), 8192 / Math.max(w, h)));
    try {
      return { id: node.id, ground: rgbToHex(groundOf(node)), bytes: await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value }, useAbsoluteBounds: true }) };
    } catch (_err) {
      // Figma cannot export an empty or fully hidden layer. The panel then shows the device with an empty screen.
      return null;
    }
  },

  'mockups.build': async (p: BuildParams): Promise<BuildResult> => {
    const { node: source, reason } = readSource();
    if (!source) throw new Error(reason);
    const tilt = clampTilt(p.tilt);

    // A snapshot shows the layer as it renders, so it is measured by its box on the page. A live copy is laid in unrotated.
    const box = p.live ? null : source.absoluteBoundingBox;
    const content = box ? { width: box.width, height: box.height } : { width: source.width, height: source.height };
    const screenBox = screenSize(p.device, content.width, content.height, p.fit);
    const geometry = deviceGeometry(p.device, screenBox.width, screenBox.height);
    const palette = shellPalette(p.shell);

    const device = figma.createFrame();
    device.name = 'Device';
    device.fills = [];
    device.clipsContent = false;
    device.resize(geometry.width, geometry.height);
    for (const part of geometry.parts) drawPart(device, part, palette);

    const screen = figma.createFrame();
    device.appendChild(screen);
    screen.name = 'Screen';
    screen.x = geometry.screen.x;
    screen.y = geometry.screen.y;
    screen.resize(geometry.screen.width, geometry.screen.height);
    setRadii(screen, geometry.screen.radii);
    screen.clipsContent = true;
    screen.constraints = SCALE;
    for (const part of geometry.over || []) drawPart(device, part, palette);
    emit('mockups.progress', { value: 0.25 });

    let exportScale = 0;
    try {
      exportScale = await fillScreen(screen, source, p.live);
      emit('mockups.progress', { value: 0.8 });
    } catch (err) {
      device.remove();
      throw new Error(p.live ? 'Figma could not copy that frame into the device.' : `Figma could not take a snapshot of that frame. ${err instanceof Error ? err.message : ''}`.trim());
    }

    // The outer frame holds the backdrop and gives the tilted device a plain, upright bounding box.
    const backdrop = p.backdrop ? hexToRgb(p.backdrop) : null;
    const bounds = tiltedBounds(geometry.width, geometry.height, tilt);
    const pad = backdrop ? Math.round(Math.max(bounds.width, bounds.height) * 0.1) : 0;
    const root = figma.createFrame();
    root.name = mockupName(p.device, source.name);
    root.fills = backdrop ? [solidPaint(backdrop)] : [];
    root.clipsContent = !!backdrop;
    root.resize(Math.ceil(bounds.width) + pad * 2, Math.ceil(bounds.height) + pad * 2);
    root.appendChild(device);
    device.relativeTransform = placeTilted(geometry.width, geometry.height, tilt, pad, pad);

    placeOnPage(root);
    if (p.recipe) await writeMark(root, p.recipe, [source.id]);
    figma.currentPage.selection = [root];
    figma.commitUndo();
    emit('mockups.progress', { value: 1 });
    return { id: root.id, name: root.name, width: Math.round(root.width), height: Math.round(root.height), snapshotScale: exportScale };
  },
};
