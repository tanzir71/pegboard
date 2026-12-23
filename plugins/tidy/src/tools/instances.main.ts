// Instances, sandbox side: finds every instance on the page and acts on all instances of one component.
import { emit, insideInstance, pageOf, pause } from '@ofp/sandbox';
import { MISSING_ID, tallyUsage, usageTotals, type InstanceUse, type UsageRow, type UsageTotals } from '../lib/instances';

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

/** Every instance on the current page with its main component. `only` keeps one component's instances. */
async function collect(only?: string): Promise<Found[]> {
  const nodes = figma.currentPage.findAllWithCriteria({ types: ['INSTANCE'] });
  const out: Found[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const info = infoOf(await mainOf(node));
    if (only === undefined || info.id === only) out.push({ node, info, nested: insideInstance(node) });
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

/** Run one change over the instances of a component that are not inside another instance. */
async function eachDirect(componentId: string, change: (node: InstanceNode) => void): Promise<InstanceDone> {
  const found = await collect(componentId);
  const result: InstanceDone = { done: 0, nested: 0, failed: 0 };
  for (let i = 0; i < found.length; i++) {
    const entry = found[i];
    if (entry.nested) {
      result.nested++;
      continue;
    }
    if (entry.node.removed) continue;
    try {
      change(entry.node);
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
  /** The components used on this page, with how often. */
  'instances.scan': async (): Promise<InstanceScan> => {
    const found = await collect();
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

  /** Select every instance of a component, nested ones included: selecting changes nothing. */
  'instances.select': async (p: { componentId: string }): Promise<{ selected: number }> => {
    const nodes = (await collect(p.componentId)).map((f) => f.node);
    if (nodes.length === 0) return { selected: 0 };
    figma.currentPage.selection = nodes;
    figma.viewport.scrollAndZoomIntoView(nodes);
    return { selected: nodes.length };
  },

  'instances.reset': (p: { componentId: string }): Promise<InstanceDone> => eachDirect(p.componentId, clearOverrides),

  /** Turn every instance of a component into plain frames, and select them. */
  'instances.detach': async (p: { componentId: string }): Promise<InstanceDone> => {
    const frames: FrameNode[] = [];
    const result = await eachDirect(p.componentId, (node) => {
      frames.push(node.detachInstance());
    });
    if (frames.length > 0) figma.currentPage.selection = frames;
    return result;
  },

  /**
   * Swap every instance of the source component to the selected target. Figma keeps the overrides it can carry over.
   * The target is read from the selection again, and must still be the one the panel showed.
   */
  'instances.swap': async (p: { componentId: string; targetId: string }): Promise<InstanceDone> => {
    const target = await selectedComponent();
    if (!target || target.id !== p.targetId) throw new Error('The swap target changed. Select the component or instance to swap to, then try again.');
    if (target.id === p.componentId) throw new Error('These instances already use that component. Select a different one to swap to.');
    return eachDirect(p.componentId, (node) => node.swapComponent(target));
  },
};
