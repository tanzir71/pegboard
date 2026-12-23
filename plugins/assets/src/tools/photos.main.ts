// Photos, sandbox side: fills layers with the pictures the panel fetched, or places them as new layers, and keeps on every
// layer which photo it holds, so the credit can follow when the photo is replaced.
import { insideInstance, solidPaint } from '@ofp/sandbox';
import { creditLine, creditName, type FreePhoto } from '../lib/freePhotos';
import { besideRight, centreOn, contains, overlaps } from '../lib/layout';
import { fillTargets, fillWithImage, type Targets } from '../sandbox/targets';

/** No credit, in the layer's name, or as a text layer under the photo (on it, where there is no room below). */
export type CreditMode = 'none' | 'name' | 'text';
export type PhotoFacts = Pick<FreePhoto, 'id' | 'source' | 'title' | 'creator' | 'site' | 'license' | 'page'>;

const MARK = 'pegboard-photo';
/** On a credit text: the id of its photo. */
const CREDIT = 'pegboard-credit';
/** On the light ground behind a credit that lies on its photo. */
const CHIP = 'pegboard-credit-ground';
const FONT: FontName = { family: 'Inter', style: 'Regular' };

interface Mark extends PhotoFacts {
  /** Id of the credit text under the photo, or ''. */
  text: string;
  /** Id of the layer this was written on. A duplicate carries the id of the layer it was copied from. */
  self?: string;
}

export interface PhotoTargets extends Targets {
  /** Ids of the selected layers that already hold a photo from this tool, with what is in them. */
  holding: Array<{ id: string; title: string; creator: string; site: string; license: string }>;
}

export interface PhotoResult {
  ok: boolean;
  reason: string;
  /** False when a credit line was asked for and could not be added. */
  credited: boolean;
}

function readMark(node: SceneNode): Mark | null {
  const data = node.getPluginData(MARK);
  if (data === '') return null;
  try {
    const mark = JSON.parse(data) as Mark;
    return typeof mark.title === 'string' ? mark : null;
  } catch (_err) {
    return null;
  }
}

/** Gives a credit its own width, or wraps it where that is wider than the room it has. */
function fitText(text: TextNode, room: number): void {
  text.textAutoResize = 'WIDTH_AND_HEIGHT';
  if (text.width <= room) return;
  text.textAutoResize = 'HEIGHT';
  text.resize(room, text.height);
}

/** Lays a layer at a point measured from the photo's own top-left corner, turned as the photo is. */
function layAt(node: SceneNode & LayoutMixin, photo: SceneNode, right: number, down: number): void {
  const [[a, c, x], [b, d, y]] = photo.relativeTransform;
  node.relativeTransform = [
    [a, c, x + a * right + c * down],
    [b, d, y + b * right + d * down],
  ];
}

/** False when a credit under its photo would be cut off by a frame, or run into another layer. */
function isClear(text: TextNode, photo: SceneNode): boolean {
  const at = text.absoluteBoundingBox;
  if (!at) return true;
  for (let up: BaseNode | null = text.parent; up && up.type !== 'PAGE'; up = up.parent) {
    const box = 'clipsContent' in up && up.clipsContent ? up.absoluteBoundingBox : null;
    if (box && !contains(box, at)) return false;
  }
  let own: BaseNode = photo;
  for (let parent = photo.parent; parent && 'children' in parent; parent = parent.parent) {
    const kids = parent.children;
    let below = true;
    for (const kid of kids) {
      if (kid === own) below = false;
      if (kid === own || kid === text || !('visible' in kid) || kid.visible === false) continue;
      const box = 'absoluteBoundingBox' in kid ? kid.absoluteBoundingBox : null;
      // A layer under both of them is their background.
      if (box && overlaps(at, box) && !(below && contains(box, at))) return false;
    }
    // A group has no edges of its own, so what is around it counts too.
    if (parent.type !== 'GROUP') break;
    own = parent;
  }
  return true;
}

const INSET = 8;
const CHIP_PAD = 6;

const placeChip = (chip: FrameNode, photo: SceneNode) => layAt(chip, photo, INSET, photo.height - chip.height - INSET);
const roomOnPhoto = (photo: SceneNode) => photo.width - (INSET + CHIP_PAD) * 2;

