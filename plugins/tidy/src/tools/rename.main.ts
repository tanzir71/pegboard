// Rename, sandbox side: reports what can be renamed and applies the names the panel worked out.
import { rgbToHex, type RGB } from '@ofp/shared';
import { emit, firstSolid, insideInstance, pause } from '@ofp/sandbox';
import { comparePanelPaths } from '../lib/order';
import { renameSteps, type ContentNeeds, type RenameLayer, type RenameSubject } from '../lib/rename';
import { absBox, instanceLookup, nodesOfTypes, outermost, type Scope } from '../sandbox';

export interface RenameQuery {
  subject: RenameSubject;
  /** Components and properties only: where to look. */
  scope?: Scope;
  /** Layers only: also everything inside the selected layers. */
  deep?: boolean;
  /** What a pattern needs from inside the layers. */
  needs?: ContentNeeds;
}

export interface RenameRead {
  layers: RenameLayer[];
  /** Layers that sit inside an instance. They are left out. */
  insideInstance: number;
}

export interface RenameDone {
  renamed: number;
  /** Layers that were deleted between the preview and the click. */
  gone: number;
  /** Layers that ended up inside an instance, or that Figma refused to rename. */
  skipped: number;
}

/** Child indexes from the page down to the node. Sibling lookups are cached per parent. */
function panelPath(node: SceneNode, cache: Map<string, Map<string, number>>): number[] {
  const path: number[] = [];
  let n: BaseNode = node;
  while (n.parent && n.type !== 'PAGE') {
    const parent: BaseNode & ChildrenMixin = n.parent;
    let index = cache.get(parent.id);
    if (!index) {
      index = new Map<string, number>();
      const kids = parent.children;
      for (let i = 0; i < kids.length; i++) index.set(kids[i].id, i);
      cache.set(parent.id, index);
    }
    path.unshift(index.get(n.id) || 0);
    n = parent;
  }
  return path;
}

const LOOK_LIMIT = 400;

/** The first text with something in it, top left first in the layer order. Gives up in very large layers. */
function firstText(node: SceneNode): string {
  const stack: SceneNode[] = [node];
  let looked = 0;
  while (stack.length > 0 && looked++ < LOOK_LIMIT) {
    const n = stack.pop() as SceneNode;
    if (n.type === 'TEXT' && /\S/.test(n.characters)) return n.characters.slice(0, 200);
    if ('children' in n) for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
  }
  return '';
}

async function readContent(node: SceneNode, layer: RenameLayer, needs: ContentNeeds): Promise<void> {
  if (needs.text) layer.text = firstText(node);
  if (needs.main && node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync();
    if (main) layer.main = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent.name : main.name;
  }
  if (needs.color && 'fills' in node) {
    const solid = firstSolid(node.fills);
    if (solid) layer.color = rgbToHex({ r: solid.r, g: solid.g, b: solid.b });
  }
}

function layerOf(node: SceneNode): RenameLayer {
  const box = absBox(node);
  return { id: node.id, name: node.name, type: node.type, w: node.width, h: node.height, parent: node.parent ? node.parent.name : '', x: box.x, y: box.y, z: 0, group: node.parent ? node.parent.id : '' };
}

async function readNodes(nodes: ReadonlyArray<SceneNode>, needs?: ContentNeeds): Promise<RenameRead> {
  const cache = new Map<string, Map<string, number>>();
  const instanceOf = instanceLookup();
  const found: Array<{ layer: RenameLayer; path: number[] }> = [];
  let inside = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (instanceOf(node)) {
      inside++;
      continue;
    }
    const layer = layerOf(node);
    if (needs) await readContent(node, layer, needs);
    found.push({ layer, path: panelPath(node, cache) });
    if (i % 500 === 499) await pause();
  }
  found.sort((a, b) => comparePanelPaths(a.path, b.path));
  found.forEach((entry, rank) => {
    entry.layer.z = rank;
  });
  return { layers: found.map((entry) => entry.layer), insideInstance: inside };
}

