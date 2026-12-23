// Fonts, sandbox side: lists the fonts in a scope, says what a replacement would change, and replaces run by run.
import { emit, pause } from '@ofp/sandbox';
import { changesFor, fontKey, groupAvailable, holdsFamily, tallyFonts, type AvailableFamily, type FamilyUse, type FontChange, type FontPair, type FontQuery, type FontRef, type FontRun, type FontUse, type TextFonts } from '../lib/fonts';
import { instanceLookup, nodesOfTypes, overrideLookup, selectAcross, type Scope } from '../sandbox';

export type FontScope = Scope;

/** A value of a local variable that names a font family. */
export interface FontVariable {
  id: string;
  name: string;
  collection: string;
  family: string;
  /** Names of the modes that hold it. */
  modes: string[];
}

export interface FontScan {
  scope: FontScope;
  families: FamilyUse[];
  textLayers: number;
  /** Text layers inside instances. */
  inInstances: number;
  /** Text layers with at least one font that is not available. */
  missingLayers: number;
  pages?: number;
  variables?: FontVariable[];
}

export interface FontReplaceQuery {
  scope: FontScope;
  pairs: FontPair[];
  /** Also change local text styles set in the old font. */
  textStyles: boolean;
  /** Also change local variables that name the old family. */
  variables?: boolean;
  /** Also change text that gets its font from a main component, as an override. */
  instances?: boolean;
  /** Only text at this size. */
  fromSize?: number | null;
  /** The size it gets. */
  toSize?: number | null;
}

export interface FontReplaceDone {
  /** Text layers changed. */
  layers: number;
  /** Runs of text changed. One layer can hold several. */
  ranges: number;
  /** Local text styles changed. */
  textStyles: number;
  /** Layers inside instances that use the old font and were left alone. */
  inInstances: number;
  /** Layers or styles Figma refused to change. */
  failed: number;
  /** Local variables changed. */
  variables?: number;
  /** Layers that follow a changed text style or variable, so they needed no change of their own. */
  following?: number;
  /** Layers whose font comes from a variable that stays. They were left alone. */
  bound?: number;
}

export interface FontPlanRow {
  id: string;
  name: string;
  /** The start of the text that changes. */
  text: string;
  page: string;
  from: Required<FontUse>;
  to: Required<FontUse>;
}

export interface FontPlan extends FontReplaceDone {
  /** Text layers among the failed ones. */
  stuck: number;
  rows: FontPlanRow[];
  styleNames: string[];
  variableNames: string[];
}

const PLAN_ROWS = 400;
const SAMPLE_MAX = 32;

const pick = (font: FontName): FontRef => ({ family: font.family, style: font.style });

/** Every font and size a text layer uses. Mixed text is read run by run. */
function runsOf(node: TextNode): FontRun[] {
  const { fontName, fontSize } = node;
  if (fontName !== figma.mixed && fontSize !== figma.mixed) return [{ start: 0, end: node.characters.length, family: fontName.family, style: fontName.style, size: fontSize }];
  return node.getStyledTextSegments(['fontName', 'fontSize']).map((s) => ({ start: s.start, end: s.end, family: s.fontName.family, style: s.fontName.style, size: s.fontSize }));
}

let cachedFonts: FontRef[] | null = null;

async function availableFonts(refresh: boolean): Promise<FontRef[]> {
  if (!cachedFonts || refresh) cachedFonts = (await figma.listAvailableFontsAsync()).map((font) => pick(font.fontName));
  return cachedFonts;
}

/** Local variables that name a font family, one record per family. */
async function fontVariables(known: Set<string>): Promise<Array<FontVariable & { variable: Variable; modeIds: string[] }>> {
  const out: Array<FontVariable & { variable: Variable; modeIds: string[] }> = [];
  const variables = await figma.variables.getLocalVariablesAsync('STRING');
  if (variables.length === 0) return out;
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  for (const variable of variables) {
    const collection = collections.filter((c) => c.id === variable.variableCollectionId)[0];
    const byFamily: Record<string, FontVariable & { variable: Variable; modeIds: string[] }> = {};
    for (const mode of collection ? collection.modes : []) {
      const value = variable.valuesByMode[mode.modeId];
      if (!holdsFamily(variable.scopes, value, known)) continue;
      const entry = byFamily[value] || (byFamily[value] = { id: variable.id, name: variable.name, collection: collection.name, family: value, modes: [], modeIds: [], variable });
      entry.modes.push(mode.name);
      entry.modeIds.push(mode.modeId);
    }
    for (const family of Object.keys(byFamily)) out.push(byFamily[family]);
  }
  return out;
}