/** The credit on the photo itself, on a light ground in the lower corner. False when the photo is too small for it. */
function layOnPhoto(text: TextNode, photo: SceneNode, parent: BaseNode & ChildrenMixin, floating: boolean): boolean {
  if (roomOnPhoto(photo) < 60) return false;
  const chip = figma.createFrame();
  chip.name = 'Photo credit';
  parent.insertChild(parent.children.indexOf(photo) + 1, chip);
  if (floating) chip.layoutPositioning = 'ABSOLUTE';
  chip.layoutMode = 'HORIZONTAL';
  chip.primaryAxisSizingMode = 'AUTO';
  chip.counterAxisSizingMode = 'AUTO';
  chip.paddingLeft = chip.paddingRight = CHIP_PAD;
  chip.paddingTop = chip.paddingBottom = 3;
  chip.cornerRadius = 4;
  chip.fills = [solidPaint({ r: 1, g: 1, b: 1 }, 0.88)];
  chip.setPluginData(CHIP, 'yes');
  chip.appendChild(text);
  text.layoutPositioning = 'AUTO';
  text.fills = [solidPaint({ r: 0.2, g: 0.2, b: 0.2 })];
  fitText(text, roomOnPhoto(photo));
  if (chip.height + INSET > photo.height / 2) {
    chip.remove();
    return false;
  }
  placeChip(chip, photo);
  return true;
}

const chipOf = (text: TextNode): FrameNode | null => (text.parent && text.parent.type === 'FRAME' && text.parent.getPluginData(CHIP) !== '' ? text.parent : null);

/** How far from its photo a copied credit may lie. */
const NEAR = 64;

/** The credit of a photo. A duplicated photo still names the credit of the photo it was copied from, and that one must not be
 * rewritten: its own is the copy beside it, the nearest one when there are several. */
async function creditOf(node: SceneNode, mark: Mark): Promise<TextNode | null> {
  if (mark.text === '') return null;
  if (!mark.self || mark.self === node.id) {
    const known = await figma.getNodeByIdAsync(mark.text);
    return known && !known.removed && known.type === 'TEXT' ? known : null;
  }
  const at = node.absoluteBoundingBox;
  if (!at || !node.parent || !('children' in node.parent)) return null;
  const around = { x: at.x - NEAR, y: at.y - NEAR, width: at.width + NEAR * 2, height: at.height + NEAR * 2 };
  let best: TextNode | null = null;
  let least = Infinity;
  for (const kid of node.parent.children) {
    const text = kid.type === 'FRAME' && kid.getPluginData(CHIP) !== '' ? kid.children[0] : kid;
    if (!text || text.type !== 'TEXT' || text.id === mark.text || text.getPluginData(CREDIT) !== mark.self) continue;
    const box = text.absoluteBoundingBox;
    if (!box || !overlaps(around, box)) continue;
    const away = Math.abs(box.x - at.x) + Math.abs(box.y - at.y - at.height);
    if (away < least) {
      least = away;
      best = text;
    }
  }
  return best;
}

/** Writes the credit under the photo. An auto layout that runs down the page takes it as its next item. Where it would be cut
 * off or covered there, it goes on the photo. Returns '' when there is no room for it at all. */
