// Usage, sandbox side: counts what every variable and style is used by, selects those layers, deletes what nothing
// uses and merges duplicates. Layer ids stay here; the panel gets counts and short lists.
import { emit, focusNodes, nodePath } from '@ofp/sandbox';
import { num, rgbToHex } from '@ofp/shared';
import type { Problem } from '../lib/plan';
import { usesIn } from '../lib/reactions';
import { buildUsage, planMerge, type MissingItem, type StyleInfo, type TwinSet, type UsageItem, type UseCount } from '../lib/usage';
import { refsOf, type VarFile } from '../lib/vars';
import { eachLayer, newTally, readUses, swapInDefinitions, swapOn, type Swap, type Use } from './bindings.main';
import { errorText } from './shared.main';
import { readOutside, readVarFile } from './vars.main';

export type UsageScope = 'page' | 'file';

export interface UsageScan {
  scope: UsageScope;
  /** Layers read. */
  scanned: number;
  pages: number;
  /** Pages there are, read or not. */
  allPages: number;
  file: VarFile;
  styles: StyleInfo[];
  items: UsageItem[];
  twins: TwinSet[];
  missing: MissingItem[];
  /** Different library variables and styles in use. They belong to another file, so they are only counted. */
  fromLibraries: number;
}

export interface UsePlace {
  id: string;
  name: string;
  path: string;
  page: string;
}
export interface UsagePlaces {
  places: UsePlace[];
  /** All of them, listed or not. */
  total: number;
}

export interface RemoveResult {
  deleted: number;
  /** Not deleted, because something uses them after all. */
  kept: Problem[];
}

export interface MergeResult {
  /** Copies deleted. */
  merged: number;
  /** Places on layers that now use the kept one. */
  uses: number;
  layers: number;
  /** Variables and styles that point at the kept one now. */
  references: number;
  kept: Problem[];
}

/** Layers by variable or style id, from the last scan. */
let layersOf = new Map<string, string[]>();
let lastScope: UsageScope | null = null;

// ---------------------------------------------------------------------------------------------
// Styles as plain data
// ---------------------------------------------------------------------------------------------

/** Text that is equal for two definitions exactly when they are, whatever order the fields come in. */
export function signatureOf(value: unknown): string {
  if (typeof value === 'number') return num(value, 4);
  if (Array.isArray(value)) return `[${value.map(signatureOf).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const o = value as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of Object.keys(o).sort()) {
      const v = o[key];
      // Things Figma sometimes writes out and sometimes leaves away.
      if (v === undefined || (key === 'visible' && v === true) || (key === 'opacity' && v === 1) || (key === 'blendMode' && v === 'NORMAL') || (key === 'spread' && v === 0)) continue;
      if (key === 'boundVariables' && Object.keys(v as object).length === 0) continue;
      parts.push(`${key}:${signatureOf(v)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value);
}

const css = (c: RGBA | RGB, opacity = 1) => rgbToHex({ r: c.r, g: c.g, b: c.b, a: ('a' in c ? c.a : 1) * opacity });

function paintPreview(paints: ReadonlyArray<Paint>): StyleInfo['preview'] {
  const paint = paints.filter((p) => p.visible !== false)[0];
  if (!paint) return { note: 'No visible paint' };
  const opacity = paint.opacity === undefined ? 1 : paint.opacity;
  if (paint.type === 'SOLID') return { css: css(paint.color, opacity), note: css(paint.color, opacity) };
  if ('gradientStops' in paint) return { css: `linear-gradient(90deg, ${paint.gradientStops.map((s) => `${css(s.color, opacity)} ${Math.round(s.position * 100)}%`).join(', ')})`, note: 'Gradient' };
  return { note: paint.type === 'IMAGE' ? 'Image' : 'Other paint' };
}

