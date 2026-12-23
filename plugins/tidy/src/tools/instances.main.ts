// Instances, sandbox side: finds every instance on the page or in the file, and acts on all instances of some components.
import { emit, insideInstance, pageOf, pause } from '@ofp/sandbox';
import { MISSING_ID, tallyUsage, usageTotals, type InstanceUse, type UsageRow, type UsageTotals } from '../lib/instances';
import { loadFontsIn } from '../replace';
import { nodesOfTypes, selectAcross } from '../sandbox';

export type InstanceScope = 'page' | 'file';

/** Which instances an action is about: all of these components, in this scope. */
export interface InstanceQuery {
  componentIds: string[];
  scope: InstanceScope;
}

export interface InstanceScan {
  rows: UsageRow[];
  totals: UsageTotals;
}

export interface SwapTarget {
  id: string;
  name: string;
  variant: string;
  local: boolean;
}

export interface InstanceDone {
  done: number;
  /** Instances inside other instances. They are left alone. */
  nested: number;
  /** Instances Figma refused to change. */
  failed: number;
  /** Text that could not be put back after a reset, because its font is missing. */
  lostText: number;
}

interface MainInfo {
  id: string;
  name: string;
  variant: string;
  local: boolean;
  missing: boolean;
}

function infoOf(main: ComponentNode | null): MainInfo {
  if (!main) return { id: MISSING_ID, name: 'Missing component', variant: '', local: false, missing: true };
  const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null;
  const local = !main.remote;
  // A local component with no place in the document was deleted. Figma keeps it only so its instances still draw.
  const missing = main.removed || (local && pageOf(main) === null);
  return { id: main.id, name: set ? set.name : main.name, variant: set ? main.name : '', local, missing };
}

interface Found {
  node: InstanceNode;
  info: MainInfo;
  nested: boolean;
}

async function mainOf(node: InstanceNode): Promise<ComponentNode | null> {
  try {
    return await node.getMainComponentAsync();
  } catch (_err) {
    return null;
  }
}

/** Every instance in a scope with its main component. `only` keeps the instances of some components. */
async function collect(scope: InstanceScope, only?: ReadonlyArray<string>): Promise<Found[]> {
  let nodes: InstanceNode[] = [];
  for (const page of await nodesOfTypes(scope, ['INSTANCE'], 'instances.progress')) nodes = nodes.concat(page.nodes as InstanceNode[]);
  const out: Found[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const info = infoOf(await mainOf(node));
    if (only === undefined || only.indexOf(info.id) !== -1) out.push({ node, info, nested: insideInstance(node) });
    if (i % 200 === 199) {
      emit('instances.progress', { done: i + 1, total: nodes.length });
      await pause();
    }
  }
  return out;
}

async function selectedComponent(): Promise<ComponentNode | null> {
  const selection = figma.currentPage.selection;
  if (selection.length !== 1) return null;
  const node = selection[0];
  if (node.type === 'COMPONENT') return node;
  if (node.type === 'INSTANCE') return mainOf(node);
  if (node.type === 'COMPONENT_SET') {
    try {
      return node.defaultVariant;
    } catch (_err) {
      return null;
    }
  }
  return null;
}

function clearOverrides(node: InstanceNode): void {
  // removeOverrides replaced resetOverrides; older Figma builds only have the latter.
  const modern = node as InstanceNode & { removeOverrides?: () => void };
  if (typeof modern.removeOverrides === 'function') modern.removeOverrides();
  else node.resetOverrides();
}

/** What the component properties of an instance should hold after a reset. Figma leaves them as they are. */
async function homeValues(node: InstanceNode, keepText: boolean): Promise<Record<string, string | boolean>> {
  const out: Record<string, string | boolean> = {};
  const main = await mainOf(node);
  if (!main) return out;
  let definitions: ComponentPropertyDefinitions;
  try {
    definitions = (main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main).componentPropertyDefinitions;
  } catch (_err) {
    // A set with conflicting variants has none to offer.
    return out;
  }
  const now = node.componentProperties;
  for (const name of Object.keys(now)) {
    const { type, value } = now[name];
    const home = definitions[name];
    if (!home || type === 'VARIANT' || type === 'SLOT') continue;
    const wanted = type === 'TEXT' && keepText ? value : home.defaultValue;
    // Text is always set: the reset may take it back.
    if (wanted !== undefined && (wanted !== value || type === 'TEXT')) out[name] = wanted as string | boolean;
  }
  return out;
}

/**
 * Put an instance back to the look of its main component. Figma's reset takes more than the look: the layer's own name,
 * its place in the parent, its role as a mask and the prototype links set on it. Those belong to where it is used, so they stay.
 */
