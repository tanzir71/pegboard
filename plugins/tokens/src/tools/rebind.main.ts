// Rebind, sandbox side: finds raw colours and numbers that equal a local variable and binds them to it, and swaps
// variables and styles that are already applied for others. A scan keeps its targets here,
// in the sandbox, so the UI only carries short rows and a key for each.
import { emit, focusNodes, insideInstance, loadFonts, pause } from '@ofp/sandbox';
import type { RGBA } from '@ofp/shared';
import { matchColor, matchNumber, type ColorCandidate, type ColorMatch, type ColorUse, type NumberCandidate, type NumberMatch, type NumberUse } from '../lib/match';
import type { CollectionSummary } from '../lib/model';
import type { StyleInfo } from '../lib/usage';
import { indexVars, resolveVar, type VarType, type VarValue } from '../lib/vars';
import { eachLayer, newTally, readUses, swapInDefinitions, swapOn, type Part, type Place, type Swap, type Use } from './bindings.main';
import { errorText, getCollection, listCollections } from './shared.main';
import { readStyles } from './usage.main';
import { readOutside, readVarFile, typeOf } from './vars.main';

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
  /** Paints that have a variable's colour but not its opacity. Binding them would change how they look. */
  faded: number;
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

export type SwapType = VarType | StyleInfo['kind'];

/** One variable or style that the scanned layers use. */
export interface SwapRow {
  id: string;
  kind: 'variable' | 'style';
  type: SwapType;
  name: string;
  /** The collection, or "Colour styles". */
  group: string;
  /** From another file. */
  library: boolean;
  /** Deleted: layers still carry it, but it can no longer be edited. */
  missing: boolean;
  value: VarValue | null;
  preview: StyleInfo['preview'] | null;
  /** Layers for each kind of place. */
  places: Partial<Record<Place, number>>;
  layers: number;
  /** Layers inside instances, not part of `layers`. */
  inInstances: number;
}

export interface SwapScan {
  scope: 'selection' | 'page';
  scanned: number;
  rows: SwapRow[];
}

/** Something to swap to. A library variable has a key and is brought into the file when it is used. */
export interface SwapTarget {
  id: string;
  name: string;
  type: SwapType;
  value: VarValue | null;
  preview: StyleInfo['preview'] | null;
}
export interface SwapSource {
  id: string;
  name: string;
  /** The library's name, or null for this file. */
  library: string | null;
  kind: 'variable' | 'style';
  /** Null until it is asked for: library lists come over the network. */
  targets: SwapTarget[] | null;
}

export interface SwapPair {
  from: string;
  /** Null detaches and keeps the look. A library target is written "key:" and its key. */
  to: string | null;
}

export interface SwapResult {
  changed: number;
  layers: number;
  /** Uses inside instances that were left alone. */
  inInstances: number;
  styles: number;
  variables: number;
  missingFonts: number;
  failed: number;
  kept: number;
  notes: string[];
}

type PaintProp = 'fills' | 'strokes';

interface ColorTarget {
  nodeId: string;
  prop: PaintProp;
  index: number;
  /** The paint's colour and opacity as bytes at scan time, to notice edits made since. */
  rgb: string;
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
/** Layers by variable or style id, from the last swap scan. */
let swapLayers = new Map<string, string[]>();

const STYLE_GROUP: Record<StyleInfo['kind'], string> = { paint: 'Colour styles', text: 'Text styles', effect: 'Effect styles', grid: 'Grid styles' };
const STYLE_KIND: Record<string, StyleInfo['kind']> = { PAINT: 'paint', TEXT: 'text', EFFECT: 'effect', GRID: 'grid' };

function scopeRoots(scope: 'selection' | 'page'): ReadonlyArray<SceneNode> {
  const roots = scope === 'selection' ? figma.currentPage.selection : figma.currentPage.children;
  if (scope === 'selection' && roots.length === 0) throw new Error('Select the layers to scan, or switch to the whole page.');
  return roots;
}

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
    const fills = 'fills' in node ? node.fills : null;
    return fills === figma.mixed ? null : fills;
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
    const roots = scopeRoots(p.scope);
    if (p.collectionId) await getCollection(p.collectionId);
    const tolerance = Math.max(0, Math.round(p.tolerance));
    const candidates = await readCandidates(p.collectionId);
    const memo = new Map<string, ColorMatch | null>();
    const numberMemo = new Map<string, NumberMatch | null>();
    const next = new Map<string, Group>();
    const rows = new Map<string, { exact: boolean; alike: number; use?: NumberUse }>();
    let scanned = 0;
    let insideInstances = 0;
    let mixedText = 0;
    let faded = 0;

