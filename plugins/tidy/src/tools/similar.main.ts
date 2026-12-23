// Select similar, sandbox side: reads what can be compared on a layer and scans a scope for layers that agree.
import { emit, isVisible, nodePath, pageOf, pause } from '@ofp/sandbox';
import { availableTraits, byCost, describeTrait, effectKeys, paintSigs, sameTrait, swatchOf, type TraitKey, type TraitNames, type Traits } from '../lib/similar';
import { scopePages, selectAcross, topLevelOf } from '../sandbox';

export type SimilarScope = 'page' | 'frame' | 'file';

export interface SimilarRow {
  key: TraitKey;
  /** The reference layer's value, as text. */
  value: string;
  /** A CSS colour when the value is one solid colour. */
  swatch: string | null;
}

export interface SimilarRef {
  id: string;
  name: string;
  type: string;
  path: string;
  /** The properties this layer has, with its values. */
  rows: SimilarRow[];
  /** Properties the layer has several values of at once, so they cannot be matched. */
  mixed: TraitKey[];
  /** Name of the top-level frame around the layer, or null when the layer is top-level itself. */
  frame: string | null;
}

export interface SimilarQuery {
  refId: string;
  keys: TraitKey[];
  scope: SimilarScope;
  /** Colour tolerance in percent, 0 to 100. */
  tolerance: number;
  /** How many pixels sizes, stroke weights, radii and font sizes may differ. */
  spread: number;
  /** Also match layers that are hidden or sit inside a hidden layer. */
  hidden: boolean;
}

export interface SimilarCount {
  count: number;
  scanned: number;
  pages: number;
  /** True when a newer scan started before this one finished. Its numbers are not final. */
  stale: boolean;
}

type SyncKey = Exclude<TraitKey, 'component'>;

/** Read one property into `out`. Left unset when the layer lacks it or holds several values. */
function readTrait(node: SceneNode, key: SyncKey, out: Traits): void {
  switch (key) {
    case 'type':
      out.type = node.type;
      break;
    case 'name':
      out.name = node.name;
      break;
    case 'size':
      out.size = [node.width, node.height];
      break;
    case 'opacity':
      if ('opacity' in node) out.opacity = node.opacity;
      break;
    case 'fill':
      if ('fills' in node && node.fills !== figma.mixed) out.fill = paintSigs(node.fills);
      break;
    case 'stroke':
      if ('strokes' in node) out.stroke = paintSigs(node.strokes);
      break;
    case 'strokeWeight':
      if ('strokes' in node && 'strokeWeight' in node) {
        if (paintSigs(node.strokes).length === 0) out.strokeWeight = [0];
        else if (node.strokeWeight !== figma.mixed) out.strokeWeight = [node.strokeWeight];
        else if ('strokeTopWeight' in node) out.strokeWeight = [node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight];
      }
      break;
    case 'radius':
      if ('cornerRadius' in node) {
        if (typeof node.cornerRadius === 'number') out.radius = [node.cornerRadius];
        else if (node.cornerRadius === figma.mixed && 'topLeftRadius' in node) out.radius = [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius];
      }
      break;
    case 'effects':
      if ('effects' in node) out.effects = effectKeys(node.effects);
      break;
    case 'fontFamily':
      if (node.type === 'TEXT') {
        if (node.fontName !== figma.mixed) {
          out.fontFamily = node.fontName.family;
        } else if (node.characters.length > 0) {
          // Several styles of one family still count as that family.
          const fonts = node.getRangeAllFontNames(0, node.characters.length);
          const family = fonts.length > 0 ? fonts[0].family : '';
          if (family && fonts.every((f) => f.family === family)) out.fontFamily = family;
        }
      }
      break;
    case 'fontStyle':
      if (node.type === 'TEXT' && node.fontName !== figma.mixed) out.fontStyle = node.fontName.style;
      break;
    case 'text':
      if (node.type === 'TEXT' && node.characters.trim() !== '') out.text = node.characters;
      break;
    case 'fontSize':
      if (node.type === 'TEXT' && node.fontSize !== figma.mixed) out.fontSize = node.fontSize;
      break;
    case 'textStyle':
      if (node.type === 'TEXT' && node.textStyleId !== figma.mixed) out.textStyle = node.textStyleId;
      break;
    case 'fillStyle':
      if ('fillStyleId' in node && node.fillStyleId !== figma.mixed) out.fillStyle = node.fillStyleId;
      break;
  }
}

const SYNC_KEYS: ReadonlyArray<SyncKey> = ['type', 'fill', 'stroke', 'strokeWeight', 'radius', 'opacity', 'effects', 'fontFamily', 'fontStyle', 'fontSize', 'textStyle', 'fillStyle', 'size', 'name', 'text'];

