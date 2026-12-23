// Clean: decides what to remove, ungroup, unlock or round on a plain snapshot of the layer tree.
// The sandbox takes the snapshot and carries out the plan; every rule lives here so it can be tested.
import { countOf } from './labels';

export type CleanKind = 'hidden' | 'empty' | 'single' | 'paints' | 'fraction' | 'locked' | 'zero';

/** In the order the checklist shows them. */
export const CLEAN_KINDS: ReadonlyArray<CleanKind> = ['hidden', 'empty', 'single', 'paints', 'fraction', 'locked', 'zero'];

export const CLEAN_LABELS: Record<CleanKind, { title: string; action: string }> = {
  hidden: { title: 'Hidden layers', action: 'Delete' },
  empty: { title: 'Empty groups and frames', action: 'Delete' },
  single: { title: 'Groups with a single child', action: 'Ungroup' },
  paints: { title: 'Invisible fills and strokes', action: 'Remove the paint' },
  fraction: { title: 'Fractional positions and sizes', action: 'Round to whole pixels' },
  locked: { title: 'Locked layers', action: 'Unlock' },
  zero: { title: 'Zero-opacity layers', action: 'Delete' },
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
}

export type CleanAction =
  | { kind: 'hidden' | 'zero' | 'empty'; op: 'remove'; id: string }
  | { kind: 'single'; op: 'ungroup'; id: string }
  | { kind: 'paints'; op: 'paints'; id: string; count: number }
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
}

export interface CleanPlan {
  /** Bottom-up: everything inside a layer comes before the layer itself. */
  actions: CleanAction[];
  kept: CleanKept;
}

const NO_KEPT: CleanKept = { hiddenDefinitions: 0, zeroDefinitions: 0, emptyDefinitions: 0, spacers: 0, groups: 0, styledPaints: 0 };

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

const isContainer = (type: string) => type === 'FRAME' || type === 'GROUP';

/**
 * Work out what to do for the ticked rules.
 *
 * - A layer that goes away takes everything inside it along, so nothing inside is planned separately.
 * - A frame or group counts as empty when nothing would be left inside it and it draws nothing itself.
 * - Components, component sets, what is inside them and whatever contains them are never deleted.
 */
export function planClean(roots: ReadonlyArray<CleanNode>, kinds: ReadonlyArray<CleanKind>): CleanPlan {
  const want: Record<CleanKind, boolean> = { hidden: false, empty: false, single: false, paints: false, fraction: false, locked: false, zero: false };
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

  /** Returns true when nothing is left where the layer was. */
  const visit = (node: CleanNode): boolean => {
    const safe = !guarded.has(node);
    const hidden = want.hidden && !node.visible;
    if (hidden) {
      if (safe) {
        actions.push({ kind: 'hidden', op: 'remove', id: node.id });
        return true;
      }
      kept.hiddenDefinitions++;
    }
    if (want.zero && node.opacity <= 0.001) {
      if (safe) {
        actions.push({ kind: 'zero', op: 'remove', id: node.id });
        return true;
      }
      if (!hidden) kept.zeroDefinitions++;
    }

    const mark = actions.length;
    let left = 0;
    for (const child of node.children) if (!visit(child)) left++;

    if (want.empty && isContainer(node.type) && !node.inUse && left === 0) {
      if (!safe) {
        kept.emptyDefinitions++;
      } else if (node.inAutoLayout && node.children.length === 0) {
        kept.spacers++;
      } else {
        // The children go with it: drop what was planned for them.
        actions.length = mark;
        actions.push({ kind: 'empty', op: 'remove', id: node.id });
        return true;
      }
    }

    if (want.single && node.type === 'GROUP' && left === 1) {
      if (node.plain) {
        // The child takes the group's place, so the spot is not empty and the group needs nothing else.
        actions.push({ kind: 'single', op: 'ungroup', id: node.id });
        return false;
      }
      kept.groups++;
    }

    if (want.paints) {
      if (node.deadPaints > 0) actions.push({ kind: 'paints', op: 'paints', id: node.id, count: node.deadPaints });
      kept.styledPaints += node.styledPaints;
    }
    if (want.locked && node.locked) actions.push({ kind: 'locked', op: 'unlock', id: node.id });
    if (want.fraction) {
      const allow = { move: node.canMove, width: node.canResizeW, height: node.canResizeH };
      if (roundBox(node, allow)) actions.push({ kind: 'fraction', op: 'round', id: node.id, ...allow });
    }
    return false;
  };
  for (const root of roots) visit(root);
  return { actions, kept };
}

export type CleanCounts = Record<CleanKind, number>;

export const NO_COUNTS: CleanCounts = { hidden: 0, empty: 0, single: 0, paints: 0, fraction: 0, locked: 0, zero: 0 };

export function tally(actions: ReadonlyArray<CleanAction>): CleanCounts {
  const counts: CleanCounts = { ...NO_COUNTS };
  for (const action of actions) counts[action.kind]++;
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
  if (done.empty > 0) lines.push(`Deleted ${countOf(done.empty, 'empty group or frame', 'empty groups and frames')}`);
  if (done.single > 0) lines.push(`Ungrouped ${countOf(done.single, 'single-child group')}`);
  if (done.paints > 0) lines.push(`Removed ${countOf(paints, 'invisible paint')} from ${countOf(done.paints, 'layer')}`);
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