async function writeText(node: SceneNode, facts: PhotoFacts, known: TextNode | null): Promise<string> {
  await figma.loadFontAsync(FONT);
  const under = Math.max(80, node.width);
  if (known) {
    if (known.fontName === figma.mixed || known.hasMissingFont) known.fontName = FONT;
    else await figma.loadFontAsync(known.fontName);
    known.characters = creditLine(facts);
    known.setPluginData(CREDIT, node.id);
    // Layers in an instance keep the size and place their component gives them.
    if (insideInstance(known)) return known.id;
    const chip = chipOf(known);
    const own = known.layoutSizingHorizontal === 'FILL' || known.textAutoResize === 'NONE' || known.textAutoResize === 'TRUNCATE';
    if (!own) fitText(known, chip ? Math.max(20, roomOnPhoto(node)) : under);
    if (chip && chip.parent === node.parent) placeChip(chip, node);
    return known.id;
  }
  const parent = node.parent;
  if (!parent || !('insertChild' in parent) || insideInstance(node)) return '';
  const text = figma.createText();
  text.fontName = FONT;
  text.fontSize = 10;
  text.characters = creditLine(facts);
  text.name = 'Photo credit';
  text.setPluginData(CREDIT, node.id);
  text.fills = [solidPaint({ r: 0.4, g: 0.4, b: 0.4 })];
  parent.insertChild(parent.children.indexOf(node) + 1, text);
  const layout = 'layoutMode' in parent ? parent.layoutMode : 'NONE';
  const inFlow = layout !== 'NONE' && !('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE');
  if (inFlow && layout === 'VERTICAL') {
    if ('layoutSizingHorizontal' in node && node.layoutSizingHorizontal === 'FILL') {
      text.textAutoResize = 'HEIGHT';
      text.layoutSizingHorizontal = 'FILL';
    } else fitText(text, under);
    return text.id;
  }
  if (layout !== 'NONE') text.layoutPositioning = 'ABSOLUTE';
  fitText(text, under);
  layAt(text, node, 0, node.height + 6);
  // The items of a row or a grid move, so a credit between them would not stay clear.
  if (!inFlow && isClear(text, node)) return text.id;
  if (layOnPhoto(text, node, parent, layout !== 'NONE')) return text.id;
  if (!text.removed) text.remove();
  return '';
}

/** Remembers the photo and brings its credit up to date. An old credit is never left standing beside a new photo. */
async function credit(node: SceneNode, facts: PhotoFacts, mode: CreditMode): Promise<boolean> {
  const before = readMark(node);
  if (mode === 'name' || (before && node.name === creditName(before))) node.name = creditName(facts);
  const known = before ? await creditOf(node, before) : null;
  const text = mode === 'text' || known ? await writeText(node, facts, known) : '';
  const { id, source, title, creator, site, license, page } = facts;
  node.setPluginData(MARK, JSON.stringify({ id, source, title, creator, site, license, page, text, self: node.id }));
  return mode !== 'text' || text !== '';
}

export const photosHandlers = {
  /** The selected layers a photo can fill, in reading order, and which of them hold one from here. */
  'photos.targets': (): PhotoTargets => {
    const holding: PhotoTargets['holding'] = [];
    for (const node of figma.currentPage.selection) {
      const mark = readMark(node);
      if (mark) holding.push({ id: node.id, title: mark.title, creator: mark.creator, site: mark.site, license: mark.license });
    }
    return { ...fillTargets(), holding };
  },

  /** Fills one layer. Called once per layer, so progress shows and messages stay small. */
  'photos.fill': async (p: { id: string; bytes: Uint8Array; photo: PhotoFacts; credit: CreditMode }): Promise<PhotoResult> => {
    const res = await fillWithImage(p.id, p.bytes);
    if (!res.ok || !res.node) return { ok: false, reason: res.reason, credited: true };
    return { ok: true, reason: '', credited: await credit(res.node, p.photo, p.credit) };
  },

  /** Places one photo as a new layer: beside the one before it, or in the middle of the view. */
  'photos.place': async (p: { bytes: Uint8Array; width: number; height: number; photo: PhotoFacts; credit: CreditMode; after: string }): Promise<{ id: string }> => {
    const before = p.after ? await figma.getNodeByIdAsync(p.after) : null;
    let image: Image;
    try {
      image = figma.createImage(p.bytes);
    } catch (_err) {
      throw new Error('Figma could not read the picture.');
    }
    const node = figma.createRectangle();
    node.name = p.photo.title;
    node.resize(p.width, p.height);
    node.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
    const beside = before && !before.removed && 'width' in before ? before : null;
    const spot = beside ? { x: besideRight(beside, node, 24).x, y: beside.y } : centreOn(figma.viewport.center, node);
    node.x = spot.x;
    node.y = spot.y;
    await credit(node, p.photo, p.credit);
    return { id: node.id };
  },

  /** Ends a run as one undo step. New layers are selected and brought into view. */
  'photos.commit': async (placed: string[]): Promise<void> => {
    const nodes: SceneNode[] = [];
    for (const id of placed) {
      const node = await figma.getNodeByIdAsync(id);
      if (node && !node.removed) nodes.push(node as SceneNode);
    }
    if (nodes.length > 0) {
      figma.currentPage.selection = nodes;
      figma.viewport.scrollAndZoomIntoView(nodes);
    }
    figma.commitUndo();
  },
};