/** The variable that decides the family of a text layer, when one does. */
function familyVariable(node: TextNode): string | null {
  const bound = node.boundVariables && node.boundVariables.fontFamily;
  return bound && bound.length > 0 ? bound[0].id : null;
}

function setFont(node: TextNode, c: FontChange): void {
  const font: FontName = { family: c.to.family, style: c.to.style };
  const other = font.family !== c.from.family || font.style !== c.from.style;
  if (c.end > c.start) {
    if (other) node.setRangeFontName(c.start, c.end, font);
    if (c.to.size !== c.from.size) node.setRangeFontSize(c.start, c.end, c.to.size);
  } else {
    if (other) node.fontName = font;
    if (c.to.size !== c.from.size) node.fontSize = c.to.size;
  }
}

/** Work out a replacement, and carry it out when `apply` is set. One path for both, so the preview cannot drift from the result. */
async function run(p: FontReplaceQuery, apply: boolean): Promise<FontPlan> {
  if (p.pairs.length === 0) throw new Error('Pick a font to replace and a font to use instead.');
  const query: FontQuery = { pairs: p.pairs, fromSize: p.fromSize === undefined ? null : p.fromSize, toSize: p.toSize === undefined ? null : p.toSize };
  const plan: FontPlan = { layers: 0, ranges: 0, textStyles: 0, inInstances: 0, failed: 0, variables: 0, following: 0, bound: 0, stuck: 0, rows: [], styleNames: [], variableNames: [] };
  const families = new Set<string>();
  for (const pair of p.pairs) families.add(pair.from.family);

  if (apply) {
    for (const pair of p.pairs) {
      try {
        await figma.loadFontAsync({ family: pair.to.family, style: pair.to.style });
      } catch (_err) {
        throw new Error(
          pair.to.family === pair.from.family && pair.to.style === pair.from.style
            ? `${pair.to.family} ${pair.to.style} is missing here, so its size cannot change on its own. Pick a font to use instead.`
            : `Could not load ${pair.to.family} ${pair.to.style}. Pick another font.`,
        );
      }
    }
  }

  // Styles and variables come first: text that uses them follows and stays linked.
  const changedStyles = new Set<string>();
  if (p.textStyles) {
    for (const style of await figma.getLocalTextStylesAsync()) {
      const change = changesFor([{ start: 0, end: 1, family: style.fontName.family, style: style.fontName.style, size: style.fontSize }], query)[0];
      if (!change) continue;
      try {
        if (apply) {
          style.fontName = { family: change.to.family, style: change.to.style };
          if (change.to.size !== change.from.size) style.fontSize = change.to.size;
        }
        changedStyles.add(style.id);
        plan.styleNames.push(style.name);
        plan.textStyles++;
      } catch (_err) {
        plan.failed++;
      }
    }
  }

  // A variable holds a whole family, so it can only follow when every size of the family moves to one new family.
  // Its value changes at the very end: until then the layers bound to it still say what they were set in.
  const changedVariables = new Map<string, Variable>();
  const newValues: Array<{ variable: Variable; modeIds: string[] }> = [];
  const toFamily = p.pairs[0].to.family;
  const oneToOne = query.fromSize === null && p.pairs.every((pair) => pair.from.family === p.pairs[0].from.family && pair.to.family === toFamily) && toFamily !== p.pairs[0].from.family;
  if (p.variables && oneToOne) {
    for (const entry of await fontVariables(families)) {
      if (entry.family !== p.pairs[0].from.family) continue;
      changedVariables.set(entry.id, entry.variable);
      newValues.push({ variable: entry.variable, modeIds: entry.modeIds });
      plan.variableNames.push(entry.name);
      plan.variables = (plan.variables || 0) + 1;
    }
  }

  const instanceOf = instanceLookup();
  const overridden = overrideLookup();
  // Only an override of what changes keeps text in an instance from following its main component.
  const own = ['textStyleId'];
  if (p.pairs.some((pair) => pair.to.family !== pair.from.family || pair.to.style !== pair.from.style)) own.push('fontName');
  if (query.toSize !== null) own.push('fontSize');
  const canLoad = new Set<string>();
  if (changedVariables.size > 0) for (const font of await availableFonts(false)) canLoad.add(fontKey(font.family, font.style));

  const groups = await nodesOfTypes(p.scope, ['TEXT'], 'fonts.progress');
  const total = groups.reduce((n, g) => n + g.nodes.length, 0);
  // Text inside instances waits for the second round, so it can follow its main component first.
  const later: Array<{ node: TextNode; page: string }> = [];
  // Layers bound to a variable that changes, in a style the new family does not have.
  const relink: Array<{ node: TextNode; change: FontChange; variable: Variable }> = [];
  let seen = 0;

  const change = (node: TextNode, page: string): void => {
    let ranges = 0;
    let followed = false;
    let held = false;
    let first: { text: string; from: Required<FontUse>; to: Required<FontUse> } | null = null;
    try {
      const runs = runsOf(node);
      if (!runs.some((r) => families.has(r.family))) return;
      const changes = changesFor(runs, query);
      if (changes.length === 0) return;
      const variableId = familyVariable(node);
      const variable = variableId ? changedVariables.get(variableId) : undefined;
      const styleId = node.textStyleId;
      const segments = styleId === figma.mixed && changedStyles.size > 0 ? node.getStyledTextSegments(['textStyleId']) : null;
      for (const c of changes) {
        const style = segments ? (segments.filter((s) => s.start <= c.start && s.end > c.start)[0] || { textStyleId: '' }).textStyleId : styleId === figma.mixed ? '' : styleId;
        if (style && changedStyles.has(style)) {
          followed = true;
          continue;
        }
        // A size of its own does not unlink the family.
        if (variableId && !variable && (c.to.family !== c.from.family || c.to.style !== c.from.style)) {
          held = true;
          continue;
        }
        if (variable && canLoad.has(fontKey(toFamily, c.from.style)) && c.from.style === c.to.style) {
          followed = true;
          continue;
        }
        if (!first) first = { text: node.characters.slice(c.start, Math.min(c.end, c.start + 60)), from: c.from, to: c.to };
        if (apply && variable) relink.push({ node, change: c, variable });
        else if (apply) setFont(node, c);
        ranges++;
      }
    } catch (_err) {
      plan.failed++;
      plan.stuck++;
    }
    if (ranges > 0) {
      plan.layers++;
      plan.ranges += ranges;
      if (first && plan.rows.length < PLAN_ROWS) plan.rows.push({ id: node.id, name: node.name, page, ...first });
    } else if (followed) {
      plan.following = (plan.following || 0) + 1;
    } else if (held) {
      plan.bound = (plan.bound || 0) + 1;
    }
  };

  for (const { page, nodes } of groups) {
    for (const node of nodes) {
      if (instanceOf(node)) later.push({ node, page: page.name });
      else change(node, page.name);
      if (++seen % 200 === 0) {
        emit('fonts.progress', { done: seen, total });
        await pause();
      }
    }
  }
  for (let i = 0; i < later.length; i++) {
    const { node, page } = later[i];
    const instance = instanceOf(node);
    const bound = familyVariable(node);
    const style = node.textStyleId;
    if ((bound && changedVariables.has(bound)) || (style !== figma.mixed && changedStyles.has(style))) {
      if (runsOf(node).some((r) => families.has(r.family))) plan.following = (plan.following || 0) + 1;
    } else if (p.instances || (instance && overridden(instance, node.id, own))) {
      change(node, page);
    } else {
      const runs = runsOf(node);
      if (runs.some((r) => families.has(r.family)) && changesFor(runs, query).length > 0) plan.inInstances++;
    }
    if (i % 200 === 199) await pause();
  }

  if (apply) {
    for (const { variable, modeIds } of newValues) {
      try {
        for (const mode of modeIds) variable.setValueForMode(mode, toFamily);
      } catch (_err) {
        plan.failed++;
      }
    }
    for (const { node, change: c, variable } of relink) {
      try {
        // The new family names its styles differently. Setting the style unlinks the variable, so it is linked again.
        setFont(node, c);
        if (c.end > c.start) node.setRangeBoundVariable(c.start, c.end, 'fontFamily', variable);
      } catch (_err) {
        plan.failed++;
        plan.stuck++;
      }
    }
  }
  return plan;
}

