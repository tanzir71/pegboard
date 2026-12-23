// Clean: decides what to remove, ungroup, unlock or round on a plain snapshot of the layer tree.
// The sandbox takes the snapshot and carries out the plan; every rule lives here so it can be tested.
import { countOf } from './labels';

export type CleanKind = 'hidden' | 'empty' | 'single' | 'stray' | 'paints' | 'twins' | 'fraction' | 'images' | 'locked' | 'zero' | 'guides';

/** In the order the checklist shows them. */
export const CLEAN_KINDS: ReadonlyArray<CleanKind> = ['hidden', 'empty', 'single', 'stray', 'paints', 'twins', 'fraction', 'images', 'locked', 'zero', 'guides'];

export const CLEAN_LABELS: Record<CleanKind, { title: string; action: string }> = {
  hidden: { title: 'Hidden layers', action: 'Delete' },
  empty: { title: 'Empty groups and frames', action: 'Delete' },
  single: { title: 'Groups with a single child', action: 'Ungroup' },
  stray: { title: 'Stray points and zero-size layers', action: 'Delete' },
  paints: { title: 'Invisible fills and strokes', action: 'Remove the paint' },
  twins: { title: 'Duplicate fills', action: 'Keep one' },
  fraction: { title: 'Fractional positions and sizes', action: 'Round to whole pixels' },
  images: { title: 'Broken images', action: 'Remove the fill' },
  locked: { title: 'Locked layers', action: 'Unlock' },
  zero: { title: 'Zero-opacity layers', action: 'Delete' },
  guides: { title: 'Guides', action: 'Remove' },
};

/** One layer, reduced to what the rules need. */
export interface CleanNode {
  id: string;
  type: string;
  visible: boolean;
  locked: boolean;
  /** 0 to 1. 1 for layers that have no opacity. */
  opacity: number;
  children: CleanNode[];
  /** Has a visible fill or stroke, an export setting or a prototype interaction: it draws or does something. */
  inUse: boolean;
  /** Invisible fills and strokes that can be removed. */
  deadPaints: number;
  /** Invisible fills and strokes that stay because they belong to a style. */
  styledPaints: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Position, width and height can be set without fighting auto layout or bending artwork. */
  canMove: boolean;
  canResizeW: boolean;
  canResizeH: boolean;
  /** A component or component set, or anything inside one. Never deleted. */
  definition: boolean;
  /** Placed by its parent's auto layout. An empty frame here may be a spacer. */
  inAutoLayout: boolean;
  /** For a group: ungrouping loses nothing (no opacity, effect, blend mode, mask, lock or export setting on it). */
  plain: boolean;
  /** A variable switches its visibility, so it may only be hidden in this mode. */
  switched?: boolean;
  /** It cuts out the layers above it. Without it they would show. */
  mask?: boolean;
  /** A mask below it reaches no further than here. Without it, the layers above would be cut out too. */
  endsMask?: boolean;
  /** It has no size, no path or no text, so there is nothing to see or grab. */
  stray?: boolean;
  /** Fills and strokes that lie unseen under an identical one. */
  twinPaints?: number;
  /** Identical see-through paints on top of each other. Removing one would change the colour. */
  stackedPaints?: number;
  /** Image fills whose picture is gone. */
  brokenImages?: number;
  /** Ruler guides on it. */
  guides?: number;
}

export type CleanAction =
  | { kind: 'hidden' | 'zero' | 'empty' | 'stray'; op: 'remove'; id: string }
  | { kind: 'single'; op: 'ungroup'; id: string }
  | { kind: 'paints' | 'twins' | 'images'; op: 'paints'; id: string; count: number }
  | { kind: 'guides'; op: 'guides'; id: string; count: number }
  | { kind: 'locked'; op: 'unlock'; id: string }
  | { kind: 'fraction'; op: 'round'; id: string; move: boolean; width: boolean; height: boolean };

/** Layers that matched a rule but are left alone, and why. */
export interface CleanKept {
  /** Hidden layers that are components, sit inside one, or contain one. */
  hiddenDefinitions: number;
  zeroDefinitions: number;
  emptyDefinitions: number;
  /** Empty frames placed by auto layout: they may be spacers. */
  spacers: number;
  /** Single-child groups that carry opacity, an effect, a mask, a lock or an export setting. */
  groups: number;
  /** Invisible paints that belong to a style. */
  styledPaints: number;
  /** Hidden layers a variable can show again. */
  switched?: number;
  /** Identical paints that are see-through, so each one adds to the colour. */
  stackedPaints?: number;
  /** Zero-size layers placed by auto layout, where they add a gap. */
  placed?: number;
  /** Layers that end the reach of a mask below them. */
  maskEnds?: number;
}

