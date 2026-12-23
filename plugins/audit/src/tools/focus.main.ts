// Focus order, sandbox side: orders a frame's interactive layers, then draws or removes the numbered badges.
import { pageOf, solidPaint } from '@ofp/sandbox';
import { BADGE_SIZE, badgeWidth, mergeOrder, parseSaved, readingOrder, toLocalDelta, type SavedOrder, type Transform } from '../lib/order';
import type { ScopeArg, ScopeInfo } from '../lib/scope';
import type { TargetInfo } from '../lib/targets';
import { GENERATED_KEY } from './common.main';
import { collectTargets } from './touch.main';

/** On the frame: the saved order and the id of its badge group. */
const ORDER_KEY = 'pegboard.focusOrder';
/** On the badge group: the id of the frame it annotates. */
const OWNER_KEY = 'pegboard.focusOrderFor';
const GROUP_NAME = 'Focus order';

// The badges are the person's content on the canvas. Plum with a white edge reads on light and dark designs alike.
const BADGE_FILL = { r: 0.416, g: 0.263, b: 0.4 };
const WHITE = { r: 1, g: 1, b: 1 };

type Holder = SceneNode & ChildrenMixin;

export interface FocusData {
  /** The frame, shaped like every other scan's scope so the panel can re-read it after a row click. */
  scope: ScopeInfo;
  frame: { id: string; name: string };
  /** Targets in tab order. */
  items: TargetInfo[];
  /** Targets the person took out of the order earlier. */
  skipped: TargetInfo[];
  /** Ids in plain reading order, for resetting. */
  detected: string[];
  /** True when the order was read back from the frame instead of worked out fresh. */
  saved: boolean;
  /** True when badges are on the canvas now. */
  placed: boolean;
  /** Where badges go: inside the frame, or on the page above it when the frame cannot take new layers. */
  where: 'frame' | 'page';
  /** Hidden layers that were left out. */
  hidden: number;
}

const HOLDERS: Partial<Record<SceneNode['type'], true>> = { FRAME: true, COMPONENT: true, COMPONENT_SET: true, INSTANCE: true, SECTION: true, GROUP: true };

async function pickFrame(scope: ScopeArg): Promise<Holder> {
  let node: BaseNode | null = null;
  if (Array.isArray(scope) && scope.length > 0) {
    const found = await figma.getNodeByIdAsync(scope[0]);
    if (found && !found.removed && pageOf(found) === figma.currentPage) node = found;
  }
  if (!node) {
    const sel = figma.currentPage.selection;
    if (sel.length === 0) throw new Error('Select a frame first.');
    if (sel.length > 1) throw new Error('Select one frame. The tab order is worked out for a single screen.');
    node = sel[0];
  }
  if (node.type === 'PAGE' || node.type === 'DOCUMENT' || !HOLDERS[(node as SceneNode).type] || !('children' in node)) {
    throw new Error('Select a frame, component or section. A single layer has no tab order.');
  }
  return node as Holder;
}

/** New layers inside a component would show up in every instance, and instances take no new layers at all. */
function takesBadges(frame: Holder): boolean {
  if (frame.type !== 'FRAME' && frame.type !== 'SECTION' && frame.type !== 'GROUP') return false;
  let n: BaseNode | null = frame;
  while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    if (n.type === 'INSTANCE' || n.type === 'COMPONENT' || n.type === 'COMPONENT_SET') return false;
    n = n.parent;
  }
  return true;
}

/** Badge groups that belong to a frame: any inside it, and any on the page that name it. */
function badgeGroups(frame: Holder): SceneNode[] {
  const out: SceneNode[] = [];
  for (const kid of frame.children) {
    if (kid.type === 'GROUP' && kid.getPluginData(OWNER_KEY) !== '') out.push(kid);
  }
  for (const kid of figma.currentPage.children) {
    if (kid.type === 'GROUP' && kid.getPluginData(OWNER_KEY) === frame.id && out.indexOf(kid) === -1) out.push(kid);
  }
  return out;
}

const pageKey = (frame: Holder) => `${ORDER_KEY}:${frame.id}`;

function loadOrder(frame: Holder): SavedOrder | null {
  return parseSaved(frame.getPluginData(ORDER_KEY)) || parseSaved(figma.currentPage.getPluginData(pageKey(frame)));
}

function saveOrder(frame: Holder, state: SavedOrder & { group: string }): void {
  const json = JSON.stringify(state);
  try {
    frame.setPluginData(ORDER_KEY, json);
  } catch (_e) {
    // Some layers inside instances refuse plugin data. The page remembers for them.
    figma.currentPage.setPluginData(pageKey(frame), json);
  }
}

/** The transform of the space a layer's x and y are measured in: its nearest ancestor that is not a group. */
function spaceOf(node: SceneNode): Transform {
  let p: BaseNode | null = node.parent;
  while (p && (p.type === 'GROUP' || p.type === 'BOOLEAN_OPERATION')) p = p.parent;
  if (!p || p.type === 'PAGE' || p.type === 'DOCUMENT') {
    return [
      [1, 0, 0],
      [0, 1, 0],
    ];
  }
  return (p as SceneNode).absoluteTransform as Transform;
}