export const fontsHandlers = {
  /** Families and styles used in the scope, with layer counts and whether each font can be loaded. */
  'fonts.scan': async (p: { scope: FontScope }): Promise<FontScan> => {
    const available = new Set<string>();
    const known = new Set<string>();
    for (const font of await availableFonts(true)) {
      available.add(fontKey(font.family, font.style));
      known.add(font.family);
    }
    const layers: TextFonts[] = [];
    const samples: Record<string, { id: string; text: string }> = {};
    const instanceOf = instanceLookup();
    let inInstances = 0;
    let missingLayers = 0;
    const groups = await nodesOfTypes(p.scope, ['TEXT'], 'fonts.progress');
    const total = groups.reduce((n, g) => n + g.nodes.length, 0);
    for (const { nodes } of groups) {
      for (const node of nodes) {
        const inInstance = instanceOf(node) !== null;
        if (inInstance) inInstances++;
        if (node.hasMissingFont) missingLayers++;
        const fonts = runsOf(node).map((r) => ({ family: r.family, style: r.style, size: r.size }));
        layers.push({ fonts, inInstance });
        // Words from the file say more than an alphabet. Take the longest that still fits on one line.
        if (fonts.length === 1 && node.visible) {
          const text = node.characters.replace(/\s+/g, ' ');
          const best = samples[fonts[0].family];
          if (text.length > 1 && text.length <= SAMPLE_MAX && (!best || text.length > best.text.length)) samples[fonts[0].family] = { id: node.id, text };
        }
        if (layers.length % 300 === 0) {
          emit('fonts.progress', { done: layers.length, total });
          await pause();
        }
      }
    }
    const styleFonts = (await figma.getLocalTextStylesAsync()).map((style) => pick(style.fontName));
    const families = tallyFonts(layers, available, styleFonts);
    for (const family of families) known.add(family.family);
    const variables = await fontVariables(known);

    const byName: Record<string, FamilyUse> = {};
    for (const family of families) byName[family.family] = family;
    // Over the whole file, a font only a style or a variable uses belongs in the list too.
    if (p.scope === 'file') {
      for (const font of styleFonts.concat(variables.map((v) => ({ family: v.family, style: '' })))) {
        let family = byName[font.family];
        if (!family) {
          family = { family: font.family, layers: 0, inInstances: 0, textStyles: 0, missing: false, styles: [] };
          byName[font.family] = family;
          families.push(family);
        }
        if (font.style === '' || family.styles.some((s) => s.style === font.style)) continue;
        const missing = !available.has(fontKey(font.family, font.style));
        const count = styleFonts.filter((f) => f.family === font.family && f.style === font.style).length;
        family.styles.push({ style: font.style, layers: 0, inInstances: 0, textStyles: count, missing, sizes: [] });
        family.textStyles += count;
        if (missing) family.missing = true;
      }
    }
    for (const v of variables) if (byName[v.family]) byName[v.family].variables = (byName[v.family].variables || 0) + 1;
    for (const family of families) if (samples[family.family]) family.sample = samples[family.family];
    return {
      scope: p.scope,
      families,
      textLayers: total,
      inInstances,
      missingLayers,
      pages: groups.length,
      variables: variables.map((v) => ({ id: v.id, name: v.name, collection: v.collection, family: v.family, modes: v.modes })),
    };
  },

  /** Every font this file can use, grouped by family. */
  'fonts.available': async (): Promise<AvailableFamily[]> => groupAvailable(await availableFonts(false)),

  /** Sample layers as outlines, for fonts the panel itself does not have. */
  'fonts.samples': async (p: { ids: string[] }): Promise<Array<{ id: string; svg: string }>> => {
    const out: Array<{ id: string; svg: string }> = [];
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.type !== 'TEXT') continue;
      try {
        out.push({ id, svg: await node.exportAsync({ format: 'SVG_STRING', svgOutlineText: true }) });
      } catch (_err) {
        // No picture: the row shows the family's name instead.
      }
    }
    return out;
  },

  /** Select the text layers that use a font. Pass style null for any style of the family, size null for any size. */
  'fonts.select': async (p: { scope: FontScope; family: string; style: string | null; size?: number | null }): Promise<{ selected: number; elsewhere?: number }> => {
    const hits: SceneNode[] = [];
    for (const { nodes } of await nodesOfTypes(p.scope, ['TEXT'], 'fonts.progress')) {
      for (const node of nodes) {
        if (runsOf(node).some((r) => r.family === p.family && (p.style === null || r.style === p.style) && (p.size === undefined || p.size === null || r.size === p.size))) hits.push(node);
      }
      await pause();
    }
    return selectAcross(hits);
  },

  /** What a replacement would change, without changing it. */
  'fonts.plan': (p: FontReplaceQuery): Promise<FontPlan> => run(p, false),

  /**
   * Replace fonts by pairs. Only the new fonts have to load, which is why text set in a missing font can be replaced.
   * With `textStyles`, local text styles in an old font are changed first, so layers that use them follow and stay linked.
   */
  'fonts.replace': async (p: FontReplaceQuery): Promise<FontReplaceDone> => {
    // Text follows its style or component while the replacement runs, so the counts are taken before.
    const { layers: planned, ranges, textStyles, inInstances, variables, following, bound } = await run(p, false);
    const { failed, stuck } = await run(p, true);
    const layers = Math.max(0, planned - stuck);
    if (layers > 0 || textStyles > 0 || (variables || 0) > 0) figma.commitUndo();
    return { layers, ranges, textStyles, inInstances, failed, variables, following, bound };
  },
};
