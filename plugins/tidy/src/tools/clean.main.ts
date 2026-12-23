// Clean, sandbox side: snapshots the layer tree for the rules in lib/clean, then carries out the plan.
import { emit, insideInstance, pause } from '@ofp/sandbox';
import { CLEAN_KINDS, NO_COUNTS, countClean, idsOf, planClean, reportLines, roundBox, type CleanAction, type CleanCounts, type CleanKept, type CleanKind, type CleanNode, type RoundAllow } from '../lib/clean';
import { rootsFor } from '../sandbox';

export type CleanScope = 'page' | 'selection';

export interface CleanScan {
  scope: CleanScope;
  /** Layers looked at. */
  scanned: number;
  /** Instances met on the way. Their insides are never opened. */
  instances: number;
  /** Selected layers left out because they sit inside an instance. */
  insideInstance: number;
  /** How many layers each rule would touch on its own. */
  counts: CleanCounts;
  kept: CleanKept;
}

export interface CleanDone {
  done: CleanCounts;
  /** Invisible paints removed, over `done.paints` layers. */
  paints: number;
  /** Changes Figma refused. */
  failed: number;
  /** One sentence per rule that did something. */
  lines: string[];
  kept: CleanKept;
  instances: number;
  insideInstance: number;
}

interface Context {
  /** Inside a component or component set. */
  definition: boolean;
  /** Inside a boolean operation: moving or resizing a part would bend the shape. */
  artwork: boolean;
  /** The parent lays its children out itself. */
  parentAuto: boolean;
}

interface Snapshot {
  roots: CleanNode[];
  nodes: Map<string, SceneNode>;
  instances: number;
  insideInstance: number;
}

const ARTWORK: Record<string, boolean> = { VECTOR: true, BOOLEAN_OPERATION: true, LINE: true, STAR: true, POLYGON: true };
const SIZABLE: Record<string, boolean> = { FRAME: true, RECTANGLE: true, ELLIPSE: true, COMPONENT: true, COMPONENT_SET: true, INSTANCE: true, TEXT: true, SECTION: true };

const draws = (paint: Paint): boolean => paint.visible !== false && (paint.opacity === undefined || paint.opacity > 0);
const lays = (node: BaseNode): boolean => 'layoutMode' in node && node.layoutMode !== 'NONE';

function readNode(node: SceneNode, ctx: Context): CleanNode {
  const isInstance = node.type === 'INSTANCE';
  let inUse = false;
  let dead = 0;
  let styled = 0;

  if ('fills' in node) {
    const fills = node.fills;
    if (fills === figma.mixed) {
      inUse = true;
    } else {
      let hidden = 0;
      for (const paint of fills) {
        if (draws(paint)) inUse = true;
        else hidden++;
      }
      // An instance's paints belong to its component, and a style's paints to the style.
      if (hidden > 0 && !isInstance) {
        if ('fillStyleId' in node && node.fillStyleId !== '') styled += hidden;
        else dead += hidden;
      }
    }
  }
  if ('strokes' in node) {
    let hidden = 0;
    for (const paint of node.strokes) {
      if (draws(paint)) inUse = true;
      else hidden++;
    }
    if (hidden > 0 && !isInstance) {
      if ('strokeStyleId' in node && node.strokeStyleId !== '') styled += hidden;
      else dead += hidden;
    }
  }
  if (!inUse && 'exportSettings' in node && node.exportSettings.length > 0) inUse = true;
  if (!inUse && 'reactions' in node && node.reactions.length > 0) inUse = true;

  const artwork = ctx.artwork || ARTWORK[node.type] === true;
  const placed = ctx.parentAuto && !('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE');
  let canW = !artwork && SIZABLE[node.type] === true;
  let canH = canW;
  // Text that sizes itself would stop doing so if it were resized.
  if (node.type === 'TEXT' && node.textAutoResize !== 'NONE' && node.textAutoResize !== 'TRUNCATE') {
    canW = false;
    canH = false;
  }
  // Hug and fill would turn into fixed sizes.
  if ((canW || canH) && 'layoutSizingHorizontal' in node) {
    try {
      if (node.layoutSizingHorizontal !== 'FIXED') canW = false;
      if (node.layoutSizingVertical !== 'FIXED') canH = false;
    } catch (_err) {
      canW = false;
      canH = false;
    }
  }

  let plain = false;
  if (node.type === 'GROUP') {
    plain =
      node.opacity === 1 &&
      node.effects.length === 0 &&
      (node.blendMode === 'PASS_THROUGH' || node.blendMode === 'NORMAL') &&
      !node.locked &&
      !node.isMask &&
      node.exportSettings.length === 0 &&
      node.reactions.length === 0 &&
      !node.children.some((child) => 'isMask' in child && child.isMask);
  }

  return {
    id: node.id,
    type: node.type,
    visible: node.visible,
    locked: node.locked,
    opacity: 'opacity' in node ? node.opacity : 1,
    children: [],
    inUse,
    deadPaints: dead,
    styledPaints: styled,
    x: node.x,
    y: node.y,
    w: node.width,
    h: node.height,
    canMove: !artwork && !placed,
    canResizeW: canW,
    canResizeH: canH,
    definition: ctx.definition || node.type === 'COMPONENT' || node.type === 'COMPONENT_SET',
    inAutoLayout: placed,
    plain,
  };
}

