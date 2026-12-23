// Make components, sandbox side: finds similar layers, turns them into a component and its instances,
// and does the related jobs: properties, variants, attaching detached frames, and changing the main component.
import { emit, insideInstance, nodePath, pageOf, pause } from '@ofp/sandbox';
import { carry, fitPins, propertyNames, propose, type Carry, type Detail, type Proposal } from '../lib/carry';
import { align, type Alignment, baseName, countLayers, findSets, sureness, suggestName, type Candidate, type Shape } from '../lib/match';
import { variantGrid, variantName } from '../lib/variants';
import { attachTo, dressTree, isBox, layerAt, loadFontsIn, readDetail, readShape, relink, sizeLike, spotOf, tradePlaces, type PropertyAt } from '../replace';
import { nodesOfTypes, outermost, scopePages, type Scope } from '../sandbox';

export interface MemberRow {
  id: string;
  name: string;
  path: string;
  w: number;
  h: number;
  /** 0 to 1. */
  sure: number;
}

export interface SimilarSet {
  /** Id of the layer proposed as the main one. */
  id: string;
  name: string;
  layers: number;
  members: MemberRow[];
  /** The larger set these sit inside of. */
  within: string | null;
}

export interface FindResult {
  /** 'picked' when the selection itself is the set. */
  source: 'page' | 'selection' | 'picked';
  sets: SimilarSet[];
  scanned: number;
}

export interface CompareResult {
  main: string;
  members: Array<MemberRow & Carry>;
  proposals: Array<Proposal & { name: string }>;
}

export interface MakeResult {
  component: string;
  replaced: number;
  /** Layers that stay as they are, and why. */
  skipped: Array<{ name: string; why: string }>;
  /** Layers inside the new instances that moved or changed size. */
  shifted: number;
  refused: number;
}

export interface PropertyScan {
  components: Array<{
    /** The component, or the set it belongs to. */
    id: string;
    name: string;
    instances: number;
    proposals: Array<{ layer: string; kind: 'text' | 'toggle'; name: string; values: string[]; shown: number; total: number; targets: Array<{ component: string; path: number[] }> }>;
  }>;
  /** Components without an instance, where nothing can be compared. */
  unused: number;
}

export interface LooseComponent {
  id: string;
  name: string;
  w: number;
  h: number;
  picked: boolean;
}

export interface DetachedRow {
  id: string;
  name: string;
  path: string;
  page: string;
  component: { id: string; name: string; remote: boolean };
  sure: number;
  /** Figma remembers where it was detached from, or only its name and layers say so. */
  why: 'detached' | 'name';
  loses: number;
}

export interface MainRow {
  id: string;
  name: string;
  page: string;
  instances: number;
  sure: number;
}

export interface MainScan {
  /** Components with the same name, which are probably copies of each other. */
  copies: Array<{ name: string; set: boolean; mains: MainRow[] }>;
  /** The selected instance, when it could become the main one. */
  picked: { id: string; name: string; main: string; instances: number; library: boolean } | null;
}

const MAX_SETS = 80;
const parentPath = (node: SceneNode): string => (node.parent && node.parent.type !== 'PAGE' ? nodePath(node.parent as SceneNode) : '');
const inComponent = (node: BaseNode): boolean => {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'COMPONENT' || p.type === 'COMPONENT_SET') return true;
  return false;
};
const row = (node: SceneNode, sure: number): MemberRow => ({ id: node.id, name: node.name, path: parentPath(node), w: node.width, h: node.height, sure });
const fullName = (component: ComponentNode): string => (component.parent && component.parent.type === 'COMPONENT_SET' ? `${component.parent.name} · ${component.name.replace(/[^,=]+=/g, '').trim()}` : component.name);

async function scene(id: string): Promise<SceneNode | null> {
  const node = await figma.getNodeByIdAsync(id);
  return node && !node.removed && node.type !== 'PAGE' && node.type !== 'DOCUMENT' ? (node as SceneNode) : null;
}