async function readAll(node: SceneNode): Promise<{ traits: Traits; names: TraitNames }> {
  const traits: Traits = {};
  for (const key of SYNC_KEYS) readTrait(node, key, traits);
  const names: TraitNames = {};
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync();
    if (main) {
      traits.component = main.id;
      names.component = main.parent && main.parent.type === 'COMPONENT_SET' ? `${main.parent.name} / ${main.name}` : main.name;
    }
  }
  if (traits.textStyle) {
    const style = await figma.getStyleByIdAsync(traits.textStyle);
    if (style) names.textStyle = style.name;
  }
  if (traits.fillStyle) {
    const style = await figma.getStyleByIdAsync(traits.fillStyle);
    if (style) names.fillStyle = style.name;
  }
  return { traits, names };
}

function mixedTraits(node: SceneNode, traits: Traits): TraitKey[] {
  const out: TraitKey[] = [];
  if ('fills' in node && traits.fill === undefined) out.push('fill');
  if (node.type === 'TEXT') {
    if (traits.fontFamily === undefined) out.push('fontFamily');
    if (traits.fontStyle === undefined) out.push('fontStyle');
    if (traits.fontSize === undefined) out.push('fontSize');
    if (traits.textStyle === undefined) out.push('textStyle');
  }
  if ('fillStyleId' in node && traits.fillStyle === undefined) out.push('fillStyle');
  return out;
}

async function describe(node: SceneNode): Promise<SimilarRef> {
  const { traits, names } = await readAll(node);
  const top = topLevelOf(node);
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    path: nodePath(node),
    rows: availableTraits(traits).map((key) => ({ key, value: describeTrait(key, traits, names), swatch: swatchOf(key, traits) })),
    mixed: mixedTraits(node, traits),
    frame: top.id === node.id ? null : top.name,
  };
}

// Each scan takes a number. A scan stops as soon as a newer one has started, so typing does not queue up work.
let latest = 0;

async function scan(q: SimilarQuery, onMatch: (node: SceneNode) => void): Promise<{ scanned: number; pages: number; stale: boolean }> {
  const mine = ++latest;
  const found = await figma.getNodeByIdAsync(q.refId);
  if (!found || found.removed || found.type === 'PAGE' || found.type === 'DOCUMENT') {
    throw new Error('The reference layer is gone. Select a layer again.');
  }
  const ref = found as SceneNode;
  const refTraits = (await readAll(ref)).traits;
  const keys = byCost(q.keys).filter((key) => refTraits[key] !== undefined);
  if (keys.length === 0) return { scanned: 0, pages: 1, stale: false };
  const syncKeys = keys.filter((key) => key !== 'component') as SyncKey[];
  const needComponent = keys.indexOf('component') !== -1;

  let roots: ReadonlyArray<SceneNode> = [];
  let pages = 1;
  if (q.scope === 'frame') {
    if (pageOf(ref) !== figma.currentPage) throw new Error('The reference layer is on another page. Select a layer on this page.');
    roots = [topLevelOf(ref)];
  } else if (q.scope === 'file') {
    const all = await scopePages('file', 'similar.progress');
    if (mine !== latest) return { scanned: 0, pages: all.length, stale: true };
    pages = all.length;
    for (const page of all) roots = roots.concat(page.roots);
  } else {
    roots = figma.currentPage.children;
  }
  // A hidden reference can only have hidden twins worth finding.
  const hidden = q.hidden || !isVisible(ref);

  const stack: SceneNode[] = roots.slice().reverse();
  let scanned = 0;
  while (stack.length > 0) {
    const node = stack.pop() as SceneNode;
    if (!hidden && !node.visible) continue;
    scanned++;
    const traits: Traits = {};
    let ok = true;
    for (const key of syncKeys) {
      readTrait(node, key, traits);
      if (!sameTrait(key, refTraits, traits, q.tolerance, q.spread)) {
        ok = false;
        break;
      }
    }
    if (ok && needComponent) {
      const main = node.type === 'INSTANCE' ? await node.getMainComponentAsync() : null;
      ok = !!main && main.id === refTraits.component;
    }
    if (ok) onMatch(node);
    if ('children' in node) {
      const kids = node.children;
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
    if (scanned % 400 === 0) {
      await pause();
      if (mine !== latest) return { scanned, pages, stale: true };
      if (scanned % 4000 === 0) emit('similar.progress', { scanned });
    }
  }
  return { scanned, pages, stale: mine !== latest };
}

export const similarHandlers = {
  /** The single selected layer as a reference, or null when the selection is not exactly one layer. */
  'similar.read': async (): Promise<SimilarRef | null> => {
    const selection = figma.currentPage.selection;
    return selection.length === 1 ? describe(selection[0]) : null;
  },

  'similar.count': async (q: SimilarQuery): Promise<SimilarCount> => {
    let count = 0;
    const result = await scan(q, () => {
      count++;
    });
    return { count, scanned: result.scanned, pages: result.pages, stale: result.stale };
  },

  /** Select every match on the canvas. The reference is one of them. Figma selects on one page at a time: the open one goes first. */
  'similar.select': async (q: SimilarQuery): Promise<{ selected: number; elsewhere: number }> => {
    const nodes: SceneNode[] = [];
    const result = await scan(q, (node) => {
      nodes.push(node);
    });
    if (result.stale) throw new Error('The scan was interrupted. Try again.');
    return selectAcross(nodes);
  },
};
