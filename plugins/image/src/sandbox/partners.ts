// Layers that a tool adds for another layer, a noise cover or a long shadow, and swaps for a new one later. Both sides keep
// a note, so the right one is found again after either was moved, and a copied pair stays a pair of its own.
// Also here: the order to work in when a component and its instances are selected together.
import { anchorFor, layerLists, sceneNodeOrNull } from './pixels';

/** On the added layer. `self` tells a copy from the layer that was marked. Empty in files from before copies were told apart. */
interface Mark {
  for: string;
  self: string;
}

/** On the layer it was added for. */
interface Home {
  self: string;
  layer: string;
}

function readPair<K extends string>(node: SceneNode, key: string, field: K): Record<K | 'self', string> | null {
  const raw = node.getPluginData(key);
  if (!raw) return null;
  if (raw.charAt(0) !== '{') return { [field]: raw, self: '' } as Record<K | 'self', string>;
  try {
    const pair = JSON.parse(raw) as Partial<Record<K | 'self', string>> | null;
    return pair && typeof pair[field] === 'string' && typeof pair.self === 'string' ? (pair as Record<K | 'self', string>) : null;
  } catch (_e) {
    return null;
  }
}

/** Part of an instance's contents: it comes from the main component and cannot be moved or removed. */
export const isInherited = (node: SceneNode): boolean => node.id.charAt(0) === 'I';

const originId = (node: SceneNode) => node.id.slice(node.id.lastIndexOf(';') + 1);

/** The layers a layer takes its look from: an instance's main component, and for a layer inside one the same layer in the main. */
async function leadersOf(node: SceneNode): Promise<string[]> {
  const ids: string[] = [];
  if (isInherited(node)) {
    const parts = node.id.slice(1).split(';');
    for (let i = 1; i < parts.length; i++) ids.push(i === parts.length - 1 ? parts[i] : `I${parts.slice(i).join(';')}`);
  }
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync();
    if (main) ids.push(main.id);
  }
  return ids;
}

export interface Ordered<T extends SceneNode> {
  node: T;
  /** The selected layers it takes its look from, nearest first. */
  leaders: SceneNode[];
}

/**
 * The same layers, main components before their instances. A change to a component shows in its instances at once, so
 * an instance that comes later can be checked against its leader: what it already shows must not be added a second time.
 */
export async function leadersFirst<T extends SceneNode>(nodes: ReadonlyArray<T>): Promise<Array<Ordered<T>>> {
  const byId = new Map<string, SceneNode>();
  for (const node of nodes) byId.set(node.id, node);
  const out: Array<Ordered<T>> = [];
  for (const node of nodes) {
    const leaders: SceneNode[] = [];
    if (node.type === 'INSTANCE' || isInherited(node)) {
      for (const id of await leadersOf(node)) {
        const leader = byId.get(id);
        if (leader) leaders.push(leader);
      }
    }
    out.push({ node, leaders });
  }
  // A leader never has as many leaders as those that follow it.
  return out.sort((a, b) => a.leaders.length - b.leaders.length);
}

/** Whether two layers have the very same fills. */
export const sameFills = (a: SceneNode, b: SceneNode): boolean => 'fills' in a && 'fills' in b && a.fills !== figma.mixed && b.fills !== figma.mixed && JSON.stringify(a.fills) === JSON.stringify(b.fills);

export interface Found {
  /** Layers this tool added for the layer. They can be removed. */
  own: SceneNode[];
  /** Layers it shows because its main component has them. They can only be hidden. */
  inherited: SceneNode[];
}