/** Every frame and group that could become a component: outside components and instances, not empty, not tiny. */
async function candidatesIn(roots: ReadonlyArray<SceneNode>): Promise<{ candidates: Candidate[]; nodes: Map<string, SceneNode>; scanned: number }> {
  const candidates: Candidate[] = [];
  const nodes = new Map<string, SceneNode>();
  let scanned = 0;
  const visit = (node: SceneNode, shape: Shape, parents: string[]): void => {
    scanned++;
    if (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET' || node.type === 'INSTANCE' || node.type === 'BOOLEAN_OPERATION' || !('children' in node)) return;
    if (isBox(node) && node.children.length > 0 && node.width >= 8 && node.height >= 8 && node.visible) {
      candidates.push({ shape, parents });
      nodes.set(node.id, node);
    }
    const below = parents.concat(node.id);
    node.children.forEach((kid, i) => visit(kid, shape.kids[i], below));
  };
  for (const root of roots) {
    visit(root, readShape(root), []);
    if (scanned % 500 < 50) await pause();
  }
  return { candidates, nodes, scanned };
}

/** Replace members by instances of a component, one after the other. A member that fails stays as it is. */
async function replaceAll(members: ReadonlyArray<SceneNode>, main: ComponentNode, fonts: Set<string>, properties: ReadonlyArray<PropertyAt>, result: MakeResult, moved: Map<string, string>): Promise<SceneNode[]> {
  const placed: SceneNode[] = [];
  let detail: Detail | undefined;
  for (let i = 0; i < members.length; i++) {
    const member = members[i];
    const { id, name } = member;
    try {
      if (!detail) {
        await loadFontsIn(main, fonts);
        detail = await readDetail(main, new Map<string, SceneNode>());
      }
      const done = await attachTo(member, main, fonts, properties, detail);
      moved.set(id, done.instance.id);
      placed.push(done.instance);
      result.replaced++;
      result.shifted += done.shifted;
      result.refused += done.refused;
    } catch (err) {
      result.skipped.push({ name, why: (err as Error).message });
    }
    emit('components.progress', { done: i + 1, total: members.length });
  }
  return placed;
}

/** How the layers of a group should follow the size of the component it becomes. */
async function pinsFor(main: GroupNode, members: ReadonlyArray<SceneNode>): Promise<ReturnType<typeof fitPins>> {
  const detail = await readDetail(main, new Map<string, SceneNode>());
  const plans: Array<Alignment<Detail, Detail>> = [];
  for (const member of members) {
    plans.push(align(detail, await readDetail(member, new Map<string, SceneNode>())));
    await pause();
  }
  return fitPins(detail, plans);
}

/** Tie a layer of a component to one of its properties. */
function bind(layer: SceneNode, kind: 'text' | 'toggle', property: string): void {
  layer.componentPropertyReferences = { ...(layer.componentPropertyReferences || {}), [kind === 'text' ? 'characters' : 'visible']: property };
}

export const componentsHandlers = {
  /** Sets of similar layers on the page, inside the selection, or the selection itself. */
  'components.find': async (p: { scope: 'page' | 'selection' }): Promise<FindResult> => {
    if (p.scope === 'selection') {
      const picked = outermost(figma.currentPage.selection).filter((node) => isBox(node) && !insideInstance(node) && !inComponent(node));
      if (picked.length > 1) {
        const shapes = picked.map((node) => readShape(node));
        let main = 0;
        shapes.forEach((shape, i) => {
          if (countLayers(shape) > countLayers(shapes[main])) main = i;
        });
        const members = picked.map((node, i) => row(node, i === main ? 1 : sureness(shapes[main], shapes[i])));
        return { source: 'picked', scanned: picked.length, sets: [{ id: picked[main].id, name: suggestName(picked.map((n) => n.name), 'Component'), layers: countLayers(shapes[main]), members, within: null }] };
      }
    }
    const roots = p.scope === 'page' ? figma.currentPage.children : outermost(figma.currentPage.selection).filter((node) => !insideInstance(node));
    const { candidates, nodes, scanned } = await candidatesIn(roots);
    const sets = findSets(candidates).slice(0, MAX_SETS);
    return {
      source: p.scope,
      scanned,
      sets: sets.map((set) => ({
        id: set.main.id,
        name: suggestName(set.members.map((m) => m.shape.name), 'Component'),
        layers: set.layers,
        within: set.within,
        members: set.members.map((m) => row(nodes.get(m.shape.id) as SceneNode, m.sure)),
      })),
    };
  },

  /** Pictures of layers, small enough for a list. */
  'components.thumbs': async (p: { ids: string[]; size: number }): Promise<Array<{ id: string; bytes: Uint8Array }>> => {
    const out: Array<{ id: string; bytes: Uint8Array }> = [];
    for (const id of p.ids) {
      const node = await scene(id);
      if (!node) continue;
      try {
        out.push({ id, bytes: await node.exportAsync({ format: 'PNG', constraint: { type: node.width >= node.height ? 'WIDTH' : 'HEIGHT', value: p.size } }) });
      } catch (_err) {
        // Nothing visible to export. The row shows an icon.
      }
    }
    return out;
  },

  /** What every member keeps and loses when `main` becomes the component. */
  'components.compare': async (p: { ids: string[]; main: string }): Promise<CompareResult> => {
    const main = await scene(p.main);
    if (!main) throw new Error('That layer no longer exists. Look again.');
    const detail = await readDetail(main, new Map<string, SceneNode>());
    const read: Array<{ node: SceneNode; other: Detail; plan: Alignment<Detail, Detail> }> = [];
    for (const id of p.ids) {
      const node = id === p.main ? main : await scene(id);
      if (!node) continue;
      const other = id === p.main ? detail : await readDetail(node, new Map<string, SceneNode>());
      read.push({ node, other, plan: align(detail, other) });
      await pause();
    }
    const plans = read.filter((r) => r.other !== detail).map((r) => r.plan);
    fitPins(detail, plans);
    const members: CompareResult['members'] = read.map(({ node, other, plan }) => ({ ...row(node, other === detail ? 1 : sureness(detail, other, plan)), ...carry(detail, other, plan) }));
    const proposals = propose(detail, plans);
    const names = propertyNames(proposals);
    return { main: p.main, members, proposals: proposals.map((entry, i) => ({ ...entry, values: entry.values.slice(0, 6), name: names[i] })) };
  },

  /** Make the main layer a component and the other members its instances. One undo step. */
  'components.make': async (p: { main: string; members: string[]; name: string; properties: Array<{ path: number[]; kind: 'text' | 'toggle'; name: string }> }): Promise<MakeResult> => {
    const node = await scene(p.main);
    if (!node) throw new Error('The main layer no longer exists. Look again.');
    if (!isBox(node)) throw new Error('Only a frame or a group can become a component here.');
    if (insideInstance(node) || inComponent(node)) throw new Error('A component cannot be made inside another component or an instance.');
    const members: SceneNode[] = [];
    for (const id of p.members) {
      const member = id === p.main ? null : await scene(id);
      if (member) members.push(member);
    }
    const fonts = new Set<string>();
    try {
      await loadFontsIn(node, fonts);
    } catch (err) {
      throw new Error(`${(err as Error).message}. Replace that font first, or pick another main layer.`);
    }
    const pins = node.type === 'GROUP' ? await pinsFor(node, members) : [];
    const main = figma.createComponentFromNode(node);
    for (const pin of pins) {
      const layer = layerAt(main, pin.path);
      if (layer && 'constraints' in layer) layer.constraints = { horizontal: pin.x, vertical: pin.y };
    }
    if (p.name.trim() !== '') main.name = p.name.trim();
    const result: MakeResult = { component: main.id, replaced: 0, skipped: [], shifted: 0, refused: 0 };
    const properties: PropertyAt[] = [];
    for (const wanted of p.properties) {
      const layer = layerAt(main, wanted.path);
      if (!layer || (wanted.kind === 'text' && layer.type !== 'TEXT')) continue;
      try {
        const property = wanted.kind === 'text' ? main.addComponentProperty(wanted.name, 'TEXT', (layer as TextNode).characters) : main.addComponentProperty(wanted.name, 'BOOLEAN', layer.visible);
        bind(layer, wanted.kind, property);
        properties.push({ path: wanted.path, kind: wanted.kind, property });
      } catch (_err) {
        result.refused++;
      }
    }
    const moved = new Map<string, string>([[p.main, main.id]]);
    await replaceAll(members, main, fonts, properties, result, moved);
    const page = pageOf(main);
    if (page) await relink([page], moved);
    figma.commitUndo();
    if (pageOf(main) === figma.currentPage) {
      figma.currentPage.selection = [main];
      figma.viewport.scrollAndZoomIntoView([main]);
    }
    return result;
  },

  /** Text and visibility that instances changed by hand, which a component property would say better. */
  'components.propsScan': async (p: { scope: 'page' | 'selection' }): Promise<PropertyScan> => {
    const out: PropertyScan = { components: [], unused: 0 };
    const owners = new Map<string, { name: string; mains: ComponentNode[] }>();
    const add = (component: ComponentNode): void => {
      if (component.remote) return;
      const set = component.parent && component.parent.type === 'COMPONENT_SET' ? component.parent : null;
      const owner = set || component;
      if (!owners.has(owner.id)) owners.set(owner.id, { name: owner.name, mains: set ? set.children.filter((c): c is ComponentNode => c.type === 'COMPONENT') : [component] });
    };
    if (p.scope === 'selection') {
      for (const node of figma.currentPage.selection) {
        if (node.type === 'INSTANCE') {
          const main = await node.getMainComponentAsync();
          if (main) add(main);
        } else if (node.type === 'COMPONENT') add(node);
        else if (node.type === 'COMPONENT_SET') for (const c of node.children) if (c.type === 'COMPONENT') add(c);
      }
    } else {
      for (const { nodes } of await nodesOfTypes('page', ['COMPONENT', 'INSTANCE'], 'components.progress')) {
        const seen = new Set<string>();
        for (const node of nodes) {
          if (node.type === 'COMPONENT') add(node);
          else if (!insideInstance(node)) {
            const main = await (node as InstanceNode).getMainComponentAsync();
            if (main && !seen.has(main.id)) {
              seen.add(main.id);
              add(main);
            }
          }
        }
      }
    }

    const entries = Array.from(owners.entries());
    for (let i = 0; i < entries.length; i++) {
      const [id, owner] = entries[i];
      type Seen = PropertyScan['components'][number]['proposals'][number] & { changed: boolean };
      const found: Record<string, Seen> = {};
      let count = 0;
      const used: Array<{ main: ComponentNode; instances: InstanceNode[] }> = [];
      for (const main of owner.mains) {
        const instances = await main.getInstancesAsync();
        count += instances.length;
        used.push({ main, instances });
      }
      for (const { main, instances } of count > 0 ? used : []) {
        const visit = (layer: SceneNode, path: number[], names: string): void => {
          const refs = layer.componentPropertyReferences || {};
          const twins = instances.map((instance) => layerAt(instance, path)).filter((twin): twin is SceneNode => twin !== null && twin.type === layer.type);
          // Variants without a change count as well: the property belongs to the set, so it should work in all of them.
          // They have to agree on what the main component shows, or the property would change it.
          const note = (kind: 'text' | 'toggle', values: string[], shown: number, home: string, changed: boolean) => {
            const key = `${kind} ${names} ${home}`;
            const entry = found[key];
            if (!entry) found[key] = { layer: layer.name, kind, name: '', values, shown, total: twins.length, targets: [{ component: main.id, path }], changed };
            else {
              for (const value of values) if (entry.values.indexOf(value) === -1) entry.values.push(value);
              entry.changed = entry.changed || changed;
              entry.shown += shown;
              entry.total += twins.length;
              entry.targets.push({ component: main.id, path });
            }
          };
          if (path.length > 0 && layer.type === 'TEXT' && !refs.characters) {
            const values = [layer.characters];
            for (const twin of twins) if (values.indexOf((twin as TextNode).characters) === -1) values.push((twin as TextNode).characters);
            note('text', values, twins.length, layer.characters, values.length > 1);
          }
          if (path.length > 0 && !refs.visible) {
            const shown = twins.filter((twin) => twin.visible).length;
            note('toggle', [], shown, String(layer.visible), shown !== (layer.visible ? twins.length : 0));
          }
          if (layer.type !== 'INSTANCE' && 'children' in layer) layer.children.forEach((kid, k) => visit(kid, path.concat(k), `${names}/${kid.name}#${k}`));
        };
        visit(main, [], '');
        await pause();
      }
      if (count === 0) out.unused++;
      const list = Object.keys(found).map((key) => found[key]).filter((entry) => entry.changed);
      if (list.length > 0) {
        const names = propertyNames(list.map((entry) => ({ ...entry, path: entry.targets[0].path })));
        out.components.push({ id, name: owner.name, instances: count, proposals: list.map(({ changed: _changed, ...entry }, k) => ({ ...entry, values: entry.values.slice(0, 6), name: names[k] })) });
      }
      emit('components.progress', { done: i + 1, total: entries.length });
    }
    out.components.sort((a, b) => b.instances - a.instances);
    return out;
  },

  /** Add component properties and keep what every instance shows. */
  'components.addProps': async (p: { items: Array<{ owner: string; kind: 'text' | 'toggle'; name: string; targets: Array<{ component: string; path: number[] }> }> }): Promise<{ added: number; failed: number }> => {
    const done = { added: 0, failed: 0 };
    const fonts = new Set<string>();
    for (const item of p.items) {
      try {
        const owner = await scene(item.owner);
        if (!owner || (owner.type !== 'COMPONENT' && owner.type !== 'COMPONENT_SET')) throw new Error('gone');
        const layers: Array<{ layer: SceneNode; kept: Array<{ instance: InstanceNode; value: string | boolean }> }> = [];
        for (const target of item.targets) {
          const main = await scene(target.component);
          const layer = main && main.type === 'COMPONENT' ? layerAt(main, target.path) : null;
          if (!main || main.type !== 'COMPONENT' || !layer) continue;
          await loadFontsIn(layer, fonts);
          const kept: Array<{ instance: InstanceNode; value: string | boolean }> = [];
          for (const instance of await main.getInstancesAsync()) {
            const twin = layerAt(instance, target.path);
            if (!twin) continue;
            if (item.kind === 'text') await loadFontsIn(twin, fonts);
            kept.push({ instance, value: item.kind === 'text' && twin.type === 'TEXT' ? twin.characters : twin.visible });
          }
          layers.push({ layer, kept });
        }
        if (layers.length === 0) throw new Error('gone');
        const first = layers[0].layer;
        const property = item.kind === 'text' ? owner.addComponentProperty(item.name, 'TEXT', (first as TextNode).characters) : owner.addComponentProperty(item.name, 'BOOLEAN', first.visible);
        for (const { layer, kept } of layers) {
          bind(layer, item.kind, property);
          // Figma turns the old override into the property's value. Where it did not, the value is set here.
          for (const { instance, value } of kept) {
            const now = instance.componentProperties[property];
            if (now && now.value !== value) instance.setProperties({ [property]: value });
          }
        }
        done.added++;
      } catch (_err) {
        done.failed++;
      }
      await pause();
    }
    if (done.added > 0) figma.commitUndo();
    return done;
  },

  /** Components that are not in a set yet. Selected ones are marked. */
  'components.loose': async (): Promise<LooseComponent[]> => {
    const picked = new Set<string>(figma.currentPage.selection.map((node) => node.id));
    const out: LooseComponent[] = [];
    for (const { nodes } of await nodesOfTypes('page', ['COMPONENT'], 'components.progress')) {
      for (const node of nodes) if (!(node.parent && node.parent.type === 'COMPONENT_SET')) out.push({ id: node.id, name: node.name, w: node.width, h: node.height, picked: picked.has(node.id) });
    }
    return out;
  },

  /** Combine components into a set whose variant names carry the property values. */
  'components.combine': async (p: { name: string; properties: string[]; rows: Array<{ id: string; values: string[] }>; grid: boolean }): Promise<{ set: string; variants: number }> => {
    const parts: Array<{ node: ComponentNode; values: string[]; x: number; y: number }> = [];
    for (const wanted of p.rows) {
      const node = await scene(wanted.id);
      if (!node || node.type !== 'COMPONENT' || (node.parent && node.parent.type === 'COMPONENT_SET')) throw new Error('One of the components is gone or already in a set. Look again.');
      const at = node.absoluteTransform;
      parts.push({ node, values: wanted.values, x: at[0][2], y: at[1][2] });
    }
    if (parts.length < 2) throw new Error('Pick at least two components.');
    const home = parts[0].node.parent as (BaseNode & ChildrenMixin) | null;
    if (!home) throw new Error('One of the components is gone. Look again.');
    // An auto layout parent would lay the set out as one of its items, which is what its first component was.
    const index = home.children.indexOf(parts[0].node);
    const left = Math.min(...parts.map((part) => part.x));
    const top = Math.min(...parts.map((part) => part.y));
    const base = 'absoluteTransform' in home ? (home as unknown as SceneNode).absoluteTransform : null;
    // Named first: Figma reads the properties from the names while it combines.
    for (const part of parts) part.node.name = variantName(p.properties, part.values);
    const set = figma.combineAsVariants(parts.map((part) => part.node), home, Math.min(index, home.children.length));
    set.name = p.name.trim() || 'Component';
    const padding = 24;
    let w = 0;
    let h = 0;
    if (p.grid) {
      const grid = variantGrid(parts.map((part) => ({ id: part.node.id, values: part.values, w: part.node.width, h: part.node.height })), 24, padding);
      for (const part of parts) {
        part.node.x = grid.places[part.node.id].x;
        part.node.y = grid.places[part.node.id].y;
      }
      w = grid.w;
      h = grid.h;
    } else {
      for (const part of parts) {
        part.node.x = part.x - left + padding;
        part.node.y = part.y - top + padding;
        w = Math.max(w, part.node.x + part.node.width + padding);
        h = Math.max(h, part.node.y + part.node.height + padding);
      }
    }
    set.resizeWithoutConstraints(w, h);
    if (!('layoutMode' in home && home.layoutMode !== 'NONE')) {
      set.x = left - padding - (base ? base[0][2] : 0);
      set.y = top - padding - (base ? base[1][2] : 0);
    }
    figma.commitUndo();
    if (pageOf(set) === figma.currentPage) {
      figma.currentPage.selection = [set];
      figma.viewport.scrollAndZoomIntoView([set]);
    }
    return { set: set.id, variants: parts.length };
  },

  /** Frames that were instances once, or look and are named like a component. */
  'components.detached': async (p: { scope: Scope }): Promise<DetachedRow[]> => {
    const out: DetachedRow[] = [];
    const shapes = new Map<string, Shape>();
    const shapeOf = (component: ComponentNode): Shape => {
      let shape = shapes.get(component.id);
      if (!shape) {
        shape = readShape(component);
        shapes.set(component.id, shape);
      }
      return shape;
    };
    const pages = await scopePages(p.scope, 'components.progress');
    // Every component on these pages, and every one their instances use, library ones included.
    const byName: Record<string, ComponentNode[]> = {};
    const known = new Map<string, ComponentNode>();
    const learn = (component: ComponentNode): void => {
      if (known.has(component.id)) return;
      known.set(component.id, component);
      known.set(component.key, component);
      const name = baseName(component.parent && component.parent.type === 'COMPONENT_SET' ? component.parent.name : component.name).toLowerCase();
      (byName[name] || (byName[name] = [])).push(component);
    };
    for (const { page } of pages) {
      for (const node of page.findAllWithCriteria({ types: ['COMPONENT', 'INSTANCE'] })) {
        if (node.type === 'COMPONENT') learn(node);
        else {
          const main = await node.getMainComponentAsync();
          if (main) learn(main);
        }
      }
      await pause();
    }
    /** The variant of the same set that is most like the frame. */
    const closest = (shape: Shape, options: ReadonlyArray<ComponentNode>): { component: ComponentNode; sure: number } | null => {
      let best: { component: ComponentNode; sure: number } | null = null;
      for (const component of options) {
        const sure = sureness(shapeOf(component), shape);
        if (!best || sure > best.sure) best = { component, sure };
      }
      return best;
    };
    let seen = 0;
    for (const { page, roots } of pages) {
      const stack = roots.slice().reverse();
      while (stack.length > 0) {
        const node = stack.pop() as SceneNode;
        if (++seen % 500 === 0) await pause();
        if (node.type === 'INSTANCE' || node.type === 'COMPONENT' || node.type === 'COMPONENT_SET' || insideInstanceRoot(node, p.scope)) continue;
        let hit: { component: ComponentNode; sure: number } | null = null;
        let why: DetachedRow['why'] = 'name';
        if (node.type === 'FRAME') {
          const info = node.detachedInfo;
          let origin: ComponentNode | null = null;
          if (info && info.type === 'local') {
            const component = await figma.getNodeByIdAsync(info.componentId);
            if (component && !component.removed && component.type === 'COMPONENT') origin = component;
          } else if (info && info.type === 'library') {
            origin = known.get(info.componentKey) || null;
            if (!origin) {
              try {
                origin = await figma.importComponentByKeyAsync(info.componentKey);
              } catch (_err) {
                // The library is not turned on here. The name may still find a component.
              }
            }
          }
          if (origin) {
            hit = { component: origin, sure: sureness(shapeOf(origin), readShape(node)) };
            why = 'detached';
          } else {
            const options = byName[baseName(node.name).toLowerCase()];
            if (options) {
              hit = closest(readShape(node), options);
              if (hit && hit.sure < 0.6) hit = null;
            }
          }
        }
        if (hit) {
          const plan = carry(await readDetail(hit.component, new Map<string, SceneNode>()), await readDetail(node, new Map<string, SceneNode>()));
          out.push({ id: node.id, name: node.name, path: parentPath(node), page: page.name, component: { id: hit.component.id, name: fullName(hit.component), remote: hit.component.remote }, sure: hit.sure, why, loses: plan.loses.length });
        } else if ('children' in node) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
      }
    }
    // What Figma remembers is a fact, so those come before the ones that only look alike.
    return out.sort((a, b) => (a.why === b.why ? b.sure - a.sure : a.why === 'detached' ? -1 : 1));
  },

  /** Put instances back where frames were detached. */
  'components.attach': async (p: { items: Array<{ id: string; component: string }> }): Promise<MakeResult> => {
    const result: MakeResult = { component: '', replaced: 0, skipped: [], shifted: 0, refused: 0 };
    const fonts = new Set<string>();
    const placed: SceneNode[] = [];
    const moved = new Map<string, string>();
    for (let i = 0; i < p.items.length; i++) {
      const node = await scene(p.items[i].id);
      const main = await scene(p.items[i].component);
      if (!node || !main || main.type !== 'COMPONENT') {
        result.skipped.push({ name: node ? node.name : 'A layer', why: 'it or its component is gone' });
        continue;
      }
      const step: MakeResult = { component: '', replaced: 0, skipped: [], shifted: 0, refused: 0 };
      for (const instance of await replaceAll([node], main, fonts, propertiesOf(main), step, moved)) placed.push(instance);
      result.replaced += step.replaced;
      result.shifted += step.shifted;
      result.refused += step.refused;
      result.skipped = result.skipped.concat(step.skipped);
      emit('components.progress', { done: i + 1, total: p.items.length });
    }
    if (result.replaced > 0) {
      const pages = new Set<PageNode>();
      for (const node of placed) {
        const page = pageOf(node);
        if (page) pages.add(page);
      }
      await relink(Array.from(pages), moved);
      figma.commitUndo();
      const here = placed.filter((node) => pageOf(node) === figma.currentPage);
      if (here.length > 0) figma.currentPage.selection = here;
    }
    return result;
  },

  /** Components with the same name, and the selected instance if it could be the main one. */
  'components.mains': async (p: { scope: 'page' | 'file' }): Promise<MainScan> => {
    const groups: Record<string, Array<{ node: ComponentNode | ComponentSetNode; page: string }>> = {};
    for (const { page, nodes } of await nodesOfTypes(p.scope, ['COMPONENT', 'COMPONENT_SET'], 'components.progress')) {
      for (const node of nodes) {
        if (node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET') continue;
        const key = `${node.type} ${baseName(node.name).toLowerCase()}`;
        (groups[key] || (groups[key] = [])).push({ node: node as ComponentNode | ComponentSetNode, page: page.name });
      }
    }
    const copies: MainScan['copies'] = [];
    for (const key of Object.keys(groups)) {
      const group = groups[key];
      if (group.length < 2) continue;
      const mains: MainRow[] = [];
      for (const { node, page } of group) {
        let instances = 0;
        for (const main of node.type === 'COMPONENT_SET' ? node.children : [node]) if (main.type === 'COMPONENT') instances += (await main.getInstancesAsync()).length;
        mains.push({ id: node.id, name: node.name, page, instances, sure: 1 });
      }
      // The one in use the most is the likeliest to keep.
      mains.sort((a, b) => b.instances - a.instances);
      const lead = group.filter((g) => g.node.id === mains[0].id)[0].node;
      const shape = readShape(lead);
      for (const main of mains) main.sure = main.id === lead.id ? 1 : sureness(shape, readShape(group.filter((g) => g.node.id === main.id)[0].node));
      const alike = mains.filter((main) => main.sure >= 0.5);
      if (alike.length > 1) copies.push({ name: lead.name, set: lead.type === 'COMPONENT_SET', mains: alike });
    }
    let picked: MainScan['picked'] = null;
    const selection = figma.currentPage.selection;
    if (selection.length === 1 && selection[0].type === 'INSTANCE' && !insideInstance(selection[0])) {
      const main = await selection[0].getMainComponentAsync();
      if (main) picked = { id: selection[0].id, name: fullName(main), main: main.id, instances: main.remote ? 0 : (await main.getInstancesAsync()).length, library: main.remote };
    }
    return { copies, picked };
  },

  /** Keep one of several copies of a component: instances of the others switch to it, and the others become instances of it. */
  'components.keep': async (p: { keep: string; others: string[] }): Promise<{ linked: number; replaced: number; left: number; failed: number }> => {
    const done = { linked: 0, replaced: 0, left: 0, failed: 0 };
    const keep = await scene(p.keep);
    if (!keep || (keep.type !== 'COMPONENT' && keep.type !== 'COMPONENT_SET')) throw new Error('That component no longer exists. Look again.');
    const variants = keep.type === 'COMPONENT_SET' ? keep.children.filter((c): c is ComponentNode => c.type === 'COMPONENT') : [keep];
    const fonts = new Set<string>();
    for (const id of p.others) {
      const other = await scene(id);
      if (!other || (other.type !== 'COMPONENT' && other.type !== 'COMPONENT_SET') || other.id === keep.id) continue;
      let clean = true;
      for (const main of other.type === 'COMPONENT_SET' ? other.children : [other]) {
        if (main.type !== 'COMPONENT') continue;
        const next = keep.type === 'COMPONENT' ? keep : variants.filter((v) => v.name === main.name)[0];
        for (const instance of await main.getInstancesAsync()) {
          try {
            if (!next) throw new Error('no such variant');
            instance.swapComponent(next);
            done.linked++;
          } catch (_err) {
            clean = false;
            done.failed++;
          }
        }
        await pause();
      }
      // A set cannot turn into one instance, and a main component that still has instances must stay.
      if (clean && other.type === 'COMPONENT' && keep.type === 'COMPONENT') {
        try {
          const page = pageOf(other);
          const placed = await attachTo(other, keep, fonts, propertiesOf(keep));
          done.replaced++;
          if (page) await relink([page], new Map<string, string>([[id, placed.instance.id]]));
        } catch (_err) {
          done.left++;
        }
      } else done.left++;
    }
    if (done.linked + done.replaced > 0) figma.commitUndo();
    return done;
  },

  /** Make the main component look like one of its instances and sit in its place. Everything stays linked and looks as before. */
  'components.moveMain': async (p: { instance: string }): Promise<{ kept: number; moved: boolean; refused: number }> => {
    const instance = await scene(p.instance);
    const main = instance && instance.type === 'INSTANCE' ? await instance.getMainComponentAsync() : null;
    if (!instance || instance.type !== 'INSTANCE' || !main) throw new Error('Select an instance of a component in this file.');
    if (main.remote) throw new Error('This component lives in a library. Its main component can only change there.');
    const found = (await main.getInstancesAsync()).filter((other) => !other.removed);
    // Nested ones come last: they follow the component they sit in once its own instance is right again.
    const all = found.filter((other) => !insideInstance(other)).concat(found.filter((other) => insideInstance(other)));
    const fonts = new Set<string>();
    await loadFontsIn(main, fonts);
    for (const other of all) await loadFontsIn(other, fonts);
    // A variant belongs in its set, and a component cannot move into another one. Those only take over the look.
    const trade = !(main.parent && main.parent.type === 'COMPONENT_SET') && !inComponent(instance) && !insideInstance(instance) && !insideOf(main, instance) && !!pageOf(main) && !!pageOf(instance);
    const spots = { main: spotOf(main), instance: spotOf(instance) };

    // Detached copies hold on to how everything looks now, because changing the main component changes its instances.
    const frozen: Array<{ to: SceneNode; look: FrameNode }> = [];
    const own = main.createInstance().detachInstance();
    let refused = 0;
    try {
      for (const other of all) {
        frozen.push({ to: other, look: other.clone().detachInstance() });
        if (frozen.length % 50 === 0) await pause();
      }
      const wanted = frozen.filter((f) => f.to.id === instance.id)[0].look;
      refused += await dressTree(main, wanted, !!main.parent && main.parent.type === 'COMPONENT_SET');
      sizeLike(main, wanted);
      for (let i = 0; i < frozen.length; i++) {
        const { to, look } = frozen[i];
        const from = trade && to.id === instance.id ? own : look;
        refused += await dressTree(to, from);
        try {
          sizeLike(to, from);
        } catch (_err) {
          refused++;
        }
        if (i % 20 === 19) {
          emit('components.progress', { done: i + 1, total: frozen.length });
          await pause();
        }
      }
      if (trade) tradePlaces(main, spots.main, instance, spots.instance);
    } finally {
      own.remove();
      for (const { look } of frozen) look.remove();
    }
    figma.commitUndo();
    return { kept: all.length, moved: trade, refused };
  },
};

/** Selected layers inside an instance can only change with their component. */
function insideInstanceRoot(node: SceneNode, scope: Scope): boolean {
  return scope === 'selection' && insideInstance(node);
}

function insideOf(node: BaseNode, holder: BaseNode): boolean {
  for (let p = node.parent; p; p = p.parent) if (p.id === holder.id) return true;
  return false;
}

/** The text and show/hide properties a component already has, with the layers they drive. */
function propertiesOf(main: ComponentNode): PropertyAt[] {
  const out: PropertyAt[] = [];
  const visit = (layer: SceneNode, path: number[]): void => {
    const refs = layer.componentPropertyReferences;
    if (path.length > 0 && refs) {
      if (refs.characters) out.push({ path, kind: 'text', property: refs.characters });
      if (refs.visible) out.push({ path, kind: 'toggle', property: refs.visible });
    }
    if (layer.type !== 'INSTANCE' && 'children' in layer) layer.children.forEach((kid, i) => visit(kid, path.concat(i)));
  };
  visit(main, []);
  return out;
}