function effectPreview(effects: ReadonlyArray<Effect>): StyleInfo['preview'] {
  const shadows = effects.filter((e): e is DropShadowEffect | InnerShadowEffect => e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW');
  const note = effects.length === 1 ? (shadows.length === 1 ? 'Shadow' : 'Blur') : `${effects.length} effects`;
  if (shadows.length === 0) return { note };
  return { css: shadows.map((s) => `${s.type === 'INNER_SHADOW' ? 'inset ' : ''}${s.offset.x}px ${s.offset.y}px ${s.radius}px ${s.spread || 0}px ${css(s.color)}`).join(', '), note };
}

export async function readStyles(): Promise<StyleInfo[]> {
  const out: StyleInfo[] = [];
  const base = (s: BaseStyle, kind: StyleInfo['kind'], data: unknown, preview: StyleInfo['preview']) => out.push({ id: s.id, kind, name: s.name, description: s.description, signature: signatureOf(data), preview, refs: usesIn(data).variables });
  for (const s of await figma.getLocalPaintStylesAsync()) base(s, 'paint', s.paints, paintPreview(s.paints));
  for (const s of await figma.getLocalTextStylesAsync()) {
    const data = { font: s.fontName, size: s.fontSize, line: s.lineHeight, letter: s.letterSpacing, spacing: s.paragraphSpacing, indent: s.paragraphIndent, list: s.listSpacing, textCase: s.textCase, decoration: s.textDecoration, trim: s.leadingTrim, boundVariables: s.boundVariables || {} };
    base(s, 'text', data, { note: `${s.fontName.family} ${s.fontName.style} ${num(s.fontSize)}` });
  }
  for (const s of await figma.getLocalEffectStylesAsync()) base(s, 'effect', s.effects, effectPreview(s.effects));
  for (const s of await figma.getLocalGridStylesAsync()) base(s, 'grid', s.layoutGrids, { note: s.layoutGrids.length === 1 ? s.layoutGrids[0].pattern.toLowerCase() : `${s.layoutGrids.length} grids` });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------------------------

interface Count {
  counts: Map<string, UseCount>;
  layers: Map<string, string[]>;
  styleIds: Set<string>;
  scanned: number;
}

async function pagesFor(scope: UsageScope): Promise<ReadonlyArray<PageNode>> {
  if (scope === 'page') return [figma.currentPage];
  await figma.loadAllPagesAsync();
  return figma.root.children;
}

async function countUses(pages: ReadonlyArray<PageNode>): Promise<Count> {
  const out: Count = { counts: new Map(), layers: new Map(), styleIds: new Set(), scanned: 0 };
  const note = (nodeId: string, uses: Use[], inside: boolean) => {
    const seen = new Set<string>();
    for (const use of uses) {
      if (use.kind === 'style') out.styleIds.add(use.id);
      const behaviour = use.place === 'prototype' || use.place === 'motion';
      const key = `${use.id}${behaviour ? '*' : ''}`;
      // A layer with the same colour on its fill and its stroke is one layer.
      if (seen.has(key)) continue;
      seen.add(key);
      let c = out.counts.get(use.id);
      if (!c) {
        c = { layers: 0, inInstances: 0, prototypes: 0 };
        out.counts.set(use.id, c);
      }
      // An instance repeats the interactions of its main component, which is where they are counted.
      if (behaviour) c.prototypes++;
      else if (inside) c.inInstances++;
      else c.layers++;
      const list = out.layers.get(use.id);
      if (!list) out.layers.set(use.id, [nodeId]);
      else if (list[list.length - 1] !== nodeId) list.push(nodeId);
    }
  };
  for (const page of pages) {
    const base = out.scanned;
    out.scanned += await eachLayer(
      page.children,
      (node, inside) => note(node.id, readUses(node), inside),
      (seen) => emit('usage.progress', { seen: base + seen }),
    );
  }
  return out;
}

async function scan(scope: UsageScope): Promise<UsageScan> {
  const pages = await pagesFor(scope);
  const found = await countUses(pages);
  const file = await readVarFile();
  const styles = await readStyles();
  const { items, twins } = buildUsage(file, styles, found.counts);

  const own = new Set<string>();
  for (const v of file.variables) own.add(v.id);
  for (const s of styles) own.add(s.id);
  for (const v of await figma.variables.getLocalVariablesAsync()) own.add(v.id);
  const missing: MissingItem[] = [];
  let fromLibraries = 0;
  const ids: string[] = [];
  found.counts.forEach((_count, id) => {
    if (!own.has(id)) ids.push(id);
  });
  for (const id of ids) {
    const style = found.styleIds.has(id);
    let there = false;
    try {
      there = style ? (await figma.getStyleByIdAsync(id)) !== null : (await readOutside(id)) !== null;
    } catch (_err) {
      there = false;
    }
    if (there) fromLibraries++;
    else {
      const c = found.counts.get(id) as UseCount;
      missing.push({ id, kind: style ? 'style' : 'variable', layers: c.layers + c.inInstances + c.prototypes });
    }
  }
  layersOf = found.layers;
  lastScope = scope;
  return { scope, scanned: found.scanned, pages: pages.length, allPages: figma.root.children.length, file, styles, items, twins, missing, fromLibraries };
}

export const usageHandlers = {
  'usage.scan': (p: { scope: UsageScope }): Promise<UsageScan> => scan(p.scope),

  /** The layers behind one row, with their page, for the list that opens under it. */
  'usage.where': async (p: { id: string; limit: number }): Promise<UsagePlaces> => {
    const ids = layersOf.get(p.id) || [];
    const places: UsePlace[] = [];
    for (const id of ids) {
      if (places.length >= p.limit) break;
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.removed || node.type === 'DOCUMENT' || node.type === 'PAGE') continue;
      let page: BaseNode | null = node.parent;
      while (page && page.type !== 'PAGE') page = page.parent;
      places.push({ id, name: node.name, path: nodePath(node), page: page ? page.name : '' });
    }
    return { places, total: ids.length };
  },

  /** Selects the layers behind a row, or one of them. A selection holds one page, so the rest are counted. */
  'usage.focus': async (p: { id: string; layer?: string }): Promise<{ selected: number; elsewhere: number }> => {
    const ids = p.layer ? [p.layer] : layersOf.get(p.id) || [];
    if (ids.length === 0) throw new Error('No layer on the scanned pages uses this.');
    // Stay on the current page when some of them are here.
    const here: string[] = [];
    const away: string[] = [];
    for (const id of ids) {
      const node = await figma.getNodeByIdAsync(id);
      let top: BaseNode | null = node;
      while (top && top.type !== 'PAGE') top = top.parent;
      (top === figma.currentPage ? here : away).push(id);
    }
    const selected = await focusNodes(here.length > 0 ? here : away);
    return { selected, elsewhere: ids.length - selected };
  },

  /** Deletes what nothing uses. Counts the whole file again first, so a layer added since the scan is not missed. */
  'usage.remove': async (p: { ids: string[] }): Promise<RemoveResult> => {
    if (lastScope !== 'file') throw new Error('Scan the whole file first. Something on another page may use these.');
    const now = await scan('file');
    const items = new Map<string, UsageItem>();
    for (const item of now.items) items.set(item.id, item);
    const result: RemoveResult = { deleted: 0, kept: [] };
    const going = p.ids.filter((id) => {
      const item = items.get(id);
      if (item && item.total > 0) result.kept.push({ name: item.name, reason: 'Is in use since the last scan' });
      return item !== undefined && item.total === 0;
    });
    for (const id of going) {
      const name = (items.get(id) as UsageItem).name;
      try {
        const target = (await figma.variables.getVariableByIdAsync(id).catch(() => null)) || (await figma.getStyleByIdAsync(id));
        if (!target) continue;
        target.remove();
        result.deleted++;
      } catch (err) {
        result.kept.push({ name, reason: errorText(err) });
      }
    }
    figma.commitUndo();
    return result;
  },

  /**
   * Points every use of the copies at the one kept, then deletes the copies. Layers outside instances go first: most
   * layers in an instance follow them. A copy that something still uses at the end is not deleted.
   */
  'usage.merge': async (p: { sets: Array<{ keep: string; drop: string[] }> }): Promise<MergeResult> => {
    if (lastScope !== 'file') throw new Error('Scan the whole file first. Something on another page may use these.');
    const file = await readVarFile();
    const styles = await readStyles();
    const names = new Map<string, string>();
    for (const v of file.variables) names.set(v.id, v.name);
    for (const s of styles) names.set(s.id, s.name);
    const styleIds = new Set(styles.map((s) => s.id));
    const result: MergeResult = { merged: 0, uses: 0, layers: 0, references: 0, kept: [] };
    const swap: Swap = { variables: new Map(), styles: new Map() };
    const drop: string[] = [];
    for (const set of p.sets) {
      const copies = set.drop.filter((id) => id !== set.keep && names.has(id));
      if (styleIds.has(set.keep)) {
        for (const id of copies) swap.styles.set(id, set.keep);
        drop.push(...copies);
        continue;
      }
      const plan = planMerge(file, set.keep, copies);
      const keep = plan.problem === null ? await figma.variables.getVariableByIdAsync(set.keep) : null;
      if (!keep) {
        for (const id of copies) result.kept.push({ name: names.get(id) as string, reason: plan.problem || 'The one to keep is no longer in the file' });
        continue;
      }
      for (const id of copies) swap.variables.set(id, keep);
      drop.push(...copies);
    }
    if (drop.length === 0) return result;

    const tally = newTally();
    const inner: SceneNode[] = [];
    const pages = await pagesFor('file');
    let base = 0;
    for (const page of pages) {
      base += await eachLayer(
        page.children,
        async (node, inside) => {
          if (inside || node.type === 'INSTANCE') {
            if (readUses(node).some((u) => swap.variables.has(u.id) || swap.styles.has(u.id))) inner.push(node);
          } else await swapOn(node, swap, tally);
        },
        (seen) => emit('usage.progress', { seen: base + seen }),
      );
    }
    for (const node of inner) if (!node.removed) await swapOn(node, swap, tally);
    const defined = await swapInDefinitions(swap, new Set(drop));
    result.uses = tally.changed;
    result.layers = tally.layers;
    result.references = defined.styles + defined.variables;

    // Look again. Only what nothing uses any more is deleted.
    const after = await countUses(pages);
    const back = new Set<string>();
    const left = await readVarFile();
    for (const v of left.variables) if (!swap.variables.has(v.id)) for (const m of Object.keys(v.values)) for (const id of refsOf(v.values[m])) back.add(id);
    for (const o of left.overrideRefs) back.add(o.id);
    for (const s of await readStyles()) if (!swap.styles.has(s.id)) for (const id of s.refs) back.add(id);
    for (const id of drop) {
      const name = names.get(id) as string;
      const uses = after.counts.get(id);
      if (uses || back.has(id)) {
        const n = uses ? uses.layers + uses.inInstances + uses.prototypes : 0;
        result.kept.push({ name, reason: n > 0 ? `${n} ${n === 1 ? 'place still uses' : 'places still use'} it: a missing font, a locked instance or a motion setting` : 'Another variable or style still points to it' });
        continue;
      }
      try {
        const target = swap.styles.has(id) ? await figma.getStyleByIdAsync(id) : await figma.variables.getVariableByIdAsync(id);
        if (target) target.remove();
        result.merged++;
      } catch (err) {
        result.kept.push({ name, reason: errorText(err) });
      }
    }
    figma.commitUndo();
    return result;
  },
};