    const colorHits = (node: SceneNode, prop: PaintProp, use: ColorUse, hits: Hit[], locked: boolean) => {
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
        if (!match) {
          if (opacity < 1 && !locked && matchColor(paint.color, 1, use, candidates.colors, tolerance)) faded++;
          continue;
        }
        hits.push({
          kind: 'color',
          variableId: match.candidate.id,
          target: { nodeId: node.id, prop, index, rgb: `${rgbKey(paint.color)},${byte(opacity)}` },
          exact: match.distance === 0,
          alike: match.alike,
        });
      }
    };

    /** The one layer whose ties were read last. Reading them is slow and a frame asks nine times. */
    let boundOn: { node: SceneNode; ties: SceneNode['boundVariables'] } | null = null;
    const numberHit = (node: SceneNode, use: NumberUse, field: VariableBindableNodeField, value: number, hits: Hit[]) => {
      const key = `${use}${value}`;
      let match = numberMemo.get(key);
      if (match === undefined) {
        match = matchNumber(value, use, candidates.numbers);
        numberMemo.set(key, match);
      }
      if (!match) return;
      if (!boundOn || boundOn.node !== node) boundOn = { node, ties: node.boundVariables };
      if (!boundOn.ties || !boundOn.ties[field]) hits.push({ kind: 'number', variableId: match.candidate.id, use, target: { nodeId: node.id, field, value }, alike: match.alike });
    };

    const inspect = (node: SceneNode, locked: boolean): Hit[] => {
      const hits: Hit[] = [];
      if (node.type === 'TEXT' && node.fills === figma.mixed) mixedText++;
      colorHits(node, 'fills', node.type === 'TEXT' ? 'text' : FRAME_TYPES.indexOf(node.type) !== -1 ? 'frame' : 'shape', hits, locked);
      colorHits(node, 'strokes', 'stroke', hits, locked);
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
      const hits = inspect(node, locked);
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
      faded,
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
        if (!paints || !paint || paint.type !== 'SOLID' || (paint.boundVariables && paint.boundVariables.color) || `${rgbKey(paint.color)},${byte(paint.opacity === undefined ? 1 : paint.opacity)}` !== target.rgb) {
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
          const nextPaints = paints.slice();
          nextPaints[target.index] = figma.variables.setBoundVariableForPaint(paint, 'color', variable);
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

  /** Every variable and style the layers use, most used first. */
  'rebind.swapScan': async (p: { scope: 'selection' | 'page' }): Promise<SwapScan> => {
    const rows = new Map<string, SwapRow>();
    const layers = new Map<string, string[]>();
    const scanned = await eachLayer(
      scopeRoots(p.scope),
      (node, inside) => {
        const locked = inside || node.type === 'INSTANCE';
        const seen = new Set<string>();
        for (const use of readUses(node)) {
          let row = rows.get(use.id);
          if (!row) {
            row = { id: use.id, kind: use.kind, type: 'other', name: '', group: '', library: false, missing: false, value: null, preview: null, places: {}, layers: 0, inInstances: 0 };
            rows.set(use.id, row);
          }
          if (!seen.has(use.id + use.place)) row.places[use.place] = (row.places[use.place] || 0) + 1;
          seen.add(use.id + use.place);
          if (seen.has(use.id)) continue;
          seen.add(use.id);
          if (locked) row.inInstances++;
          else row.layers++;
          const list = layers.get(use.id);
          if (list) list.push(node.id);
          else layers.set(use.id, [node.id]);
        }
      },
      (seen) => emit('rebind.progress', { scanned: seen }),
    );
    swapLayers = layers;

    const file = await readVarFile();
    const ix = indexVars(file);
    const styles = new Map<string, StyleInfo>();
    for (const s of await readStyles()) styles.set(s.id, s);
    const out: SwapRow[] = [];
    for (const row of Array.from(rows.values())) {
      out.push(row);
      const local = ix.byId.get(row.id);
      const collection = local && ix.collections.get(local.collectionId);
      if (local && collection) {
        const mode = collection.modes.find((m) => m.id === collection.defaultModeId);
        Object.assign(row, { type: local.type, name: local.name, group: collection.name, value: resolveVar(ix, local.values[collection.defaultModeId], mode ? mode.name : '') });
        continue;
      }
      const style = styles.get(row.id);
      if (style) {
        Object.assign(row, { type: style.kind, name: style.name, group: STYLE_GROUP[style.kind], preview: style.preview });
        continue;
      }
      if (row.kind === 'variable') {
        const found = ix.outside.get(row.id) || (await readOutside(row.id));
        if (found) Object.assign(row, { type: found.type, name: found.name, group: found.collection, library: true, value: found.value && found.value.kind !== 'alias' ? found.value : null });
      } else {
        const found = await figma.getStyleByIdAsync(row.id).catch(() => null);
        if (found) Object.assign(row, { type: STYLE_KIND[found.type], name: found.name, group: STYLE_GROUP[STYLE_KIND[found.type]], library: true });
      }
      if (row.name === '') Object.assign(row, { missing: true, name: row.kind === 'style' ? 'Deleted style' : 'Deleted variable', group: 'Missing' });
    }
    // A deleted variable still says where it sits, which is enough to know what can take its place.
    for (const row of out) if (row.missing) row.type = guessType(row);
    out.sort((a, b) => b.layers + b.inInstances - (a.layers + a.inInstances) || (a.name < b.name ? -1 : 1));
    return { scope: p.scope, scanned, rows: out };
  },

  'rebind.swapFocus': async (p: { id: string }): Promise<number> => focusNodes(swapLayers.get(p.id) || []),

  /** Everything that can stand in: local collections and styles, and the library collections turned on for this file. */
  'rebind.sources': async (): Promise<{ sources: SwapSource[]; libraryProblem: string | null }> => {
    const file = await readVarFile();
    const ix = indexVars(file);
    const sources: SwapSource[] = file.collections.map((c) => {
      const mode = c.modes.find((m) => m.id === c.defaultModeId);
      return {
        id: c.id,
        name: c.name,
        library: null,
        kind: 'variable' as const,
        targets: file.variables.filter((v) => v.collectionId === c.id && v.type !== 'other').map((v) => ({ id: v.id, name: v.name, type: v.type, value: resolveVar(ix, v.values[c.defaultModeId], mode ? mode.name : ''), preview: null })),
      };
    });
    const styles = await readStyles();
    for (const kind of ['paint', 'text', 'effect', 'grid'] as Array<StyleInfo['kind']>) {
      const own = styles.filter((s) => s.kind === kind);
      if (own.length > 0) sources.push({ id: `styles:${kind}`, name: STYLE_GROUP[kind], library: null, kind: 'style', targets: own.map((s) => ({ id: s.id, name: s.name, type: kind, value: null, preview: s.preview })) });
    }
    let libraryProblem: string | null = null;
    try {
      for (const c of await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()) sources.push({ id: `key:${c.key}`, name: c.name, library: c.libraryName, kind: 'variable', targets: null });
    } catch (err) {
      libraryProblem = errorText(err);
    }
    return { sources, libraryProblem };
  },

  /** The variables of one library collection. */
  'rebind.library': async (p: { id: string }): Promise<SwapTarget[]> => {
    const list = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(p.id.replace(/^key:/, ''));
    return list.map((v) => ({ id: `key:${v.key}`, name: v.name, type: typeOf(v.resolvedType), value: null, preview: null })).filter((v) => v.type !== 'other');
  },

  /** Swaps or detaches. Layers in instances only change when asked, and only where their main component did not already. */
  'rebind.swap': async (p: { scope: 'selection' | 'page'; pairs: SwapPair[]; inInstances: boolean; definitions: boolean }): Promise<SwapResult> => {
    const roots = scopeRoots(p.scope);
    const result: SwapResult = { changed: 0, layers: 0, inInstances: 0, styles: 0, variables: 0, missingFonts: 0, failed: 0, kept: 0, notes: [] };
    const swap: Swap = { variables: new Map(), styles: new Map() };
    const local = new Set<string>();
    for (const v of await figma.variables.getLocalVariablesAsync()) local.add(v.id);
    for (const pair of p.pairs) {
      const isStyle = pair.from.indexOf('S:') === 0;
      if (isStyle) {
        swap.styles.set(pair.from, pair.to === null ? '' : pair.to);
        continue;
      }
      if (pair.to === null) {
        swap.variables.set(pair.from, null);
        continue;
      }
      try {
        const next = pair.to.indexOf('key:') === 0 ? await figma.variables.importVariableByKeyAsync(pair.to.slice(4)) : await figma.variables.getVariableByIdAsync(pair.to);
        if (next) swap.variables.set(pair.from, next);
        else result.notes.push('One replacement is no longer in the file.');
      } catch (err) {
        result.notes.push(`Could not bring in a library variable: ${errorText(err)}`);
      }
    }
    if (swap.variables.size + swap.styles.size === 0) throw new Error(result.notes[0] || 'Pick a replacement first.');

    const tally = newTally();
    const has = (id: string) => swap.variables.has(id) || swap.styles.has(id);
    const arrives = new Set<string>();
    swap.variables.forEach((v) => v && arrives.add(v.id));
    swap.styles.forEach((id) => arrives.add(id));
    /** Something is swapped to a thing that is itself swapped away, as when two of them trade places. */
    const trading = Array.from(arrives).some(has);
    /** What a layer uses, setting by setting and in order, so "a then b" and "b then a" differ. */
    const byPart = (uses: ReadonlyArray<Use>): Map<string, { part: Part; ids: string[] }> => {
      const out = new Map<string, { part: Part; ids: string[] }>();
      for (const { place, field, id } of uses) {
        const key = `${place} ${field || ''}`;
        const entry = out.get(key);
        if (entry) entry.ids.push(id);
        else out.set(key, { part: { place, field }, ids: [id] });
      }
      return out;
    };
    // Read everything first. Once a component has changed, its instances already show the result, and with two things
    // trading places there would be no telling that from a layer that still has to be swapped.
    const free: SceneNode[] = [];
    const inner: Array<{ node: SceneNode; before: ReadonlyArray<Use> }> = [];
    await eachLayer(
      roots,
      (node, inside) => {
        const uses = readUses(node);
        if (!uses.some((u) => has(u.id))) return;
        if (inside || node.type === 'INSTANCE') inner.push({ node, before: trading ? uses : [] });
        else free.push(node);
      },
      (seen) => emit('rebind.progress', { scanned: seen }),
    );
    let done = 0;
    const breathe = async () => {
      if (++done % 200 !== 0) return;
      emit('rebind.progress', { done, total: free.length + inner.length });
      await pause();
    };
    for (const node of free) {
      await swapOn(node, swap, tally);
      await breathe();
    }
    for (const { node, before } of inner) {
      await breathe();
      if (node.removed) continue;
      if (p.inInstances && !trading) {
        // What followed the main component no longer has the old id, so this only finds the rest.
        await swapOn(node, swap, tally);
        continue;
      }
      // When two trade places, only the settings that are still as they were did not follow the main component.
      const was = byPart(before);
      const still: Part[] = [];
      byPart(readUses(node)).forEach(({ part, ids }, key) => {
        const old = was.get(key);
        if (ids.some(has) && (!trading || (old !== undefined && old.ids.join() === ids.join()))) still.push(part);
      });
      if (still.length === 0) continue;
      if (!p.inInstances) {
        result.inInstances++;
        continue;
      }
      const { layers } = tally;
      for (const part of still) await swapOn(node, swap, tally, part);
      tally.layers = Math.min(tally.layers, layers + 1);
    }
    if (p.definitions) {
      // Detaching is for layers. A style or a variable is only ever pointed at something else.
      const only: Swap = { variables: new Map(), styles: new Map() };
      const skip = new Set<string>();
      swap.variables.forEach((v, id) => {
        if (!v) return;
        only.variables.set(id, v);
        skip.add(v.id);
      });
      const defined = await swapInDefinitions(only, skip);
      result.styles = defined.styles;
      result.variables = defined.variables;
      result.failed += defined.failed;
    }
    result.changed = tally.changed;
    result.layers = tally.layers;
    result.missingFonts = tally.missingFonts;
    result.failed += tally.failed;
    result.kept = tally.kept;
    figma.commitUndo();
    return result;
  },
};

/** What kind of thing sat in these places. */
function guessType(row: SwapRow): SwapType {
  const p = row.places;
  if (row.kind === 'style') return p.text ? 'text' : p.effect ? 'effect' : p.grid ? 'grid' : 'paint';
  if (p.fill || p.stroke) return 'color';
  if (p.visible) return 'boolean';
  if (p.content) return 'string';
  return p.gap || p.padding || p.radius || p.size || p.width || p.opacity ? 'number' : 'other';
}
