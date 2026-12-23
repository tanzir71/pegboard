// Rebind, sandbox side: finds raw colours and numbers that equal a local variable and binds them to it.
// A scan keeps its targets here, in the sandbox, so the UI only carries short rows and a key for each.
import { emit, focusNodes, insideInstance, loadFonts, pause } from '@ofp/sandbox';
import type { RGBA } from '@ofp/shared';
import { matchColor, matchNumber, type ColorCandidate, type ColorMatch, type ColorUse, type NumberCandidate, type NumberUse } from '../lib/match';
import type { CollectionSummary } from '../lib/model';
import { getCollection, listCollections } from './shared.main';

export interface RebindColorRow {
  key: string;
  name: string;
  collection: string;
  color: RGBA;
  layers: number;
  /** Fills and strokes. One layer can have several. */
  uses: number;
  /** False when some of the matches are only within the tolerance. */
  exact: boolean;
  /** Other variables with the same value and an equally good scope. */
  alike: number;
}

export interface RebindNumberRow {
  key: string;
  name: string;
  collection: string;
  value: number;
  use: NumberUse;
  layers: number;
  /** Properties. A frame with four equal paddings counts four. */
  uses: number;
  alike: number;
}

export interface RebindScan {
  scope: 'selection' | 'page';
  scanned: number;
  colors: RebindColorRow[];
  numbers: RebindNumberRow[];
  /** Instances and layers inside them that have a match. They are left alone. */
  insideInstances: number;
  /** Text layers whose characters have different fills. They are not read. */
  mixedText: number;
  /** How many variables the scan compared against. */
  candidates: { colors: number; numbers: number };
  collections: CollectionSummary[];
}

export interface RebindResult {
  paints: number;
  numbers: number;
  layers: number;
  /** Targets that changed after the scan and were left alone. */
  stale: number;
  missingFonts: number;
  failed: number;
}

type PaintProp = 'fills' | 'strokes';

interface ColorTarget {
  nodeId: string;
  prop: PaintProp;
  index: number;
  /** The paint's colour as bytes at scan time, to notice edits made since. */
  rgb: string;
  fold: boolean;
}

interface NumberTarget {
  nodeId: string;
  field: VariableBindableNodeField;
  value: number;
}

interface Group {
  variableId: string;
  colors: ColorTarget[];
  numbers: NumberTarget[];
  nodeIds: string[];
}

/** The last scan's targets, by row key. */
let groups = new Map<string, Group>();

const FRAME_TYPES = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION'];

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const rgbKey = (c: { r: number; g: number; b: number }) => `${byte(c.r)},${byte(c.g)},${byte(c.b)}`;

interface Candidates {
  colors: ColorCandidate[];
  numbers: NumberCandidate[];
  /** Variable id to its name and collection name. */
  labels: Map<string, { name: string; collection: string }>;
}

async function readCandidates(collectionId: string | null): Promise<Candidates> {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const variables = await figma.variables.getLocalVariablesAsync();
  const byId = new Map<string, Variable>();
  for (const v of variables) byId.set(v.id, v);
  const collectionOf = new Map<string, VariableCollection>();
  for (const c of collections) collectionOf.set(c.id, c);

  // The value in the default mode of the variable's own collection, following local aliases.
  const resolve = (variable: Variable, depth: number): VariableValue | null => {
    const collection = collectionOf.get(variable.variableCollectionId);
    if (!collection) return null;
    const raw = variable.valuesByMode[collection.defaultModeId];
    if (raw === undefined) return null;
    if (typeof raw === 'object' && 'type' in raw && raw.type === 'VARIABLE_ALIAS') {
      const target = depth < 12 ? byId.get(raw.id) : undefined;
      return target ? resolve(target, depth + 1) : null;
    }
    return raw;
  };

  const out: Candidates = { colors: [], numbers: [], labels: new Map() };
  for (const collection of collections) {
    if (collectionId && collection.id !== collectionId) continue;
    for (const id of collection.variableIds) {
      const variable = byId.get(id);
      if (!variable) continue;
      const value = resolve(variable, 0);
      if (value === null) continue;
      out.labels.set(variable.id, { name: variable.name, collection: collection.name });
      if (variable.resolvedType === 'COLOR' && typeof value === 'object' && 'r' in value) {
        out.colors.push({ id: variable.id, name: variable.name, color: { r: value.r, g: value.g, b: value.b, a: 'a' in value ? value.a : 1 }, scopes: variable.scopes.slice() });
      } else if (variable.resolvedType === 'FLOAT' && typeof value === 'number') {
        out.numbers.push({ id: variable.id, name: variable.name, value, scopes: variable.scopes.slice() });
      }
    }
  }
  return out;
}

