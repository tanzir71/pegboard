// Where a new icon, flag or logo lands: inside the selected frame, beside the last one this plugin placed,
// or at the centre of the view. Sandbox only.
import { insideInstance } from '@ofp/sandbox';
import { besideRight, centreIn, centreOn, overlaps } from '../lib/layout';

/** Set on every layer this suite inserts, so the next insert can line up beside it instead of landing inside it. */
const MARK = 'pegboard-asset';

type Holder = PageNode | FrameNode | ComponentNode | SectionNode;

function isHolder(node: BaseNode | null): node is Holder {
  if (!node) return false;
  if (node.type === 'PAGE') return true;
  if (node.type !== 'FRAME' && node.type !== 'COMPONENT' && node.type !== 'SECTION') return false;
  return !insideInstance(node);
}

function isAutoLayout(node: Holder): boolean {
  return 'layoutMode' in node && node.layoutMode !== 'NONE';
}

export function markAsset(node: SceneNode): void {
  node.setPluginData(MARK, '1');
}

/** Converts SVG text to a frame of vectors, named and scaled to the wanted height. */
export function nodeFromSvg(svg: string, name: string, height?: number): FrameNode {
  let node: FrameNode;
  try {
    node = figma.createNodeFromSvg(svg);
  } catch (_err) {
    throw new Error(`Figma could not read the SVG for ${name}.`);
  }
  node.name = name;
  if (height && node.height > 0 && Math.abs(node.height - height) > 0.01) node.rescale(height / node.height);
  return node;
}

export interface Placement {
  /** Name of the frame the layer went into, or null when it is on the page. */
  into: string | null;
}

/**
 * Moves a new layer to its place and selects it.
 * One selected frame, component or section: inside it, centred (or at the end of its auto layout).
 * A layer this plugin placed before is selected: beside it, in the same parent, so a run of inserts makes a row.
 * Anything else: the centre of the view.
 */
export function placeAsset(node: SceneNode, gap = 16): Placement {
  const selection = figma.currentPage.selection;
  const picked = selection.length === 1 && selection[0] !== node ? selection[0] : null;
  let parent: Holder = figma.currentPage;
  let previous: SceneNode | null = null;
  if (picked && picked.getPluginData(MARK) !== '' && isHolder(picked.parent)) {
    parent = picked.parent;
    previous = picked;
  } else if (picked && isHolder(picked)) {
    parent = picked;
  }

  if (previous) parent.insertChild(parent.children.indexOf(previous) + 1, node);
  else parent.appendChild(node);

  if (!isAutoLayout(parent)) {
    let spot: { x: number; y: number };
    if (parent.type === 'PAGE') {
      spot = centreOn(figma.viewport.center, node);
      // Still looking at the last insert: continue the row. Scrolled away: start again where the person is looking.
      if (previous && overlaps(previous, figma.viewport.bounds)) spot = besideRight(previous, node, gap);
    } else {
      spot = previous ? besideRight(previous, node, gap) : centreIn(parent, node);
    }
    node.x = spot.x;
    node.y = spot.y;
  }

  markAsset(node);
  figma.currentPage.selection = [node];
  return { into: parent.type === 'PAGE' ? null : parent.name };
}

export interface InsertParams {
  svg: string;
  /** Layer name: the icon's own name. */
  name: string;
  /** Height in px. The width follows the artwork. */
  size: number;
}

export interface InsertResult {
  id: string;
  name: string;
  into: string | null;
  width: number;
  height: number;
}

/** The whole insert: SVG text in, a selected vector layer out, as one undo step. */
export function insertSvg(p: InsertParams): InsertResult {
  const node = nodeFromSvg(p.svg, p.name, p.size);
  const placed = placeAsset(node);
  figma.commitUndo();
  return { id: node.id, name: node.name, into: placed.into, width: Math.round(node.width * 100) / 100, height: Math.round(node.height * 100) / 100 };
}