function makeBadge(index: number, target: TargetInfo): FrameNode {
  const badge = figma.createFrame();
  badge.name = String(index + 1);
  badge.fills = [solidPaint(BADGE_FILL)];
  badge.strokes = [solidPaint(WHITE)];
  badge.strokeWeight = 1;
  badge.strokeAlign = 'OUTSIDE';
  badge.clipsContent = false;
  const label = figma.createText();
  label.fontName = { family: 'Inter', style: 'Bold' };
  label.fontSize = 11;
  label.characters = String(index + 1);
  label.fills = [solidPaint(WHITE)];
  badge.appendChild(label);
  const width = badgeWidth(label.width);
  badge.resize(width, BADGE_SIZE);
  label.x = (width - label.width) / 2;
  label.y = (BADGE_SIZE - label.height) / 2;
  // Still on the page, so these are page coordinates: the target's top-left corner.
  badge.x = target.x;
  badge.y = target.y;
  return badge;
}

async function targetsOf(frame: Holder): Promise<{ list: TargetInfo[]; byId: Map<string, TargetInfo>; hidden: number }> {
  const found = await collectTargets(frame.children);
  const byId = new Map<string, TargetInfo>();
  for (const t of found.targets) byId.set(t.id, t);
  return { list: found.targets, byId, hidden: found.hidden };
}

export const focusHandlers = {
  /** Read a frame's interactive layers in tab order. `fresh` ignores a saved order and starts from reading order. */
  'focus.read': async (p: { scope: ScopeArg; fresh?: boolean }): Promise<FocusData> => {
    const frame = await pickFrame(p.scope);
    const found = await targetsOf(frame);
    const detected = readingOrder(found.list).map((t) => t.id);
    const saved = p.fresh ? null : loadOrder(frame);
    const merged = mergeOrder(saved, detected);
    const pick = (ids: string[]) => ids.map((id) => found.byId.get(id) as TargetInfo);
    return {
      scope: { kind: 'selection', ids: [frame.id], label: frame.name },
      frame: { id: frame.id, name: frame.name },
      items: pick(merged.order),
      skipped: pick(merged.skipped),
      detected,
      saved: !!saved && saved.order.some((id) => found.byId.has(id)),
      placed: badgeGroups(frame).length > 0,
      where: takesBadges(frame) ? 'frame' : 'page',
      hidden: found.hidden,
    };
  },

  /** Draw the badges in the given order, replacing the frame's old ones, and remember the order on the frame. */
  'focus.place': async (p: { frame: string; order: string[]; skipped: string[] }): Promise<{ count: number; missing: number; where: 'frame' | 'page' }> => {
    const frame = await pickFrame([p.frame]);
    if (frame.id !== p.frame) throw new Error('That frame is gone. Read a frame again.');
    const found = await targetsOf(frame);
    const targets = p.order.filter((id) => found.byId.has(id)).map((id) => found.byId.get(id) as TargetInfo);
    if (targets.length === 0) throw new Error('Nothing to number. Read the frame again.');

    for (const old of badgeGroups(frame)) old.remove();
    await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });
    const badges: SceneNode[] = [];
    let minX = Infinity;
    let minY = Infinity;
    for (let i = 0; i < targets.length; i++) {
      badges.push(makeBadge(i, targets[i]));
      minX = Math.min(minX, targets[i].x);
      minY = Math.min(minY, targets[i].y);
    }

    let where: 'frame' | 'page' = takesBadges(frame) ? 'frame' : 'page';
    // figma.group keeps the badges where they are on the canvas while moving them under the new parent.
    const group = figma.group(badges, where === 'frame' ? frame : figma.currentPage);
    group.name = GROUP_NAME;
    group.setPluginData(GENERATED_KEY, 'focus');
    group.setPluginData(OWNER_KEY, frame.id);
    if (where === 'frame' && 'layoutMode' in frame && frame.layoutMode !== 'NONE') {
      try {
        // Out of the auto layout flow, so the frame's own layout is left as it was.
        group.layoutPositioning = 'ABSOLUTE';
      } catch (_e) {
        figma.currentPage.appendChild(group);
        where = 'page';
      }
    }
    // Auto layout may have pushed the group around before it left the flow. Measure and put it back.
    const now = group.absoluteBoundingBox;
    if (now) {
      const shift = toLocalDelta(spaceOf(group), { x: minX - now.x, y: minY - now.y });
      if (Math.abs(shift.x) > 0.01) group.x += shift.x;
      if (Math.abs(shift.y) > 0.01) group.y += shift.y;
    }

    saveOrder(frame, { group: group.id, order: targets.map((t) => t.id), skipped: p.skipped.filter((id) => found.byId.has(id)) });
    figma.commitUndo();
    return { count: targets.length, missing: p.order.length - targets.length, where };
  },

  /** Delete the frame's badges. The saved order stays, so placing them again gives the same numbers. */
  'focus.remove': async (p: { frame: string }): Promise<{ removed: number }> => {
    const frame = await pickFrame([p.frame]);
    if (frame.id !== p.frame) throw new Error('That frame is gone. Read a frame again.');
    const groups = badgeGroups(frame);
    for (const g of groups) g.remove();
    if (groups.length > 0) figma.commitUndo();
    return { removed: groups.length };
  },
};