/** Finds and keeps track of the layers added under one plugin data key, during one action. */
export function partners(key: string) {
  const homeKey = `${key}-home`;
  const lists = layerLists();
  const known = new Map<string, Array<{ layer: SceneNode; mark: Mark }>>();
  const made = new Set<string>();
  const markOf = (layer: SceneNode): Mark | null => readPair(layer, key, 'for');
  const homeOf = (owner: SceneNode): Home | null => readPair(owner, homeKey, 'layer');

  const markedIn = (parent: BaseNode & ChildrenMixin) => {
    let list = known.get(parent.id);
    if (!list) {
      list = [];
      for (const layer of lists.of(parent)) {
        const mark = markOf(layer);
        if (mark) list.push({ layer, mark });
      }
      if (parent.type !== 'INSTANCE' && parent.id.charAt(0) !== 'I') known.set(parent.id, list);
    }
    return list.filter((m) => !m.layer.removed);
  };

  const nearest = (owner: SceneNode, layers: SceneNode[]): SceneNode[] => {
    if (layers.length < 2) return layers;
    const order = owner.parent && 'children' in owner.parent ? lists.of(owner.parent) : [];
    const at = order.indexOf(owner);
    const away = (layer: SceneNode) => {
      const i = order.indexOf(layer);
      return i === -1 ? Infinity : Math.abs(i - at);
    };
    return [layers.reduce((best, layer) => (away(layer) < away(best) ? layer : best))];
  };

  return {
    /** For placing new layers during the same action. */
    lists,

    /** What was added for `owner`. With `inside`, its own children are searched as well. */
    async find(owner: SceneNode, inside: boolean): Promise<Found> {
      const home = homeOf(owner);
      const around: Array<{ layer: SceneNode; mark: Mark }> = [];
      if (inside && 'children' in owner) around.push(...markedIn(owner));
      const top = anchorFor(owner, 'over');
      for (let node = owner; ; node = node.parent as SceneNode) {
        if (node.parent && 'children' in node.parent) around.push(...markedIn(node.parent));
        if (node === top) break;
      }

      let own: SceneNode[] = [];
      if (home && home.self === owner.id) {
        const layer = await sceneNodeOrNull(home.layer);
        const mark = layer && markOf(layer);
        if (layer && mark && mark.for === owner.id && mark.self === layer.id) own = [layer];
      }
      if (own.length === 0) {
        const mine = around.filter(({ layer, mark }) => !isInherited(layer) && mark.for === owner.id && (mark.self === '' || mark.self === layer.id));
        // A copy still carries the notes of the layer it was copied from, and so does the shadow or cover copied with it.
        const copied = home && home.self !== owner.id ? around.filter(({ layer, mark }) => !isInherited(layer) && mark.self !== '' && mark.self !== layer.id && mark.for === home.self) : [];
        own = nearest(owner, (mine.length > 0 ? mine : copied).map((m) => m.layer));
      }

      let inherited: SceneNode[] = [];
      if (owner.type === 'INSTANCE' || isInherited(owner)) {
        const from = await leadersOf(owner);
        inherited = around.filter(({ layer, mark }) => isInherited(layer) && layer.visible && from.indexOf(mark.for) !== -1).map((m) => m.layer);
      }
      return { own, inherited };
    },

    /** Whether one of these arrived through a main component that was changed in this same action. */
    arrived: (layers: SceneNode[]): boolean => layers.some((layer) => made.has(originId(layer))),

    /** Take the earlier ones away. */
    clear(layers: SceneNode[]): void {
      for (const layer of layers) {
        if (isInherited(layer)) layer.visible = false;
        else lists.remove(layer);
      }
    },

    /** Note on both that `layer` was added for `owner`. */
    join(owner: SceneNode, layer: SceneNode): void {
      made.add(layer.id);
      layer.setPluginData(key, JSON.stringify({ for: owner.id, self: layer.id }));
      owner.setPluginData(homeKey, JSON.stringify({ self: owner.id, layer: layer.id }));
    },

    /** The selected layers, with every shadow or cover among them swapped for the layer it was added for. */
    async owners(selection: ReadonlyArray<SceneNode>): Promise<{ nodes: SceneNode[]; lost: number }> {
      const nodes: SceneNode[] = [];
      const has = new Set<string>();
      let lost = 0;
      for (const node of selection) {
        const mark = markOf(node);
        let owner: SceneNode | null = node;
        if (mark) {
          if (mark.self === '' || mark.self === node.id) owner = await sceneNodeOrNull(mark.for);
          else {
            const parent = node.parent as (BaseNode & ChildrenMixin) | null;
            const near = parent ? (parent.type === 'PAGE' ? [] : [parent as BaseNode as SceneNode]).concat(parent.children as SceneNode[]) : [];
            const copies = near.filter((n) => {
              const home = homeOf(n);
              return home !== null && home.self === mark.for && home.self !== n.id;
            });
            owner = nearest(node, copies)[0] || null;
          }
          if (!owner) lost++;
        }
        if (!owner || has.has(owner.id)) continue;
        has.add(owner.id);
        nodes.push(owner);
      }
      return { nodes, lost };
    },
  };
}
