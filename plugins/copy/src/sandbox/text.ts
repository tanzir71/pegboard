// Sandbox helpers for reading and changing text layers.
// Every change goes through insertCharacters and deleteCharacters on a range, so styling outside the range is kept
// and the new characters take the style of the first character they replace.
import { insideInstance, isVisible, loadFonts, pause } from '@ofp/sandbox';
import { minimalEdit, sortEdits, type TextEdit } from '../lib/edits';

/** Replace the characters from start up to end. Fonts must be loaded first. */
export function replaceRange(node: TextNode, start: number, end: number, text: string): void {
  const length = node.characters.length;
  if (text.length > 0) {
    // AFTER copies the style of the character at `start`, which is the first one being replaced.
    // At the very end of the text there is nothing after, so copy the character before instead.
    node.insertCharacters(start, text, start < length ? 'AFTER' : 'BEFORE');
  }
  if (end > start) node.deleteCharacters(start + text.length, end + text.length);
}

/** Apply edits written against the layer's current text. Works from the last edit to the first so offsets stay valid. */
export function applyNodeEdits(node: TextNode, edits: ReadonlyArray<TextEdit>): void {
  const sorted = sortEdits(edits);
  for (let i = sorted.length - 1; i >= 0; i--) replaceRange(node, sorted[i].start, sorted[i].end, sorted[i].text);
}

export type SetResult = 'changed' | 'same' | 'font';

/** Make the layer read `next`, touching only the part that differs. 'font' means a font is missing and nothing changed. */
export async function setText(node: TextNode, next: string): Promise<SetResult> {
  const edit = minimalEdit(node.characters, next);
  if (!edit) return 'same';
  if (!(await loadFonts(node))) return 'font';
  replaceRange(node, edit.start, edit.end, edit.text);
  return 'changed';
}

/** The text layer with this id, or null when it is gone, is not text, or the id is not a layer id at all. */
export async function textNodeById(id: string): Promise<TextNode | null> {
  let node: BaseNode | null = null;
  try {
    node = await figma.getNodeByIdAsync(id);
  } catch (_e) {
    // An id typed by hand into a sheet may not be a valid id. Treat it as a missing layer.
    return null;
  }
  return node && node.type === 'TEXT' && !node.removed ? node : null;
}

interface Tied {
  readonly boundVariables?: { readonly value?: unknown; readonly defaultValue?: unknown };
}

/** True when a component property takes its value from a variable: on an instance, or as the default in its component. */
export const isTied = (property: Tied | undefined): boolean => !!property && !!property.boundVariables && !!(property.boundVariables.value || property.boundVariables.defaultValue);

/**
 * True when the text of this layer comes from a string variable, by itself or through a text property. Figma lets a plugin
 * write to such a layer, and it stops following the variable without a word.
 */
export function showsVariable(node: TextNode): boolean {
  if (node.boundVariables && (node.boundVariables as { characters?: unknown }).characters) return true;
  const uses = node.componentPropertyReferences;
  const key = uses ? uses.characters : undefined;
  if (!key) return false;
  try {
    for (let up: BaseNode | null = node.parent; up && up.type !== 'PAGE' && up.type !== 'DOCUMENT'; up = up.parent) {
      if (up.type === 'INSTANCE' && up.componentProperties[key]) return isTied(up.componentProperties[key]);
      if (up.type === 'COMPONENT_SET' || (up.type === 'COMPONENT' && !(up.parent && up.parent.type === 'COMPONENT_SET'))) return isTied(up.componentPropertyDefinitions[key]);
    }
  } catch (_err) {
    // A component with conflicting variants cannot be asked for its properties.
  }
  return false;
}

export interface CollectOptions {
  /** Include text layers that are hidden, or sit inside a hidden layer. */
  hidden: boolean;
  /** Include text layers inside component instances. */
  instances: boolean;
  /** Stop after this many text layers. */
  limit?: number;
  /** Text layers that show a variable: 'none' leaves them out, 'picked' takes only those that are in `roots` themselves. All by default. */
  variables?: 'all' | 'picked' | 'none';
}

export interface Collected {
  nodes: TextNode[];
  /** Text layers left out because they are hidden. */
  hidden: number;
  /** Text layers left out because they sit inside an instance. */
  inInstances: number;
  /** Text layers left out because they show a variable. */
  bound: number;
  truncated: boolean;
}

interface Visit {
  node: SceneNode;
  visible: boolean;
  instance: boolean;
}

/** Every text layer in and under `roots`, in layer order, with counts of what the options left out. */
export async function collectText(roots: ReadonlyArray<SceneNode>, options: CollectOptions): Promise<Collected> {
  const out: Collected = { nodes: [], hidden: 0, inInstances: 0, bound: 0, truncated: false };
  const variables = options.variables || 'all';
  const limit = options.limit === undefined ? Infinity : options.limit;
  const stack: Visit[] = [];
  for (let i = roots.length - 1; i >= 0; i--) {
    const root = roots[i];
    // A root's own visibility is checked in the loop; here only what its ancestors say.
    const parentVisible = root.parent && root.parent.type !== 'PAGE' && root.parent.type !== 'DOCUMENT' ? isVisible(root.parent as SceneNode) : true;
    stack.push({ node: root, visible: parentVisible, instance: insideInstance(root) });
  }
  let seen = 0;
  while (stack.length > 0) {
    const visit = stack.pop() as Visit;
    const node = visit.node;
    const visible = visit.visible && node.visible;
    if (node.type === 'TEXT') {
      if (!visible && !options.hidden) out.hidden++;
      else if (visit.instance && !options.instances) out.inInstances++;
      else if (variables !== 'all' && !(variables === 'picked' && roots.indexOf(node) !== -1) && showsVariable(node)) out.bound++;
      else if (out.nodes.length >= limit) {
        out.truncated = true;
        break;
      } else out.nodes.push(node);
    } else if ('children' in node) {
      const instance = visit.instance || node.type === 'INSTANCE';
      const kids = node.children;
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], visible, instance });
    }
    if (++seen % 400 === 0) await pause();
  }
  return out;
}

/** The top-level layer (a direct child of the page) that holds this node. */
export function topLevelOf(node: SceneNode): SceneNode {
  let n: SceneNode = node;
  while (n.parent && n.parent.type !== 'PAGE' && n.parent.type !== 'DOCUMENT') n = n.parent as SceneNode;
  return n;
}