/** What a root inherits from the layers above it. */
function contextOf(node: SceneNode): Context {
  const ctx: Context = { definition: false, artwork: false, parentAuto: node.parent ? lays(node.parent) : false };
  let p: BaseNode | null = node.parent;
  while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
    if (p.type === 'COMPONENT' || p.type === 'COMPONENT_SET') ctx.definition = true;
    if (p.type === 'BOOLEAN_OPERATION') ctx.artwork = true;
    p = p.parent;
  }
  return ctx;
}

/** Copy the scope into plain data. Instances are recorded but never opened. */
async function snapshot(scope: CleanScope): Promise<Snapshot> {
  const snap: Snapshot = { roots: [], nodes: new Map<string, SceneNode>(), instances: 0, insideInstance: 0 };
  const stack: Array<{ node: SceneNode; parent: CleanNode | null; ctx: Context }> = [];
  const roots = rootsFor(scope);
  for (let i = roots.length - 1; i >= 0; i--) {
    if (scope === 'selection' && insideInstance(roots[i])) snap.insideInstance++;
    else stack.push({ node: roots[i], parent: null, ctx: contextOf(roots[i]) });
  }
  let seen = 0;
  while (stack.length > 0) {
    const item = stack.pop() as { node: SceneNode; parent: CleanNode | null; ctx: Context };
    const node = item.node;
    const entry = readNode(node, item.ctx);
    if (item.parent) item.parent.children.push(entry);
    else snap.roots.push(entry);
    snap.nodes.set(entry.id, node);
    if (node.type === 'INSTANCE') {
      snap.instances++;
    } else if ('children' in node) {
      const ctx: Context = { definition: entry.definition, artwork: item.ctx.artwork || node.type === 'BOOLEAN_OPERATION', parentAuto: lays(node) };
      const kids = node.children;
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], parent: entry, ctx });
    }
    if (++seen % 400 === 0) {
      emit('clean.progress', { scanned: seen });
      await pause();
    }
  }
  return snap;
}

/** Remove fills and strokes that draw nothing. Returns how many paints went. */
function removeDeadPaints(node: SceneNode): number {
  let removed = 0;
  if ('fills' in node && !('fillStyleId' in node && node.fillStyleId !== '')) {
    const fills = node.fills;
    if (fills !== figma.mixed) {
      const keep = fills.filter(draws);
      if (keep.length !== fills.length) {
        removed += fills.length - keep.length;
        node.fills = keep;
      }
    }
  }
  if ('strokes' in node && !('strokeStyleId' in node && node.strokeStyleId !== '')) {
    const strokes = node.strokes;
    const keep = strokes.filter(draws);
    if (keep.length !== strokes.length) {
      removed += strokes.length - keep.length;
      node.strokes = keep;
    }
  }
  return removed;
}

