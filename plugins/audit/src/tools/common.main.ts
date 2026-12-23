// Sandbox helpers every audit tool shares: what a scan covers, a walk that reports progress, and row clicks.
import { emit, focusNodes, pageOf, pause } from '@ofp/sandbox';
import { scopeLabel, type ScopeArg, type ScopeInfo } from '../lib/scope';
import { interactiveTerm, isPointerTrigger } from '../lib/targets';

/** Set on every layer group this suite draws (focus badges, vision copies) so the audits do not report their own output. */
export const GENERATED_KEY = 'pegboard.generated';

export function isGenerated(node: SceneNode): boolean {
  return (node.type === 'GROUP' || node.type === 'FRAME') && node.getPluginData(GENERATED_KEY) !== '';
}

function dropNested(nodes: ReadonlyArray<SceneNode>): SceneNode[] {
  const ids = new Set<string>();
  for (const n of nodes) ids.add(n.id);
  return nodes.filter((node) => {
    let p: BaseNode | null = node.parent;
    while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT') {
      if (ids.has(p.id)) return false;
      p = p.parent;
    }
    return true;
  });
}

/**
 * Turn what the UI asked for into layers. Ids that no longer exist fall back to the selection, then to the page.
 * Pass `exact` when the layers will be changed: then ids that are gone resolve to nothing, never to other layers.
 */
export async function resolveScope(arg: ScopeArg, exact = false): Promise<{ roots: ReadonlyArray<SceneNode>; info: ScopeInfo }> {
  let picked: SceneNode[] = [];
  if (Array.isArray(arg)) {
    for (const id of arg) {
      const n = await figma.getNodeByIdAsync(id);
      if (n && !n.removed && n.type !== 'PAGE' && n.type !== 'DOCUMENT' && pageOf(n) === figma.currentPage) picked.push(n as SceneNode);
    }
  }
  if (exact && picked.length === 0 && Array.isArray(arg) && arg.length > 0) return { roots: [], info: { kind: 'selection', ids: [], label: scopeLabel('selection', []) } };
  if (picked.length === 0 && arg !== 'page') picked = figma.currentPage.selection.slice();
  if (picked.length === 0) return { roots: figma.currentPage.children, info: { kind: 'page', ids: [], label: scopeLabel('page', []) } };
  const roots = dropNested(picked);
  return { roots, info: { kind: 'selection', ids: roots.map((n) => n.id), label: scopeLabel('selection', roots.map((n) => n.name)) } };
}

/** A layer that can stand for one screen. */
export type Holder = SceneNode & ChildrenMixin;

const HOLDERS: Partial<Record<SceneNode['type'], true>> = { FRAME: true, COMPONENT: true, COMPONENT_SET: true, INSTANCE: true, SECTION: true, GROUP: true };

/** The one frame a tool works on: the first id asked for when it is still there, else the selected layer. */
export async function pickHolder(scope: ScopeArg, say: { many: string; single: string }): Promise<Holder> {
  let node: BaseNode | null = null;
  if (Array.isArray(scope) && scope.length > 0) {
    const found = await figma.getNodeByIdAsync(scope[0]);
    if (found && !found.removed && pageOf(found) === figma.currentPage) node = found;
  }
  if (!node) {
    const sel = figma.currentPage.selection;
    if (sel.length === 0) throw new Error('Select a frame first.');
    if (sel.length > 1) throw new Error(say.many);
    node = sel[0];
  }
  if (node.type === 'PAGE' || node.type === 'DOCUMENT' || !HOLDERS[(node as SceneNode).type] || !('children' in node)) throw new Error(say.single);
  return node as Holder;
}

/** Progress of one walk. Set `skip` after a node is handed out to leave its children alone. */
export interface Pace {
  done: number;
  /** 0 to 1, by top-level branch. */
  part: number;
  skip: boolean;
}

export const newPace = (): Pace => ({ done: 0, part: 0, skip: false });

function* subtree(top: SceneNode, pace: Pace): Generator<SceneNode> {
  const stack: SceneNode[] = [top];
  while (stack.length > 0) {
    const node = stack.pop() as SceneNode;
    pace.done++;
    pace.skip = false;
    yield node;
    if (pace.skip || !('children' in node)) continue;
    const kids = node.children;
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
}

/** Depth-first over the roots. Progress moves with each root and each of its direct children. */
export function* walkScope(roots: ReadonlyArray<SceneNode>, pace: Pace): Generator<SceneNode> {
  for (let r = 0; r < roots.length; r++) {
    const root = roots[r];
    pace.part = r / roots.length;
    pace.done++;
    pace.skip = false;
    yield root;
    if (pace.skip || !('children' in root)) continue;
    const kids = root.children;
    for (let k = 0; k < kids.length; k++) {
      pace.part = (r + k / kids.length) / roots.length;
      yield* subtree(kids[k], pace);
    }
  }
  pace.skip = false;
}

/** Call once per node in a scan loop: every few hundred layers it reports progress and lets Figma breathe. */
export async function breathe(pace: Pace): Promise<void> {
  if (pace.done % 300 !== 0) return;
  emit('audit.progress', { done: pace.done, part: pace.part });
  await pause();
}

/** Layers under a node, itself not counted. */
export function countInside(node: SceneNode): number {
  let count = 0;
  const stack: SceneNode[] = [node];
  while (stack.length > 0) {
    const n = stack.pop() as SceneNode;
    if (!('children' in n)) continue;
    const kids = n.children;
    count += kids.length;
    for (let i = 0; i < kids.length; i++) stack.push(kids[i]);
  }
  return count;
}

/**
 * Why a layer counts as interactive, or null: a prototype interaction a pointer sets off,
 * or an instance, frame or component whose name carries one of the control words.
 */
export function interactiveReason(node: SceneNode): string | null {
  if ('reactions' in node && node.reactions) {
    for (const reaction of node.reactions) {
      if (reaction.trigger && isPointerTrigger(reaction.trigger.type)) return 'Prototype interaction';
    }
  }
  if (node.type === 'INSTANCE' || node.type === 'FRAME' || node.type === 'COMPONENT') {
    // A variant is called "State=Hover". The set it sits in carries the control's name.
    const parent = node.parent;
    const name = node.type === 'COMPONENT' && parent && parent.type === 'COMPONENT_SET' ? parent.name : node.name;
    const term = interactiveTerm(name);
    if (term) return `Named ${term}`;
  }
  return null;
}

/** Where a layer sits on the page. Falls back to its own position when Figma reports no bounding box. */
export function pageBox(node: SceneNode): { x: number; y: number; width: number; height: number } {
  const b = node.absoluteBoundingBox;
  if (b) return { x: b.x, y: b.y, width: b.width, height: b.height };
  const t = node.absoluteTransform;
  return { x: t[0][2], y: t[1][2], width: node.width, height: node.height };
}

export const commonHandlers = {
  /** A list row was clicked: select its layers and bring them into view. */
  'audit.focus': (p: { ids: string[] }): Promise<number> => focusNodes(p.ids),
};