async function backToMain(node: InstanceNode, keepText: boolean): Promise<void> {
  const links: Array<{ id: string; reactions: ReadonlyArray<Reaction> }> = [];
  for (const { id, overriddenFields } of node.overrides) {
    if (overriddenFields.indexOf('reactions') === -1) continue;
    const layer = id === node.id ? node : await figma.getNodeByIdAsync(id);
    if (layer && 'reactions' in layer) links.push({ id, reactions: layer.reactions });
  }
  const { name, x, y, isMask, layoutPositioning } = node;
  const parent = node.parent;
  const flows = layoutPositioning !== 'ABSOLUTE' && !!parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE';
  const values = await homeValues(node, keepText);
  clearOverrides(node);
  if (Object.keys(values).length > 0) node.setProperties(values);
  if (node.name !== name) node.name = name;
  if (node.isMask !== isMask) node.isMask = isMask;
  if (!flows) {
    if (node.layoutPositioning !== layoutPositioning) node.layoutPositioning = layoutPositioning;
    if (node.x !== x) node.x = x;
    if (node.y !== y) node.y = y;
  }
  for (const { id, reactions } of links) {
    const layer = id === node.id ? node : await figma.getNodeByIdAsync(id);
    if (!layer || !('setReactionsAsync' in layer)) continue;
    try {
      await layer.setReactionsAsync(reactions.map((reaction) => ({ trigger: reaction.trigger, actions: reaction.actions || (reaction.action ? [reaction.action] : []) })));
    } catch (_err) {
      // Figma refuses links to a screen that is gone. They led nowhere.
    }
  }
}

/**
 * Reset an instance and give it back what its text layers said. Returns how many texts could not be put back.
 * Inside an instance a layer keeps its id through a reset, so the texts are matched by id.
 */
async function resetKeepingText(node: InstanceNode, fonts: Set<string>): Promise<number> {
  const texts = node.findAllWithCriteria({ types: ['TEXT'] }).map((layer) => ({ id: layer.id, characters: layer.characters }));
  await backToMain(node, true);
  const now: Record<string, TextNode> = {};
  for (const layer of node.findAllWithCriteria({ types: ['TEXT'] })) now[layer.id] = layer;
  let lost = 0;
  for (const text of texts) {
    const layer = now[text.id];
    if (layer && layer.characters === text.characters) continue;
    try {
      if (!layer) throw new Error('gone');
      await loadFontsIn(layer, fonts);
      layer.characters = text.characters;
    } catch (_err) {
      lost++;
    }
  }
  return lost;
}

/** Run one change over the instances of some components that are not inside another instance. */
async function eachDirect(q: InstanceQuery, change: (node: InstanceNode) => void | Promise<number | void>): Promise<InstanceDone> {
  const found = await collect(q.scope, q.componentIds);
  const result: InstanceDone = { done: 0, nested: 0, failed: 0, lostText: 0 };
  for (let i = 0; i < found.length; i++) {
    const entry = found[i];
    if (entry.nested) {
      result.nested++;
      continue;
    }
    if (entry.node.removed) continue;
    try {
      result.lostText += (await change(entry.node)) || 0;
      result.done++;
    } catch (_err) {
      result.failed++;
    }
    if (i % 100 === 99) await pause();
  }
  if (result.done > 0) figma.commitUndo();
  return result;
}

export const instancesHandlers = {
  /** The components used on this page or in the file, with how often. */
  'instances.scan': async (p?: { scope: InstanceScope }): Promise<InstanceScan> => {
    const found = await collect(p ? p.scope : 'page');
    const uses: InstanceUse[] = found.map((f) => ({ componentId: f.info.id, name: f.info.name, variant: f.info.variant, local: f.info.local, missing: f.info.missing, nested: f.nested }));
    const rows = tallyUsage(uses);
    return { rows, totals: usageTotals(rows) };
  },

  /** The component the selection stands for: a component, the main component of an instance, or a set's default variant. */
  'instances.target': async (): Promise<SwapTarget | null> => {
    const main = await selectedComponent();
    if (!main) return null;
    const info = infoOf(main);
    return { id: info.id, name: info.name, variant: info.variant, local: info.local };
  },

  /** Select every instance of the components, nested ones included: selecting changes nothing. */
  'instances.select': async (p: InstanceQuery): Promise<{ selected: number; elsewhere: number }> => selectAcross((await collect(p.scope, p.componentIds)).map((f) => f.node)),

  /** Put every instance back to its main component's look, with or without the text it has now. */
  'instances.reset': (p: InstanceQuery & { keepText: boolean }): Promise<InstanceDone> => {
    const fonts = new Set<string>();
    return eachDirect(p, (node) => (p.keepText ? resetKeepingText(node, fonts) : backToMain(node, false)));
  },

  /** Turn every instance of the components into plain frames, and select them. */
  'instances.detach': async (p: InstanceQuery): Promise<InstanceDone> => {
    const frames: FrameNode[] = [];
    const result = await eachDirect(p, (node) => {
      frames.push(node.detachInstance());
    });
    if (frames.length > 0) await selectAcross(frames);
    return result;
  },

  /**
   * Swap every instance of the source components to the selected target. Figma keeps the overrides it can carry over.
   * The target is read from the selection again, and must still be the one the panel showed.
   */
  'instances.swap': async (p: InstanceQuery & { targetId: string }): Promise<InstanceDone> => {
    const target = await selectedComponent();
    if (!target || target.id !== p.targetId) throw new Error('The swap target changed. Select the component or instance to swap to, then try again.');
    const sources = p.componentIds.filter((id) => id !== target.id);
    if (sources.length === 0) throw new Error('These instances already use that component. Select a different one to swap to.');
    return eachDirect({ componentIds: sources, scope: p.scope }, (node) => node.swapComponent(target));
  },
};