/** The selected layers and everything inside them. Instances are listed but never opened, variants opened but not listed. */
async function selectedDeep(): Promise<SceneNode[]> {
  const out: SceneNode[] = [];
  const stack: SceneNode[] = outermost(figma.currentPage.selection).reverse();
  while (stack.length > 0) {
    const node = stack.pop() as SceneNode;
    // The names of variants inside a set are their property values, which have a list of their own.
    if (!(node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET')) out.push(node);
    if (node.type !== 'INSTANCE' && 'children' in node) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    if (out.length % 500 === 0) await pause();
  }
  return out;
}

/** A row for something that has a place in a list but none on the canvas. */
const listed = (id: string, name: string, type: string, parent: string, z: number, more: Partial<RenameLayer> = {}): RenameLayer => ({ id, name, type, w: 0, h: 0, parent, x: 0, y: 0, z, ...more });

const css = (c: RGB): string => rgbToHex({ r: c.r, g: c.g, b: c.b });

async function componentNodes(scope: Scope): Promise<Array<ComponentNode | ComponentSetNode>> {
  const out: Array<ComponentNode | ComponentSetNode> = [];
  for (const { nodes } of await nodesOfTypes(scope, ['COMPONENT', 'COMPONENT_SET'], 'rename.progress')) {
    // A variant's name is its property values. Those are renamed as properties.
    for (const node of nodes) if (!(node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET')) out.push(node);
  }
  return out;
}

const PROPERTY_TYPES: Record<string, string> = { VARIANT: 'VARIANT_PROPERTY', TEXT: 'TEXT_PROPERTY', BOOLEAN: 'SHOW/HIDE_PROPERTY', INSTANCE_SWAP: 'SWAP_PROPERTY', SLOT: 'SLOT_PROPERTY' };

/** The part of a property name a person sees: "Label#12:3" is "Label". */
const visibleName = (name: string): string => name.replace(/#[^#]*$/, '');

async function readProperties(scope: Scope): Promise<RenameLayer[]> {
  const out: RenameLayer[] = [];
  for (const node of await componentNodes(scope)) {
    let definitions: ComponentPropertyDefinitions;
    try {
      definitions = node.componentPropertyDefinitions;
    } catch (_err) {
      // A set with conflicting variants has none to offer.
      continue;
    }
    for (const name of Object.keys(definitions)) {
      const def = definitions[name];
      const variant = def.type === 'VARIANT';
      out.push(listed(JSON.stringify([node.id, 'name', name]), variant ? name : visibleName(name), PROPERTY_TYPES[def.type] || 'PROPERTY', node.name, out.length, { group: `${node.id}/names`, rule: variant ? 'variant' : undefined }));
      for (const value of (variant && def.variantOptions) || []) {
        out.push(listed(JSON.stringify([node.id, 'value', name, value]), value, 'VARIANT_VALUE', `${node.name}, ${name}`, out.length, { group: `${node.id}/${name}`, rule: 'variant' }));
      }
    }
    if (out.length % 200 > 190) await pause();
  }
  return out;
}

async function readStyles(): Promise<RenameLayer[]> {
  const out: RenameLayer[] = [];
  const folder = (name: string) => (name.indexOf('/') === -1 ? '' : name.slice(0, name.lastIndexOf('/')).replace(/\s+$/, ''));
  const add = (style: BaseStyle, type: string, swatch?: string) => out.push(listed(style.id, style.name, type, folder(style.name), out.length, { group: type, swatch }));
  for (const style of await figma.getLocalPaintStylesAsync()) {
    const solid = firstSolid(style.paints);
    add(style, 'COLOUR_STYLE', solid ? css(solid) : undefined);
  }
  for (const style of await figma.getLocalTextStylesAsync()) add(style, 'TEXT_STYLE');
  for (const style of await figma.getLocalEffectStylesAsync()) add(style, 'EFFECT_STYLE');
  for (const style of await figma.getLocalGridStylesAsync()) add(style, 'GRID_STYLE');
  return out;
}

const VARIABLE_TYPES: Record<string, string> = { COLOR: 'COLOUR_VARIABLE', FLOAT: 'NUMBER_VARIABLE', STRING: 'TEXT_VARIABLE', BOOLEAN: 'BOOLEAN_VARIABLE' };

async function readVariables(): Promise<RenameLayer[]> {
  const out: RenameLayer[] = [];
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const byId: Record<string, VariableCollection> = {};
  for (const collection of collections) byId[collection.id] = collection;
  for (const variable of await figma.variables.getLocalVariablesAsync()) {
    const collection = byId[variable.variableCollectionId];
    const value = collection ? variable.valuesByMode[collection.defaultModeId] : undefined;
    const color = value !== null && typeof value === 'object' && 'r' in value ? css(value) : undefined;
    out.push(listed(variable.id, variable.name, VARIABLE_TYPES[variable.resolvedType] || 'VARIABLE', collection ? collection.name : '', out.length, { group: variable.variableCollectionId, rule: 'variable', swatch: color }));
  }
  return out;
}

/** Only dashes, stars or spaces: Figma draws such a page as a line between the others. */
const isDivider = (name: string): boolean => /^[\s\-–—*•_]*$/.test(name);

type Item = { id: string; name: string };

/** Rename through `rename`, stepping aside where two names cross, and count what happened. */
async function renameAll(items: ReadonlyArray<{ id: string; from: string; to: string; group?: string }>, done: RenameDone, rename: (id: string, name: string) => void): Promise<void> {
  const steps = renameSteps(items);
  const refused = new Set<string>();
  const original: Record<string, string> = {};
  for (const item of items) original[item.id] = item.from;
  for (let i = 0; i < steps.length; i++) {
    const { id, name } = steps[i];
    if (refused.has(id)) continue;
    try {
      rename(id, name);
    } catch (_err) {
      refused.add(id);
      try {
        // It may be waiting under a borrowed name. Give it its own back.
        rename(id, original[id]);
      } catch (_again) {
        // Still under its old name, which is what was wanted.
      }
    }
    if (i % 200 === 199) {
      emit('rename.progress', { done: i + 1, total: steps.length });
      await pause();
    }
  }
  done.skipped += refused.size;
  done.renamed += items.length - refused.size;
}

async function applyProperties(items: ReadonlyArray<Item>, done: RenameDone): Promise<void> {
  const byNode: Record<string, { names: Array<{ id: string; from: string; to: string }>; values: Record<string, Record<string, string>>; count: number }> = {};
  for (const item of items) {
    const [nodeId, kind, name, value] = JSON.parse(item.id) as string[];
    const entry = byNode[nodeId] || (byNode[nodeId] = { names: [], values: {}, count: 0 });
    entry.count++;
    if (kind === 'name') entry.names.push({ id: name, from: visibleName(name), to: item.name });
    else (entry.values[name] || (entry.values[name] = {}))[value] = item.name;
  }
  for (const nodeId of Object.keys(byNode)) {
    const entry = byNode[nodeId];
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!node || node.removed || (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET')) {
      done.gone += entry.count;
      continue;
    }
    // Values first: they are found by the property's old name.
    const properties = Object.keys(entry.values);
    if (properties.length > 0 && node.type === 'COMPONENT_SET') {
      const count = properties.reduce((n, p) => n + Object.keys(entry.values[p]).length, 0);
      try {
        for (const child of node.children) {
          const now = child.type === 'COMPONENT' ? child.variantProperties : null;
          if (!now) continue;
          const next = Object.keys(now)
            .map((p) => `${p}=${(entry.values[p] && entry.values[p][now[p]]) || now[p]}`)
            .join(', ');
          if (next !== child.name) child.name = next;
        }
        done.renamed += count;
      } catch (_err) {
        done.skipped += count;
      }
    }
    // Figma hands back the full name after each rename, and that is what the next one has to use.
    const current: Record<string, string> = {};
    await renameAll(entry.names, done, (id, name) => {
      current[id] = node.editComponentProperty(current[id] || id, { name });
    });
  }
}

export const renameHandlers = {
  /** What can be renamed, with what the name tokens need. Without a query: the selected layers. */
  'rename.read': async (p?: RenameQuery): Promise<RenameRead> => {
    const subject = p ? p.subject : 'layers';
    const scope: Scope = (p && p.scope) || 'page';
    if (subject === 'components') return readNodes(await componentNodes(scope), p && p.needs);
    if (subject === 'properties') return { layers: await readProperties(scope), insideInstance: 0 };
    if (subject === 'styles') return { layers: await readStyles(), insideInstance: 0 };
    if (subject === 'variables') return { layers: await readVariables(), insideInstance: 0 };
    if (subject === 'pages') return { layers: figma.root.children.filter((page) => !isDivider(page.name)).map((page, i) => listed(page.id, page.name, 'PAGE', figma.root.name, i, { group: 'pages' })), insideInstance: 0 };
    return readNodes(p && p.deep ? await selectedDeep() : figma.currentPage.selection, p && p.needs);
  },

  /** Set the names from the preview. Only what has a different name is touched. */
  'rename.apply': async (p: { items: Item[]; subject?: RenameSubject }): Promise<RenameDone> => {
    const done: RenameDone = { renamed: 0, gone: 0, skipped: 0 };
    const total = p.items.length;
    if (p.subject === 'properties') {
      await applyProperties(p.items, done);
    } else if (p.subject === 'variables') {
      const variables: Record<string, Variable> = {};
      const work: Array<{ id: string; from: string; to: string; group: string }> = [];
      for (const item of p.items) {
        const variable = await figma.variables.getVariableByIdAsync(item.id);
        if (!variable) {
          done.gone++;
        } else if (item.name !== '' && variable.name !== item.name) {
          variables[item.id] = variable;
          work.push({ id: item.id, from: variable.name, to: item.name, group: variable.variableCollectionId });
        }
      }
      await renameAll(work, done, (id, name) => {
        variables[id].name = name;
      });
    } else {
      for (let i = 0; i < total; i++) {
        const item = p.items[i];
        const thing = p.subject === 'styles' ? await figma.getStyleByIdAsync(item.id) : await figma.getNodeByIdAsync(item.id);
        const isPage = !!thing && thing.type === 'PAGE';
        if (!thing || ('removed' in thing && thing.removed) || thing.type === 'DOCUMENT' || isPage !== (p.subject === 'pages')) {
          done.gone++;
        } else if (item.name === '' || (p.subject !== 'styles' && !isPage && insideInstance(thing as SceneNode))) {
          done.skipped++;
        } else if (thing.name !== item.name) {
          try {
            thing.name = item.name;
            done.renamed++;
          } catch (_err) {
            done.skipped++;
          }
        }
        if (i % 200 === 199) {
          emit('rename.progress', { done: i + 1, total });
          await pause();
        }
      }
    }
    if (done.renamed > 0) figma.commitUndo();
    return done;
  },
};
