// Sets of frames, sandbox side: find them by rule on any page, and read the links a set has between its frames.
import { pageOf } from '@ofp/sandbox';
import { nameMatches, variantName, type Scope } from '../lib/scope';
import type { Bounds, ExportedFile, LayerInfo, LayerList } from '../lib/types';
import { PLACED, exportLayer, rectOf } from './common.main';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What a rule such as "every frame on this page" counts as a frame. */
const FRAMES: ReadonlyArray<NodeType> = ['FRAME', 'COMPONENT', 'INSTANCE'];

interface Holder {
  id: string;
  name: string;
}

interface Found {
  node: SceneNode;
  /** The section it is in. */
  section: Holder | null;
}

const isFrame = (node: BaseNode) => FRAMES.indexOf(node.type) !== -1;

/** A group that holds nothing but frames is only there to keep them together, so it is opened like a section. */
function isBundle(node: BaseNode): node is GroupNode {
  return node.type === 'GROUP' && node.children.length > 0 && node.children.every((child) => isFrame(child) || isBundle(child));
}

/** Top-level layers, with sections and groups of frames opened up. A hidden section hides what is in it. */
function openUp(nodes: ReadonlyArray<SceneNode>, section: Holder | null, out: Found[]): Found[] {
  for (const node of nodes) {
    if (node.type === 'SECTION') {
      if (node.visible) openUp(node.children, node, out);
    } else if (isBundle(node)) {
      if (node.visible) openUp(node.children, section, out);
    } else {
      out.push({ node, section });
    }
  }
  return out;
}

/** What a frame sits in, looking through groups of frames: a section, a page, another frame. */
function holderOf(node: BaseNode): BaseNode | null {
  let holder = node.parent;
  while (holder && isBundle(holder)) holder = holder.parent;
  return holder;
}

function sectionOf(node: BaseNode): Holder | null {
  let holder = holderOf(node);
  // A variant is in the section its set is in.
  if (holder && holder.type === 'COMPONENT_SET') holder = holderOf(holder);
  return holder && holder.type === 'SECTION' ? holder : null;
}

/** Frames at least this many px wide and high can be pages or screens. Smaller ones are buttons and icons. */
const PAGE_SIDE = 200;

/** A selected frame that only holds pages of one size. Exporting it gives one picture of all of them, rarely what is wanted. */
function holderOfPages(selection: ReadonlyArray<SceneNode>): LayerList['inside'] {
  const node = selection.length === 1 ? selection[0] : null;
  if (!node || (node.type !== 'FRAME' && node.type !== 'GROUP') || isBundle(node)) return undefined;
  const area = node.width * node.height;
  const sizes = new Map<string, { count: number; area: number }>();
  let count = 0;
  for (const child of node.children) {
    if (!isFrame(child) || !child.visible) continue;
    count++;
    if (child.width < PAGE_SIDE || child.height < PAGE_SIDE) continue;
    const key = `${Math.round(child.width)}x${Math.round(child.height)}`;
    const size = sizes.get(key) || { count: 0, area: 0 };
    sizes.set(key, { count: size.count + 1, area: size.area + child.width * child.height });
  }
  const pages = Array.from(sizes.values()).some((size) => size.count > 1 && size.area > area * 0.4);
  return pages ? { id: node.id, name: node.name, count } : undefined;
}

