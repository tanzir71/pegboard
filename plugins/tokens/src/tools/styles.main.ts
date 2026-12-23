// Styles to variables, sandbox side: lists local paint styles, turns the solid ones into colour variables
// and, on request, moves layers on the current page from each style to its new variable.
import { emit, loadFonts, pause } from '@ofp/sandbox';
import type { RGBA } from '@ofp/shared';
import { safeVariableName, type CollectionTarget, type ImportToken, type Problem } from '../lib/plan';
import { applyGroups, checkTarget, errorText } from './shared.main';

export interface StyleRow {
  id: string;
  name: string;
  /** Only "solid" styles can become a variable. */
  kind: 'solid' | 'gradient' | 'image' | 'other';
  /** The style's colour with the paint's opacity as alpha. Null unless solid. */
  color: RGBA | null;
  /** Why it cannot be converted. Empty for solid styles. */
  reason: string;
}

export interface StylesInfo {
  styles: StyleRow[];
  collections: Array<{ id: string; name: string; modes: string[]; count: number; names: string[] }>;
}

export interface RebindCount {
  /** Layers that now use a variable where they used a style. */
  layers: number;
  /** Fills and strokes changed on those layers. */
  paints: number;
  insideInstances: number;
  missingFonts: number;
  failed: number;
}

export interface StylesResult {
  collection: string;
  created: number;
  updated: number;
  unchanged: number;
  skippedExisting: number;
  rebound: RebindCount | null;
  skipped: Problem[];
}

function classify(style: PaintStyle): StyleRow {
  const row: StyleRow = { id: style.id, name: style.name, kind: 'other', color: null, reason: '' };
  const paints = style.paints.filter((p) => p.visible !== false);
  if (paints.length === 0) {
    row.reason = 'No visible paint';
    return row;
  }
  if (paints.some((p) => p.type === 'IMAGE' || p.type === 'VIDEO')) {
    row.kind = 'image';
    row.reason = 'Image fill';
    return row;
  }
  if (paints.some((p) => p.type.indexOf('GRADIENT') === 0)) {
    row.kind = 'gradient';
    row.reason = 'Gradient';
    return row;
  }
  if (paints.length > 1) {
    row.reason = `${paints.length} paints, a variable holds one`;
    return row;
  }
  const paint = paints[0];
  if (paint.type !== 'SOLID') {
    row.reason = 'Not a solid colour';
    return row;
  }
  if (paint.boundVariables && paint.boundVariables.color) {
    row.reason = 'Already follows a variable';
    return row;
  }
  row.kind = 'solid';
  row.color = { r: paint.color.r, g: paint.color.g, b: paint.color.b, a: paint.opacity === undefined ? 1 : paint.opacity };
  return row;
}

/** The style's paints with every solid one bound to the variable. The variable carries the alpha, so opacity goes to 1. */
function boundPaints(paints: ReadonlyArray<Paint>, variable: Variable): Paint[] {
  return paints.map((paint) => {
    if (paint.type !== 'SOLID') return paint;
    const bound = figma.variables.setBoundVariableForPaint(paint, 'color', variable);
    return Object.assign({}, bound, { opacity: 1 });
  });
}

async function rebindPage(byStyle: Map<string, Variable>): Promise<RebindCount> {
  const count: RebindCount = { layers: 0, paints: 0, insideInstances: 0, missingFonts: 0, failed: 0 };
  const stack: Array<{ node: SceneNode; inside: boolean }> = [];
  const top = figma.currentPage.children;
  for (let i = top.length - 1; i >= 0; i--) stack.push({ node: top[i], inside: false });
  let seen = 0;

  while (stack.length > 0) {
    const { node, inside } = stack.pop() as { node: SceneNode; inside: boolean };
    if (++seen % 300 === 0) {
      emit('styles.progress', { seen });
      await pause();
    }
    // An instance takes its paints from its main component, so the instance itself is left alone as well.
    const locked = inside || node.type === 'INSTANCE';
    if ('children' in node) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push({ node: node.children[i], inside: locked });
    }

    const fillStyle = 'fillStyleId' in node ? node.fillStyleId : '';
    const strokeStyle = 'strokeStyleId' in node ? node.strokeStyleId : '';
    const fillVariable = typeof fillStyle === 'string' ? byStyle.get(fillStyle) : undefined;
    const strokeVariable = typeof strokeStyle === 'string' ? byStyle.get(strokeStyle) : undefined;
    // Text can carry a different style on each run of characters.
    const segments =
      node.type === 'TEXT' && fillStyle === figma.mixed
        ? node.getStyledTextSegments(['fillStyleId', 'fills']).filter((s) => byStyle.has(s.fillStyleId))
        : [];
    if (!fillVariable && !strokeVariable && segments.length === 0) continue;
    if (locked) {
      // Instances follow their main component; changing them here would only add overrides.
      count.insideInstances++;
      continue;
    }
    if (node.type === 'TEXT' && !(await loadFonts(node))) {
      count.missingFonts++;
      continue;
    }

    let changed = 0;
    try {
      if (fillVariable && 'fills' in node && node.fills !== figma.mixed) {
        const next = boundPaints(node.fills, fillVariable);
        await node.setFillStyleIdAsync('');
        node.fills = next;
        changed++;
      }
      if (strokeVariable && 'strokes' in node) {
        const next = boundPaints(node.strokes, strokeVariable);
        await node.setStrokeStyleIdAsync('');
        node.strokes = next;
        changed++;
      }
      if (node.type === 'TEXT') {
        for (const segment of segments) {
          const variable = byStyle.get(segment.fillStyleId) as Variable;
          await node.setRangeFillStyleIdAsync(segment.start, segment.end, '');
          node.setRangeFills(segment.start, segment.end, boundPaints(segment.fills, variable));
          changed++;
        }
      }
    } catch (_err) {
      count.failed++;
    }
    if (changed > 0) {
      count.layers++;
      count.paints += changed;
    }
  }
  return count;
}