export interface CleanPlan {
  /** Bottom-up: everything inside a layer comes before the layer itself. */
  actions: CleanAction[];
  kept: CleanKept;
}

const NO_KEPT: CleanKept = { hiddenDefinitions: 0, zeroDefinitions: 0, emptyDefinitions: 0, spacers: 0, groups: 0, styledPaints: 0, switched: 0, stackedPaints: 0, placed: 0, maskEnds: 0 };

export function isFraction(value: number): boolean {
  return Math.abs(value - Math.round(value)) > 0.001;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RoundAllow {
  move: boolean;
  width: boolean;
  height: boolean;
}

/** The values to set so a layer sits on whole pixels, or null when it already does. A size never rounds down to 0. */
export function roundBox(box: Box, allow: RoundAllow): Partial<Box> | null {
  const out: Partial<Box> = {};
  let changed = false;
  if (allow.move && isFraction(box.x)) {
    out.x = Math.round(box.x);
    changed = true;
  }
  if (allow.move && isFraction(box.y)) {
    out.y = Math.round(box.y);
    changed = true;
  }
  if (allow.width && isFraction(box.w)) {
    out.w = Math.max(1, Math.round(box.w));
    changed = true;
  }
  if (allow.height && isFraction(box.h)) {
    out.h = Math.max(1, Math.round(box.h));
    changed = true;
  }
  return changed ? out : null;
}

/** A paint as far as stacking matters. Compared as text, so any two paints of the same kind can be told apart. */
export interface StackedPaint {
  type: string;
  visible?: boolean;
  opacity?: number;
  blendMode?: string;
  gradientStops?: ReadonlyArray<{ color: { a: number } }>;
}

const paintKey = (paint: StackedPaint): string => {
  const { visible: _visible, opacity, blendMode, ...rest } = paint;
  return JSON.stringify([rest, opacity === undefined ? 1 : opacity, blendMode || 'NORMAL']);
};

/** Whether nothing shines through a paint. Pictures may have see-through parts, so they never count. */
const covers = (paint: StackedPaint): boolean => {
  if ((paint.opacity !== undefined && paint.opacity < 1) || (paint.blendMode && paint.blendMode !== 'NORMAL')) return false;
  if (paint.type === 'SOLID') return true;
  return !!paint.gradientStops && paint.gradientStops.every((stop) => stop.color.a >= 1);
};

/**
 * Identical paints on top of each other. `keep` is the list without the copies nobody can see: those under an opaque twin.
 * See-through twins add up to a colour of their own, so they stay and are counted.
 */
export function dropTwins<P extends StackedPaint>(paints: ReadonlyArray<P>): { keep: P[]; removed: number; stacked: number } {
  const seen: Record<string, boolean> = {};
  const keep: P[] = [];
  let removed = 0;
  let stacked = 0;
  // Figma lists paints from the bottom up.
  for (let i = paints.length - 1; i >= 0; i--) {
    const paint = paints[i];
    const key = paint.visible === false ? '' : paintKey(paint);
    if (key !== '' && seen[key]) {
      if (covers(paint)) {
        removed++;
        continue;
      }
      stacked++;
    }
    if (key !== '') seen[key] = true;
    keep.unshift(paint);
  }
  return { keep, removed, stacked };
}

const isContainer = (type: string) => type === 'FRAME' || type === 'GROUP';

/**
 * Work out what to do for the ticked rules.
 *
 * - A layer that goes away takes everything inside it along, so nothing inside is planned separately.
 * - A frame or group counts as empty when nothing would be left inside it and it draws nothing itself.
 * - Components, component sets, what is inside them and whatever contains them are never deleted.
 * - `skip` holds the findings the person unticked, as skipKey(kind, id).
 */
export function planClean(roots: ReadonlyArray<CleanNode>, kinds: ReadonlyArray<CleanKind>, skip?: { has(key: string): boolean }): CleanPlan {
  const want = {} as Record<CleanKind, boolean>;
  for (const kind of CLEAN_KINDS) want[kind] = false;
  for (const kind of kinds) want[kind] = true;
  const actions: CleanAction[] = [];
  const kept: CleanKept = { ...NO_KEPT };

  // Every layer that is a definition or has one somewhere inside it.
  const guarded = new Set<CleanNode>();
  const guard = (node: CleanNode): boolean => {
    let holds = node.definition;
    for (const child of node.children) if (guard(child)) holds = true;
    if (holds) guarded.add(node);
    return holds;
  };
  for (const root of roots) guard(root);

  const on = (kind: CleanKind, node: CleanNode): boolean => want[kind] && !(skip && skip.has(skipKey(kind, node.id)));

  /** Returns true when nothing is left where the layer was. */
  const visit = (node: CleanNode): boolean => {
    const safe = !guarded.has(node);
    const hidden = on('hidden', node) && !node.visible;
    const zero = on('zero', node) && node.opacity <= 0.001 && !node.mask;
    if (safe && node.endsMask && (hidden || zero)) {
      kept.maskEnds = (kept.maskEnds || 0) + 1;
    } else if (hidden) {
      if (safe && node.switched) {
        kept.switched = (kept.switched || 0) + 1;
      } else if (safe) {
        actions.push({ kind: 'hidden', op: 'remove', id: node.id });
        return true;
      } else kept.hiddenDefinitions++;
    }
    if (zero && !(safe && node.endsMask)) {
      if (safe) {
        actions.push({ kind: 'zero', op: 'remove', id: node.id });
        return true;
      }
      if (!hidden) kept.zeroDefinitions++;
    }
    if (on('stray', node) && node.stray && !node.mask && safe) {
      if (!node.inAutoLayout) {
        actions.push({ kind: 'stray', op: 'remove', id: node.id });
        return true;
      }
      kept.placed = (kept.placed || 0) + 1;
    }

    const mark = actions.length;
    let left = 0;
    for (const child of node.children) if (!visit(child)) left++;

    if (on('empty', node) && isContainer(node.type) && !node.inUse && !node.mask && left === 0) {
      if (!safe) {
        kept.emptyDefinitions++;
      } else if (node.endsMask) {
        kept.maskEnds = (kept.maskEnds || 0) + 1;
      } else if (node.inAutoLayout && node.children.length === 0) {
        kept.spacers++;
      } else {
        // The children go with it: drop what was planned for them.
        actions.length = mark;
        actions.push({ kind: 'empty', op: 'remove', id: node.id });
        return true;
      }
    }

    if (on('single', node) && node.type === 'GROUP' && left === 1) {
      if (node.plain) {
        // The child takes the group's place, so the spot is not empty and the group needs nothing else.
        actions.push({ kind: 'single', op: 'ungroup', id: node.id });
        return false;
      }
      kept.groups++;
    }

    if (on('paints', node)) {
      if (node.deadPaints > 0) actions.push({ kind: 'paints', op: 'paints', id: node.id, count: node.deadPaints });
      kept.styledPaints += node.styledPaints;
    }
    if (on('twins', node)) {
      if (node.twinPaints) actions.push({ kind: 'twins', op: 'paints', id: node.id, count: node.twinPaints });
      kept.stackedPaints = (kept.stackedPaints || 0) + (node.stackedPaints || 0);
    }
    if (on('images', node) && node.brokenImages) actions.push({ kind: 'images', op: 'paints', id: node.id, count: node.brokenImages });
    if (on('guides', node) && node.guides) actions.push({ kind: 'guides', op: 'guides', id: node.id, count: node.guides });
    if (on('locked', node) && node.locked) actions.push({ kind: 'locked', op: 'unlock', id: node.id });
    if (on('fraction', node)) {
      const allow = { move: node.canMove, width: node.canResizeW, height: node.canResizeH };
      if (roundBox(node, allow)) actions.push({ kind: 'fraction', op: 'round', id: node.id, ...allow });
    }
    return false;
  };
  for (const root of roots) visit(root);
  return { actions, kept };
}

/** How a single finding is named when it is left out. */
export const skipKey = (kind: CleanKind, id: string): string => `${kind} ${id}`;

export type CleanCounts = Record<CleanKind, number>;

export const NO_COUNTS: CleanCounts = { hidden: 0, empty: 0, single: 0, stray: 0, paints: 0, twins: 0, fraction: 0, images: 0, locked: 0, zero: 0, guides: 0 };

export function tally(actions: ReadonlyArray<CleanAction>): CleanCounts {
  const counts: CleanCounts = { ...NO_COUNTS };
  // Guides are counted one by one, everything else by layer.
  for (const action of actions) counts[action.kind] += action.op === 'guides' ? action.count : 1;
  return counts;
}

/**
 * How many layers each rule would touch on its own. The checklist shows these, so a count does not move
 * when another box is ticked.
 */
export function countClean(roots: ReadonlyArray<CleanNode>): { counts: CleanCounts; kept: CleanKept } {
  const counts: CleanCounts = { ...NO_COUNTS };
  const kept: CleanKept = { ...NO_KEPT };
  for (const kind of CLEAN_KINDS) {
    const plan = planClean(roots, [kind]);
    counts[kind] = tally(plan.actions)[kind];
    kept.hiddenDefinitions += plan.kept.hiddenDefinitions;
    kept.zeroDefinitions += plan.kept.zeroDefinitions;
    kept.emptyDefinitions += plan.kept.emptyDefinitions;
    kept.spacers += plan.kept.spacers;
    kept.groups += plan.kept.groups;
    kept.styledPaints += plan.kept.styledPaints;
    kept.switched = (kept.switched || 0) + (plan.kept.switched || 0);
    kept.stackedPaints = (kept.stackedPaints || 0) + (plan.kept.stackedPaints || 0);
    kept.placed = (kept.placed || 0) + (plan.kept.placed || 0);
  }
  return { counts, kept };
}

/** Ids of the layers one rule would touch, for selecting them on the canvas. */
export function idsOf(roots: ReadonlyArray<CleanNode>, kind: CleanKind): string[] {
  return planClean(roots, [kind]).actions.map((a) => a.id);
}

/** What was done, one sentence per rule that did something. `paints` is the number of paints removed. */
export function reportLines(done: CleanCounts, paints: number): string[] {
  const lines: string[] = [];
  if (done.hidden > 0) lines.push(`Deleted ${countOf(done.hidden, 'hidden layer')}`);
  if (done.zero > 0) lines.push(`Deleted ${countOf(done.zero, 'zero-opacity layer')}`);
  if (done.stray > 0) lines.push(`Deleted ${countOf(done.stray, 'stray or zero-size layer')}`);
  if (done.empty > 0) lines.push(`Deleted ${countOf(done.empty, 'empty group or frame', 'empty groups and frames')}`);
  if (done.single > 0) lines.push(`Ungrouped ${countOf(done.single, 'single-child group')}`);
  if (done.paints > 0) lines.push(`Removed ${countOf(paints, 'invisible paint')} from ${countOf(done.paints, 'layer')}`);
  if (done.twins > 0) lines.push(`Removed duplicate fills from ${countOf(done.twins, 'layer')}`);
  if (done.images > 0) lines.push(`Removed broken images from ${countOf(done.images, 'layer')}`);
  if (done.guides > 0) lines.push(`Removed ${countOf(done.guides, 'guide')}`);
  if (done.locked > 0) lines.push(`Unlocked ${countOf(done.locked, 'layer')}`);
  if (done.fraction > 0) lines.push(`Rounded ${countOf(done.fraction, 'layer')} to whole pixels`);
  return lines;
}

/** Why some matches are left alone, for the rules that are ticked. */
export function keptLines(kept: CleanKept, kinds: ReadonlyArray<CleanKind>): string[] {
  const on = (kind: CleanKind) => kinds.indexOf(kind) !== -1;
  const lines: string[] = [];
  const definitions = (on('hidden') ? kept.hiddenDefinitions : 0) + (on('zero') ? kept.zeroDefinitions : 0) + (on('empty') ? kept.emptyDefinitions : 0);
  if (definitions > 0) {
    lines.push(`${countOf(definitions, 'layer')} kept: ${definitions === 1 ? 'it is a component, or sits inside or around one' : 'they are components, or sit inside or around one'}.`);
  }
  if (on('hidden') && kept.switched) lines.push(`${countOf(kept.switched, 'hidden layer')} kept: a variable can show ${kept.switched === 1 ? 'it' : 'them'} again.`);
  if ((on('hidden') || on('zero') || on('empty')) && kept.maskEnds) lines.push(`${countOf(kept.maskEnds, 'layer')} kept: ${kept.maskEnds === 1 ? 'it ends a mask' : 'they end a mask'}, which would cut off the layers above.`);
  if (on('twins') && kept.stackedPaints) lines.push(`${countOf(kept.stackedPaints, 'duplicate fill')} kept: see-through copies add up to a stronger colour.`);
  if (on('stray') && kept.placed) lines.push(`${countOf(kept.placed, 'zero-size layer')} kept: auto layout places ${kept.placed === 1 ? 'it, so it adds a gap' : 'them, so they add gaps'}.`);
  if (on('empty') && kept.spacers > 0) {
    lines.push(`${countOf(kept.spacers, 'empty frame')} kept: auto layout places ${kept.spacers === 1 ? 'it' : 'them'}, so ${kept.spacers === 1 ? 'it' : 'they'} may be ${kept.spacers === 1 ? 'a spacer' : 'spacers'}.`);
  }
  if (on('single') && kept.groups > 0) {
    lines.push(`${countOf(kept.groups, 'group')} kept: ${kept.groups === 1 ? 'it carries' : 'they carry'} opacity, an effect, a mask, a lock or an export setting.`);
  }
  if (on('paints') && kept.styledPaints > 0) {
    lines.push(`${countOf(kept.styledPaints, 'invisible paint')} kept: ${kept.styledPaints === 1 ? 'it belongs' : 'they belong'} to a style.`);
  }
  return lines;
}