/** The name a layer is listed by. A variant is called after its set too. */
const nameOf = (node: BaseNode): string => (node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET' ? variantName(node.parent.name, node.name) : node.name);

function describe(found: Found, bounds: Bounds, pageAt: number, page: string): LayerInfo | null {
  const { node } = found;
  if (!('exportAsync' in node) || !node.visible) return null;
  const rect = rectOf(node, bounds);
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
  const layer: LayerInfo = { id: node.id, name: nameOf(node), width: round2(rect.width), height: round2(rect.height), x: round2(rect.x), y: round2(rect.y), page, pageAt, section: '' };
  if (found.section) {
    layer.section = found.section.name;
    layer.sectionId = found.section.id;
  }
  return layer;
}

export async function framesIn(scope: Scope, bounds: Bounds, variants: boolean): Promise<LayerList> {
  const pages = figma.root.children;
  const layers: LayerInfo[] = [];
  let skipped = 0;
  const missing: string[] = [];
  /** Each variant is a picture of its own. The set around them is only a board. */
  const spread = (list: ReadonlyArray<Found>): Found[] => {
    const out: Found[] = [];
    for (const found of list) {
      if (variants && found.node.type === 'COMPONENT_SET' && found.node.visible) for (const node of found.node.children) out.push({ node, section: found.section });
      else out.push(found);
    }
    return out;
  };
  const add = (list: ReadonlyArray<Found>, page: PageNode) => {
    for (const found of spread(list)) {
      const layer = describe(found, bounds, pages.indexOf(page), page.name);
      if (layer) layers.push(layer);
      else skipped++;
    }
  };
  const ruled: Array<{ page: PageNode; list: Found[] }> = [];
  const byRule = (list: Found[], match: string, page: PageNode) => {
    ruled.push({ page, list: spread(list).filter((f) => isFrame(f.node) && f.node.visible && nameMatches(nameOf(f.node), match)) });
  };

  if (scope.kind === 'selection') {
    const selected = figma.currentPage.selection;
    for (const node of selected) {
      // Batch export takes a group as the one picture it is. One file wants the frames in it.
      if (node.type === 'SECTION' || (!variants && isBundle(node))) add(openUp([node], sectionOf(node), []), figma.currentPage);
      else add([{ node, section: sectionOf(node) }], figma.currentPage);
    }
  } else if (scope.kind === 'picked') {
    for (const id of scope.ids) {
      const node = await figma.getNodeByIdAsync(id);
      const page = node && !node.removed ? pageOf(node) : null;
      if (!node || !page || node.type === 'PAGE' || node.type === 'DOCUMENT') {
        missing.push(id);
        continue;
      }
      await page.loadAsync();
      add([{ node: node as SceneNode, section: sectionOf(node) }], page);
    }
  } else if (scope.kind === 'page') {
    // No id means the page that is open.
    const page = scope.id === '' ? figma.currentPage : pages.find((p) => p.id === scope.id);
    if (!page) throw new Error(`The page "${scope.name}" is no longer in this file.`);
    await page.loadAsync();
    byRule(openUp(page.children, null, []), scope.match, page);
  } else if (scope.kind === 'section') {
    const node = await figma.getNodeByIdAsync(scope.id);
    const page = node && !node.removed ? pageOf(node) : null;
    if (!node || !page || node.type === 'PAGE' || node.type === 'DOCUMENT' || !('children' in node)) throw new Error(`"${scope.name}" is no longer in this file.`);
    await page.loadAsync();
    byRule(openUp(node.children as ReadonlyArray<SceneNode>, node, []), scope.match, page);
  } else {
    for (const page of pages) {
      await page.loadAsync();
      byRule(openUp(page.children, null, []), scope.match, page);
    }
  }
  // Placed shots and sizes are pictures of other frames. A rule only takes them when they are all it finds.
  const isPlaced = (f: Found) => f.node.getPluginData(PLACED) !== '';
  const others = ruled.some(({ list }) => list.some((f) => !isPlaced(f)));
  let placed = 0;
  for (const { page, list } of ruled) {
    const taken = others ? list.filter((f) => !isPlaced(f)) : list;
    placed += list.length - taken.length;
    add(taken, page);
  }
  const inside = scope.kind === 'selection' ? holderOfPages(figma.currentPage.selection) : undefined;
  return { layers, skipped, missing, inside, placed, p3: figma.root.documentColorProfile === 'DISPLAY_P3', at: { id: figma.currentPage.id, name: figma.currentPage.name } };
}

export interface ScopeChoice {
  scope: Scope;
  /** How many frames the rule finds now. */
  count: number;
}

/** The rules that would find these layers again, narrowest first. */
async function choicesFor(ids: ReadonlyArray<string>, variants: boolean): Promise<ScopeChoice[]> {
  const out: ScopeChoice[] = [{ scope: { kind: 'picked', ids: ids.slice() }, count: ids.length }];
  const holders = new Map<string, BaseNode>();
  const pages = new Map<string, PageNode>();
  for (const id of ids) {
    const node = await figma.getNodeByIdAsync(id);
    const page = node && pageOf(node);
    const holder = node && holderOf(node);
    if (!page || !holder) continue;
    pages.set(page.id, page);
    holders.set(holder.id, holder);
  }
  // A rule is only offered when it finds every one of these layers. Loose text, for example, is on the page but is no frame.
  const offer = async (scope: Scope) => {
    const { layers } = await framesIn(scope, 'box', variants);
    const found = new Set(layers.map((layer) => layer.id));
    if (ids.every((id) => found.has(id))) out.push({ scope, count: layers.length });
  };
  if (holders.size === 1) {
    const holder = Array.from(holders.values())[0];
    if (holder.type !== 'PAGE') await offer({ kind: 'section', id: holder.id, name: holder.name, match: '' });
  }
  if (pages.size === 1) {
    const page = Array.from(pages.values())[0];
    await offer({ kind: 'page', id: page.id, name: page.name, match: '' });
  }
  return out;
}

export interface FrameLink {
  /** Click area in px from the frame's top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** An address, or the id of the frame of the set it leads to. */
  url?: string;
  frame?: string;
}

export interface FrameLinks {
  /** Links from words to other layers, in reading order: the target's name and the frame of the set it is in. */
  jumps: Array<{ name: string; frame: string | null }>;
  /** Prototype clicks on whole layers. */
  hotspots: FrameLink[];
}

/** The frame of the set a layer sits in, or null. */
function frameOfSet(node: BaseNode | null, ids: ReadonlyArray<string>): string | null {
  for (let n = node; n; n = n.parent) if (ids.indexOf(n.id) !== -1) return n.id;
  return null;
}

const CLICKS = ['ON_CLICK', 'ON_PRESS', 'MOUSE_DOWN', 'MOUSE_UP'];

async function linksOf(id: string, ids: ReadonlyArray<string>): Promise<FrameLinks> {
  const out: FrameLinks = { jumps: [], hotspots: [] };
  const frame = await figma.getNodeByIdAsync(id);
  if (!frame || frame.type === 'PAGE' || frame.type === 'DOCUMENT') return out;
  const base = rectOf(frame as SceneNode, 'box');
  if (!base) return out;

  const visit = async (node: SceneNode): Promise<void> => {
    if (!node.visible) return;
    if (node.type === 'TEXT') {
      for (const part of node.getStyledTextSegments(['hyperlink'])) {
        if (!part.hyperlink || part.hyperlink.type !== 'NODE') continue;
        const target = await figma.getNodeByIdAsync(part.hyperlink.value);
        out.jumps.push({ name: target ? target.name : '', frame: frameOfSet(target, ids) });
      }
    }
    const rect = rectOf(node, 'box');
    if (rect && 'reactions' in node) {
      for (const reaction of node.reactions) {
        if (!reaction.trigger || CLICKS.indexOf(reaction.trigger.type) === -1) continue;
        const actions: ReadonlyArray<Action> = reaction.actions || (reaction.action ? [reaction.action] : []);
        const area = { x: round2(rect.x - base.x), y: round2(rect.y - base.y), width: round2(rect.width), height: round2(rect.height) };
        for (const action of actions) {
          if (action.type === 'URL') {
            out.hotspots.push(Object.assign({ url: action.url }, area));
            break;
          }
          if (action.type === 'NODE' && action.destinationId && String(action.navigation) === 'NAVIGATE') {
            const target = frameOfSet(await figma.getNodeByIdAsync(action.destinationId), ids);
            if (target) out.hotspots.push(Object.assign({ frame: target }, area));
            break;
          }
        }
      }
    }
    if ('children' in node) for (const child of node.children) await visit(child);
  };
  await visit(frame as SceneNode);
  return out;
}

export const framesHandlers = {
  /** The layers a rule covers now, on any page. `variants` opens component sets into their variants. */
  'frames.list': (p: { scope: Scope; bounds: Bounds; variants?: boolean }): Promise<LayerList> => framesIn(p.scope, p.bounds, p.variants === true),
  /** One frame at its own box, so a shadow on a frame does not grow its page. */
  'frames.export': (p: { id: string; format: 'PDF' | 'PNG'; scale: number }): Promise<ExportedFile> => exportLayer({ id: p.id, format: p.format, scale: p.scale, bounds: 'box' }),
  /** The rules that would find these layers again. `variants` as in frames.list. */
  'frames.choices': (p: { ids: string[]; variants?: boolean }): Promise<ScopeChoice[]> => choicesFor(p.ids, p.variants === true),
  /** The links of one frame. `ids` are all frames of the set, the only ones a link can lead to. */
  'frames.links': (p: { id: string; ids: string[] }): Promise<FrameLinks> => linksOf(p.id, p.ids),
};