export const stylesHandlers = {
  'styles.read': async (): Promise<StylesInfo> => {
    const styles = await figma.getLocalPaintStylesAsync();
    const collections = await figma.variables.getLocalVariableCollectionsAsync();
    const variables = await figma.variables.getLocalVariablesAsync();
    const names = new Map<string, string[]>();
    for (const v of variables) {
      const list = names.get(v.variableCollectionId);
      if (list) list.push(v.name);
      else names.set(v.variableCollectionId, [v.name]);
    }
    return {
      styles: styles.map(classify),
      collections: collections.map((c) => ({ id: c.id, name: c.name, modes: c.modes.map((m) => m.name), count: c.variableIds.length, names: names.get(c.id) || [] })),
    };
  },

  'styles.convert': async (p: { collection: CollectionTarget; styleIds: string[]; skipExisting: boolean; rebind: boolean }): Promise<StylesResult> => {
    checkTarget(p.collection);
    const collection = p.collection.name.trim();
    const styles = (await figma.getLocalPaintStylesAsync()).filter((s) => p.styleIds.indexOf(s.id) !== -1);
    const tokens: ImportToken[] = [];
    const nameOf = new Map<string, string>();
    const taken = new Set<string>();
    const skipped: Problem[] = [];
    for (const style of styles) {
      const row = classify(style);
      if (row.kind !== 'solid' || !row.color) {
        skipped.push({ name: style.name, reason: row.reason || 'Not a solid colour' });
        continue;
      }
      const name = safeVariableName(style.name);
      if (name === '') {
        skipped.push({ name: style.name || '(no name)', reason: 'Has no name' });
        continue;
      }
      if (taken.has(name)) {
        skipped.push({ name: style.name, reason: 'Another style has the same name' });
        continue;
      }
      taken.add(name);
      nameOf.set(style.id, name);
      tokens.push({ name, refs: [], type: 'color', hint: 'color', description: style.description, values: { '': { kind: 'color', color: row.color } }, loose: false });
    }
    if (tokens.length === 0) throw new Error('None of the chosen styles is a solid colour.');

    let applied;
    try {
      applied = await applyGroups([{ collectionId: p.collection.id, collection, tokens }], { skipExisting: p.skipExisting });
    } catch (err) {
      throw new Error(`Could not write the variables. ${errorText(err)}`);
    }
    const { result, variables } = applied;

    let rebound: RebindCount | null = null;
    if (p.rebind) {
      // Only styles that have a variable from this run are moved; skipped names keep their style.
      const byName = new Map<string, Variable>();
      variables.forEach((variable, key) => byName.set(key.slice(key.indexOf('\n') + 1), variable));
      const byStyle = new Map<string, Variable>();
      nameOf.forEach((name, styleId) => {
        const variable = byName.get(name);
        if (variable) byStyle.set(styleId, variable);
      });
      rebound = byStyle.size > 0 ? await rebindPage(byStyle) : { layers: 0, paints: 0, insideInstances: 0, missingFonts: 0, failed: 0 };
    }
    figma.commitUndo();
    return {
      collection,
      created: result.created,
      updated: result.updated,
      unchanged: result.unchanged,
      skippedExisting: result.skippedExisting,
      rebound,
      skipped: skipped.concat(result.skipped),
    };
  },
};