/** Put a layer on whole pixels, measuring it as it is now. Returns false when it already was. */
function roundNode(node: SceneNode, allow: RoundAllow): boolean {
  const next = roundBox({ x: node.x, y: node.y, w: node.width, h: node.height }, allow);
  if (!next) return false;
  if (next.w !== undefined || next.h !== undefined) {
    const w = next.w !== undefined ? next.w : node.width;
    const h = next.h !== undefined ? next.h : node.height;
    // Without constraints, so the children do not slide when their parent moves by a fraction.
    if ('resizeWithoutConstraints' in node) node.resizeWithoutConstraints(w, h);
    else if ('resize' in node) node.resize(w, h);
  }
  if (next.x !== undefined) node.x = next.x;
  if (next.y !== undefined) node.y = next.y;
  return true;
}

export const cleanHandlers = {
  /** Count what each rule would touch. Nothing is changed. */
  'clean.scan': async (p: { scope: CleanScope }): Promise<CleanScan> => {
    const snap = await snapshot(p.scope);
    const { counts, kept } = countClean(snap.roots);
    return { scope: p.scope, scanned: snap.nodes.size, instances: snap.instances, insideInstance: snap.insideInstance, counts, kept };
  },

  /** Select the layers one rule would touch, so they can be looked at first. */
  'clean.select': async (p: { scope: CleanScope; kind: CleanKind }): Promise<{ selected: number }> => {
    const snap = await snapshot(p.scope);
    const nodes: SceneNode[] = [];
    for (const id of idsOf(snap.roots, p.kind)) {
      const node = snap.nodes.get(id);
      if (node && !node.removed) nodes.push(node);
    }
    if (nodes.length === 0) return { selected: 0 };
    figma.currentPage.selection = nodes;
    figma.viewport.scrollAndZoomIntoView(nodes);
    return { selected: nodes.length };
  },

  /** Apply the ticked rules on a fresh snapshot: structure first and bottom-up, rounding last and top-down. */
  'clean.apply': async (p: { scope: CleanScope; kinds: CleanKind[] }): Promise<CleanDone> => {
    const kinds = CLEAN_KINDS.filter((kind) => p.kinds.indexOf(kind) !== -1);
    if (kinds.length === 0) throw new Error('Tick at least one thing to clean.');
    const snap = await snapshot(p.scope);
    const plan = planClean(snap.roots, kinds);
    const done: CleanCounts = { ...NO_COUNTS };
    let paints = 0;
    let failed = 0;
    const rounds: Array<Extract<CleanAction, { op: 'round' }>> = [];
    const total = plan.actions.length;

    for (let i = 0; i < total; i++) {
      const action = plan.actions[i];
      if (action.op === 'round') {
        rounds.push(action);
        continue;
      }
      const node = snap.nodes.get(action.id);
      if (!node) continue;
      if (node.removed) {
        // Figma deletes a group by itself when its last child goes, which is the result this action wanted.
        if (action.op === 'remove' && action.kind === 'empty') done.empty++;
        continue;
      }
      try {
        if (action.op === 'remove') {
          node.remove();
          done[action.kind]++;
        } else if (action.op === 'ungroup') {
          if ('children' in node) {
            figma.ungroup(node);
            done.single++;
          }
        } else if (action.op === 'unlock') {
          node.locked = false;
          done.locked++;
        } else {
          const removed = removeDeadPaints(node);
          if (removed > 0) {
            paints += removed;
            done.paints++;
          }
        }
      } catch (_err) {
        failed++;
      }
      if (i % 200 === 199) {
        emit('clean.progress', { done: i + 1, total });
        await pause();
      }
    }

    for (let i = rounds.length - 1; i >= 0; i--) {
      const action = rounds[i];
      const node = snap.nodes.get(action.id);
      if (!node || node.removed) continue;
      try {
        if (roundNode(node, action)) done.fraction++;
      } catch (_err) {
        failed++;
      }
      if (i % 200 === 199) await pause();
    }

    const changed = CLEAN_KINDS.some((kind) => done[kind] > 0);
    if (changed) figma.commitUndo();
    return { done, paints, failed, lines: reportLines(done, paints), kept: plan.kept, instances: snap.instances, insideInstance: snap.insideInstance };
  },
};