type Hit =
  | { kind: 'color'; variableId: string; target: ColorTarget; exact: boolean; alike: number }
  | { kind: 'number'; variableId: string; use: NumberUse; target: NumberTarget; alike: number };

function paintsOf(node: SceneNode, prop: PaintProp): ReadonlyArray<Paint> | null {
  if (prop === 'fills') {
    if (!('fills' in node) || node.fills === figma.mixed) return null;
    return node.fills;
  }
  return 'strokes' in node ? node.strokes : null;
}

/** True when the paints come from a style, in whole or in part. Those are left to Styles to variables. */
function styled(node: SceneNode, prop: PaintProp): boolean {
  if (prop === 'fills') return 'fillStyleId' in node && node.fillStyleId !== '';
  return 'strokeStyleId' in node && node.strokeStyleId !== '';
}

function setPaints(node: SceneNode, prop: PaintProp, paints: Paint[]): void {
  if (prop === 'fills' && 'fills' in node) node.fills = paints;
  else if (prop === 'strokes' && 'strokes' in node) node.strokes = paints;
}

export const rebindHandlers = {
  'rebind.scan': async (p: { scope: 'selection' | 'page'; tolerance: number; collectionId: string | null }): Promise<RebindScan> => {
    const roots = p.scope === 'selection' ? figma.currentPage.selection : figma.currentPage.children;
    if (p.scope === 'selection' && roots.length === 0) throw new Error('Select the layers to scan, or switch to the whole page.');
    if (p.collectionId) await getCollection(p.collectionId);
    const tolerance = Math.max(0, Math.round(p.tolerance));
    const candidates = await readCandidates(p.collectionId);
    const memo = new Map<string, ColorMatch | null>();
    const next = new Map<string, Group>();
    const rows = new Map<string, { exact: boolean; alike: number; use?: NumberUse }>();
    let scanned = 0;
    let insideInstances = 0;
    let mixedText = 0;

    const colorHits = (node: SceneNode, prop: PaintProp, use: ColorUse, hits: Hit[]) => {
      if (candidates.colors.length === 0 || styled(node, prop)) return;
      const paints = paintsOf(node, prop);
      if (!paints) return;
      for (let index = 0; index < paints.length; index++) {
        const paint = paints[index];
        if (paint.type !== 'SOLID' || paint.visible === false) continue;
        if (paint.boundVariables && paint.boundVariables.color) continue;
        const opacity = paint.opacity === undefined ? 1 : paint.opacity;
        const key = `${rgbKey(paint.color)},${byte(opacity)},${use}`;
        let match = memo.get(key);
        if (match === undefined) {
          match = matchColor(paint.color, opacity, use, candidates.colors, tolerance);
          memo.set(key, match);
        }
        if (!match) continue;
        hits.push({
          kind: 'color',
          variableId: match.candidate.id,
          target: { nodeId: node.id, prop, index, rgb: rgbKey(paint.color), fold: match.foldOpacity },
          exact: match.distance === 0,
          alike: match.alike,
        });
      }
    };

    const numberHit = (node: SceneNode, use: NumberUse, field: VariableBindableNodeField, value: number, hits: Hit[]) => {
      const bound = node.boundVariables;
      if (bound && bound[field]) return;
      const match = matchNumber(value, use, candidates.numbers);
      if (match) hits.push({ kind: 'number', variableId: match.candidate.id, use, target: { nodeId: node.id, field, value }, alike: match.alike });
    };

    const inspect = (node: SceneNode): Hit[] => {
      const hits: Hit[] = [];
      if (node.type === 'TEXT' && node.fills === figma.mixed) mixedText++;
      colorHits(node, 'fills', node.type === 'TEXT' ? 'text' : FRAME_TYPES.indexOf(node.type) !== -1 ? 'frame' : 'shape', hits);
      colorHits(node, 'strokes', 'stroke', hits);
      if (candidates.numbers.length === 0) return hits;
      if ('topLeftRadius' in node) {
        numberHit(node, 'radius', 'topLeftRadius', node.topLeftRadius, hits);
        numberHit(node, 'radius', 'topRightRadius', node.topRightRadius, hits);
        numberHit(node, 'radius', 'bottomLeftRadius', node.bottomLeftRadius, hits);
        numberHit(node, 'radius', 'bottomRightRadius', node.bottomRightRadius, hits);
      } else if ('cornerRadius' in node && typeof node.cornerRadius === 'number') {
        numberHit(node, 'radius', 'cornerRadius', node.cornerRadius, hits);
      }
      if ('layoutMode' in node && node.layoutMode !== 'NONE') {
        // Spacing set to "auto" has no number of its own to bind.
        const auto = String(node.primaryAxisAlignItems).indexOf('SPACE') === 0;
        if (node.layoutMode !== 'GRID' && !auto) numberHit(node, 'gap', 'itemSpacing', node.itemSpacing, hits);
        numberHit(node, 'padding', 'paddingLeft', node.paddingLeft, hits);
        numberHit(node, 'padding', 'paddingRight', node.paddingRight, hits);
        numberHit(node, 'padding', 'paddingTop', node.paddingTop, hits);
        numberHit(node, 'padding', 'paddingBottom', node.paddingBottom, hits);
      }
      return hits;
    };

    const stack: Array<{ node: SceneNode; inside: boolean }> = [];
    for (let i = roots.length - 1; i >= 0; i--) stack.push({ node: roots[i], inside: insideInstance(roots[i]) });
    while (stack.length > 0) {
      const { node, inside } = stack.pop() as { node: SceneNode; inside: boolean };
      if (++scanned % 400 === 0) {
        emit('rebind.progress', { scanned });
        await pause();
      }
      // An instance takes its values from its main component. Binding one here, the instance itself included,
      // would only add an override that stops it following the component.
      const locked = inside || node.type === 'INSTANCE';
      if ('children' in node) {
        for (let i = node.children.length - 1; i >= 0; i--) stack.push({ node: node.children[i], inside: locked });
      }
      const hits = inspect(node);
      if (hits.length === 0) continue;
      if (locked) {
        insideInstances++;
        continue;
      }
      for (const hit of hits) {
        const key = hit.kind === 'color' ? `c:${hit.variableId}` : `n:${hit.variableId}:${hit.use}`;
        let group = next.get(key);
        let row = rows.get(key);
        if (!group || !row) {
          group = { variableId: hit.variableId, colors: [], numbers: [], nodeIds: [] };
          row = { exact: true, alike: 0, use: hit.kind === 'number' ? hit.use : undefined };
          next.set(key, group);
          rows.set(key, row);
        }
        if (hit.kind === 'color') {
          group.colors.push(hit.target);
          if (!hit.exact) row.exact = false;
        } else {
          group.numbers.push(hit.target);
        }
        row.alike = Math.max(row.alike, hit.alike);
        // Nodes arrive one after another, so a repeat is always the last id added.
        if (group.nodeIds[group.nodeIds.length - 1] !== node.id) group.nodeIds.push(node.id);
      }
    }

    groups = next;
    const colorById = new Map<string, ColorCandidate>();
    for (const c of candidates.colors) colorById.set(c.id, c);
    const numberById = new Map<string, NumberCandidate>();
    for (const n of candidates.numbers) numberById.set(n.id, n);
    const colors: RebindColorRow[] = [];
    const numbers: RebindNumberRow[] = [];
    next.forEach((group, key) => {
      const row = rows.get(key);
      const label = candidates.labels.get(group.variableId);
      if (!row || !label) return;
      const color = colorById.get(group.variableId);
      const number = numberById.get(group.variableId);
      if (key.charAt(0) === 'c' && color) {
        colors.push({ key, name: label.name, collection: label.collection, color: color.color, layers: group.nodeIds.length, uses: group.colors.length, exact: row.exact, alike: row.alike });
      } else if (number && row.use) {
        numbers.push({ key, name: label.name, collection: label.collection, value: number.value, use: row.use, layers: group.nodeIds.length, uses: group.numbers.length, alike: row.alike });
      }
    });
    colors.sort((a, b) => b.uses - a.uses);
    numbers.sort((a, b) => b.uses - a.uses);
    return {
      scope: p.scope,
      scanned,
      colors,
      numbers,
      insideInstances,
      mixedText,
      candidates: { colors: candidates.colors.length, numbers: candidates.numbers.length },
      collections: await listCollections(),
    };
  },

  /** Selects the layers behind one row of the last scan. */
  'rebind.focus': async (p: { key: string }): Promise<number> => {
    const group = groups.get(p.key);
    if (!group) throw new Error('Scan again: these results are out of date.');
    return focusNodes(group.nodeIds);
  },

  /** Binds the rows with these keys. Anything edited since the scan is left alone and counted. */
  'rebind.bind': async (p: { keys: string[] }): Promise<RebindResult> => {
    const result: RebindResult = { paints: 0, numbers: 0, layers: 0, stale: 0, missingFonts: 0, failed: 0 };
    const touched = new Set<string>();
    const fontsOk = new Map<string, boolean>();
    let done = 0;
    let total = 0;
    for (const key of p.keys) {
      const group = groups.get(key);
      if (group) total += group.colors.length + group.numbers.length;
    }
    if (total === 0) throw new Error('Scan again: there is nothing left to bind.');

    for (const key of p.keys) {
      const group = groups.get(key);
      if (!group) continue;
      groups.delete(key);
      const variable = await figma.variables.getVariableByIdAsync(group.variableId);
      if (!variable) {
        result.stale += group.colors.length + group.numbers.length;
        continue;
      }
      const tick = async () => {
        if (++done % 200 === 0) {
          emit('rebind.progress', { done, total });
          await pause();
        }
      };

      for (const target of group.colors) {
        await tick();
        const found = await figma.getNodeByIdAsync(target.nodeId);
        if (!found || found.removed || found.type === 'PAGE' || found.type === 'DOCUMENT') {
          result.stale++;
          continue;
        }
        const node = found as SceneNode;
        const paints = styled(node, target.prop) ? null : paintsOf(node, target.prop);
        const paint = paints ? paints[target.index] : undefined;
        if (!paints || !paint || paint.type !== 'SOLID' || (paint.boundVariables && paint.boundVariables.color) || rgbKey(paint.color) !== target.rgb) {
          result.stale++;
          continue;
        }
        if (node.type === 'TEXT') {
          let ok = fontsOk.get(node.id);
          if (ok === undefined) {
            ok = await loadFonts(node);
            fontsOk.set(node.id, ok);
          }
          if (!ok) {
            result.missingFonts++;
            continue;
          }
        }
        try {
          const bound = figma.variables.setBoundVariableForPaint(paint, 'color', variable);
          const nextPaints = paints.slice();
          // A translucent variable brings its own alpha, so the paint's opacity must not apply it twice.
          nextPaints[target.index] = target.fold ? Object.assign({}, bound, { opacity: 1 }) : bound;
          setPaints(node, target.prop, nextPaints);
          result.paints++;
          touched.add(node.id);
        } catch (_err) {
          result.failed++;
        }
      }

      for (const target of group.numbers) {
        await tick();
        const found = await figma.getNodeByIdAsync(target.nodeId);
        if (!found || found.removed || found.type === 'PAGE' || found.type === 'DOCUMENT') {
          result.stale++;
          continue;
        }
        const node = found as SceneNode;
        const current = (node as unknown as Record<string, unknown>)[target.field];
        const bound = node.boundVariables;
        if (typeof current !== 'number' || Math.abs(current - target.value) > 1e-4 || (bound && bound[target.field])) {
          result.stale++;
          continue;
        }
        try {
          node.setBoundVariable(target.field, variable);
          result.numbers++;
          touched.add(node.id);
        } catch (_err) {
          result.failed++;
        }
      }
    }
    result.layers = touched.size;
    figma.commitUndo();
    return result;
  },
};
