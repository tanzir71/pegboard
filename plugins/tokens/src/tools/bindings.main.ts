// Everything on a layer that a variable or a style can be attached to: read it, point it somewhere else, or detach it
// and keep the look. Usage and Rebind share this, so what one counts is what the other changes.
import { insideInstance, loadFonts, pause } from '@ofp/sandbox';
import { mapReactions, usesIn } from '../lib/reactions';
import { repoint } from './vars.main';

export type Place = 'fill' | 'stroke' | 'effect' | 'grid' | 'gap' | 'padding' | 'radius' | 'size' | 'width' | 'opacity' | 'visible' | 'content' | 'text' | 'component' | 'prototype' | 'motion';

export interface Use {
  kind: 'variable' | 'style';
  id: string;
  place: Place;
  /** The exact setting, for places that hold more than one, such as the four paddings. */
  field?: string;
}

/** One setting of a layer. */
export type Part = Pick<Use, 'place' | 'field'>;

const FIELD_PLACE: Record<string, Place> = {
  itemSpacing: 'gap', counterAxisSpacing: 'gap', gridRowGap: 'gap', gridColumnGap: 'gap',
  paddingLeft: 'padding', paddingRight: 'padding', paddingTop: 'padding', paddingBottom: 'padding',
  cornerRadius: 'radius', topLeftRadius: 'radius', topRightRadius: 'radius', bottomLeftRadius: 'radius', bottomRightRadius: 'radius',
  width: 'size', height: 'size', minWidth: 'size', maxWidth: 'size', minHeight: 'size', maxHeight: 'size',
  strokeWeight: 'width', strokeTopWeight: 'width', strokeRightWeight: 'width', strokeBottomWeight: 'width', strokeLeftWeight: 'width',
  opacity: 'opacity', visible: 'visible', characters: 'content',
};
const TEXT_FIELDS: VariableBindableTextField[] = ['fontFamily', 'fontStyle', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing', 'paragraphIndent'];
const EFFECT_FIELDS: VariableBindableEffectField[] = ['color', 'radius', 'spread', 'offsetX', 'offsetY'];
const GRID_FIELDS: VariableBindableLayoutGridField[] = ['sectionSize', 'count', 'offset', 'gutterSize'];

type Bound = { [field: string]: unknown };
const boundOf = (x: unknown): Bound => ((x as { boundVariables?: Bound }).boundVariables || {}) as Bound;
const aliasId = (x: unknown): string | null => (typeof x === 'object' && x !== null && typeof (x as { id?: unknown }).id === 'string' ? (x as { id: string }).id : null);

/** A property that may be missing, mixed or refuse to be read on this kind of layer. */
function peek(node: object, key: string): unknown {
  try {
    return key in node ? (node as Record<string, unknown>)[key] : undefined;
  } catch (_err) {
    return undefined;
  }
}

/** Properties of an instance that follow a variable, by property name. Figma keeps the tie on each property. */
function propertyTies(node: SceneNode): Array<{ name: string; id: string }> {
  if (node.type !== 'INSTANCE') return [];
  const out: Array<{ name: string; id: string }> = [];
  const props = peek(node, 'componentProperties') as ComponentProperties | undefined;
  if (props) {
    for (const name of Object.keys(props)) {
      const id = aliasId(boundOf(props[name]).value);
      if (id !== null) out.push({ name, id });
    }
  }
  return out;
}

type Segment = Pick<StyledTextSegment, 'start' | 'end' | 'fills' | 'fillStyleId' | 'textStyleId' | 'boundVariables'>;

/** Runs of text that look the same. Only read when a layer mixes styles or carries bindings, since it is slow. */
function segmentsOf(node: TextNode): Segment[] {
  return node.getStyledTextSegments(['fills', 'fillStyleId', 'textStyleId', 'boundVariables']) as unknown as Segment[];
}

function hasMixedText(node: TextNode): boolean {
  return node.fills === figma.mixed || node.fillStyleId === figma.mixed || node.textStyleId === figma.mixed;
}
const hasTextBinding = (bound: Bound): boolean => TEXT_FIELDS.some((f) => bound[f] !== undefined) || bound.textRangeFills !== undefined;

/** Every variable and style a layer uses, one entry per place. Paints that belong to a style count for the style. */
export function readUses(node: SceneNode): Use[] {
  const out: Use[] = [];
  const add = (kind: Use['kind'], id: unknown, place: Place, field?: string) => {
    if (typeof id === 'string' && id !== '') out.push({ kind, id, place, field });
  };
  const addAll = (data: unknown, place: Place) => {
    if (Array.isArray(data) && data.length > 0) for (const id of usesIn(data).variables) add('variable', id, place);
  };
  const bound = boundOf(node);
  const mixedText = node.type === 'TEXT' && hasMixedText(node);

  const fillStyle = peek(node, 'fillStyleId');
  if (!mixedText) {
    if (typeof fillStyle === 'string' && fillStyle !== '') add('style', fillStyle, 'fill');
    else addAll(peek(node, 'fills'), 'fill');
  }
  const strokeStyle = peek(node, 'strokeStyleId');
  if (typeof strokeStyle === 'string' && strokeStyle !== '') add('style', strokeStyle, 'stroke');
  else addAll(peek(node, 'strokes'), 'stroke');
  const effectStyle = peek(node, 'effectStyleId');
  if (typeof effectStyle === 'string' && effectStyle !== '') add('style', effectStyle, 'effect');
  else addAll(peek(node, 'effects'), 'effect');
  const gridStyle = peek(node, 'gridStyleId');
  if (typeof gridStyle === 'string' && gridStyle !== '') add('style', gridStyle, 'grid');
  else addAll(peek(node, 'layoutGrids'), 'grid');

  for (const field of Object.keys(bound)) if (FIELD_PLACE[field]) add('variable', aliasId(bound[field]), FIELD_PLACE[field], field);
  for (const tie of propertyTies(node)) add('variable', tie.id, 'component', tie.name);

  if (node.type === 'TEXT') {
    if (mixedText || hasTextBinding(bound)) {
      const seen = new Set<string>();
      const once = (kind: Use['kind'], id: unknown, place: Place, field?: string) => {
        const key = `${kind}${String(id)}${place}${field || ''}`;
        if (!seen.has(key)) add(kind, id, place, field);
        seen.add(key);
      };
      for (const s of segmentsOf(node)) {
        if (mixedText) {
          if (s.fillStyleId) once('style', s.fillStyleId, 'fill');
          else for (const id of usesIn(s.fills).variables) once('variable', id, 'fill');
        }
        if (s.textStyleId) once('style', s.textStyleId, 'text');
        else for (const f of TEXT_FIELDS) once('variable', aliasId((s.boundVariables as Bound | undefined || {})[f]), 'text', f);
      }
    } else add('style', node.textStyleId, 'text');
  }

  const reactions = peek(node, 'reactions');
  addAll(reactions, 'prototype');
  if (node.type === 'COMPONENT_SET' || (node.type === 'COMPONENT' && (!node.parent || node.parent.type !== 'COMPONENT_SET'))) {
    const defs = peek(node, 'componentPropertyDefinitions') as ComponentPropertyDefinitions | undefined;
    if (defs) for (const name of Object.keys(defs)) add('variable', aliasId(boundOf(defs[name]).defaultValue), 'component');
  }
  // Easing and timing variables, and any value inside a motion track.
  for (const key of ['animations', 'manualKeyframeTracks']) {
    const data = peek(node, key);
    if (typeof data === 'object' && data !== null) for (const id of usesIn(data).variables) add('variable', id, 'motion');
  }
  return out;
}

/** Walks layers in document order. `inside` is true for the layers within an instance, not the instance itself. */
export async function eachLayer(roots: ReadonlyArray<SceneNode>, visit: (node: SceneNode, inside: boolean) => void | Promise<void>, tick?: (seen: number) => void): Promise<number> {
  const stack: Array<{ node: SceneNode; inside: boolean }> = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push({ node: roots[i], inside: insideInstance(roots[i]) });
  let seen = 0;
  while (stack.length > 0) {
    const { node, inside } = stack.pop() as { node: SceneNode; inside: boolean };
    if (++seen % 300 === 0) {
      if (tick) tick(seen);
      await pause();
    }
    const work = visit(node, inside);
    if (work) await work;
    if (!node.removed && 'children' in node) {
      const kids = node.children;
      const locked = inside || node.type === 'INSTANCE';
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], inside: locked });
    }
  }
  return seen;
}

// ---------------------------------------------------------------------------------------------
// Changing
// ---------------------------------------------------------------------------------------------

export interface Swap {
  /** Old variable id to the new one. Null detaches and keeps the value the layer shows. */
  variables: Map<string, Variable | null>;
  /** Old style id to the new one. '' detaches and keeps the look. */
  styles: Map<string, string>;
}

export interface SwapTally {
  /** Places changed. */
  changed: number;
  layers: number;
  missingFonts: number;
  failed: number;
  /** Interactions that need a variable and so cannot be detached from it. */
  kept: number;
}
export const newTally = (): SwapTally => ({ changed: 0, layers: 0, missingFonts: 0, failed: 0, kept: 0 });

/**
 * Paints with their variables replaced, or null when none of them uses one that is. Figma reads a tied paint back with
 * the colour and opacity it shows, so letting go of the variable is enough to keep the look.
 */
export function swapPaints(paints: ReadonlyArray<Paint>, swap: Swap): Paint[] | null {
  let changed = false;
  const out: Paint[] = [];
  for (const paint of paints) {
    if (paint.type === 'SOLID') {
      const id = aliasId(boundOf(paint).color);
      const next = id === null ? undefined : swap.variables.get(id);
      if (id === null || next === undefined) {
        out.push(paint);
        continue;
      }
      changed = true;
      out.push(figma.variables.setBoundVariableForPaint(paint, 'color', next));
      continue;
    }
    if ('gradientStops' in paint && paint.gradientStops.some((s) => swap.variables.has(aliasId(boundOf(s).color) || ''))) {
      const stops: ColorStop[] = [];
      for (const stop of paint.gradientStops) {
        const id = aliasId(boundOf(stop).color);
        const next = id === null ? undefined : swap.variables.get(id);
        if (id === null || next === undefined) stops.push(stop);
        else if (next) stops.push({ position: stop.position, color: stop.color, boundVariables: { color: figma.variables.createVariableAlias(next) } });
        else stops.push({ position: stop.position, color: stop.color });
      }
      changed = true;
      out.push(Object.assign({}, paint, { gradientStops: stops }));
      continue;
    }
    out.push(paint);
  }
  return changed ? out : null;
}

export function swapEffects(effects: ReadonlyArray<Effect>, swap: Swap): Effect[] | null {
  let changed = false;
  const out: Effect[] = [];
  for (const effect of effects) {
    let e = effect;
    for (const field of EFFECT_FIELDS) {
      const id = aliasId(boundOf(e)[field]);
      const next = id === null ? undefined : swap.variables.get(id);
      if (id === null || next === undefined) continue;
      changed = true;
      e = figma.variables.setBoundVariableForEffect(e, field, next);
    }
    out.push(e);
  }
  return changed ? out : null;
}

export function swapGrids(grids: ReadonlyArray<LayoutGrid>, swap: Swap): LayoutGrid[] | null {
  let changed = false;
  const out = grids.map((grid) => {
    let g = grid;
    for (const field of GRID_FIELDS) {
      const id = aliasId(boundOf(g)[field]);
      const next = id === null ? undefined : swap.variables.get(id);
      if (next === undefined) continue;
      changed = true;
      g = figma.variables.setBoundVariableForLayoutGrid(g, field, next);
    }
    return g;
  });
  return changed ? out : null;
}

/** A font variable needs the font it stands for before it can be set. */
async function loadBoundFont(node: TextNode, field: VariableBindableTextField, variable: Variable, start: number, end: number): Promise<void> {
  if (field !== 'fontFamily' && field !== 'fontStyle') return;
  const font = node.getRangeFontName(start, end);
  const { value } = variable.resolveForConsumer(node);
  if (font === figma.mixed || typeof value !== 'string') return;
  await figma.loadFontAsync(field === 'fontFamily' ? { family: value, style: font.style } : { family: font.family, style: value });
}

interface TextRun {
  start: number;
  end: number;
  id: string | null;
}

type TiedText = Pick<Segment, 'start' | 'end' | 'textStyleId' | 'boundVariables'>;

/** One read serves every setting: on a page full of text this is most of the time a swap takes. */
const tiesOf = (node: TextNode): ReadonlyArray<TiedText> => node.getStyledTextSegments(['textStyleId', 'boundVariables']) as unknown as TiedText[];

/** Neighbouring characters that follow the same variable for one setting. Characters with a text style follow the style. */
function runsOf(segments: ReadonlyArray<TiedText>, field: VariableBindableTextField): TextRun[] {
  const out: TextRun[] = [];
  for (const s of segments) {
    const id = s.textStyleId ? null : aliasId(((s.boundVariables || {}) as Bound)[field]);
    const last = out[out.length - 1];
    if (last && last.id === id) last.end = s.end;
    else out.push({ start: s.start, end: s.end, id });
  }
  return out;
}

const isParagraph = (field: VariableBindableTextField): boolean => field === 'paragraphSpacing' || field === 'paragraphIndent';

/** Ties a run of characters to a variable, or lets go of the one it has and keeps the value. */
async function tieRun(node: TextNode, field: VariableBindableTextField, run: TextRun, next: Variable | null): Promise<void> {
  if (!isParagraph(field)) {
    if (next) await loadBoundFont(node, field, next, run.start, run.end);
    node.setRangeBoundVariable(run.start, run.end, field, next);
    return;
  }
  // One paragraph at a time, and without its line break: written up to and including that, the next paragraph changes too.
  const text = node.characters;
  for (let start = run.start; start < run.end; ) {
    const at = text.indexOf('\n', start);
    const stop = at === -1 || at >= run.end ? run.end : at;
    const end = Math.max(stop, start + 1);
    if (next) node.setRangeBoundVariable(start, end, field, next);
    // Figma ignores a request to let go of a paragraph setting on part of a layer. Writing the value it has does it.
    else if (field === 'paragraphSpacing') node.setRangeParagraphSpacing(start, end, node.getRangeParagraphSpacing(start, end) as number);
    else node.setRangeParagraphIndent(start, end, node.getRangeParagraphIndent(start, end) as number);
    start = stop + 1;
  }
}

/** Swaps the text settings of one layer, then checks every run against what was asked for. */
async function swapText(node: TextNode, swap: Swap, tally: SwapTally, only?: string): Promise<number> {
  const tied = boundOf(node);
  const start = tiesOf(node);
  const wanted = new Map<VariableBindableTextField, TextRun[]>();
  let changed = 0;
  for (const field of TEXT_FIELDS) {
    if (tied[field] === undefined) continue;
    let touched = 0;
    const runs = runsOf(start, field).map((run) => {
      const next = run.id === null || (only && only !== field) ? undefined : swap.variables.get(run.id);
      if (next === undefined) return run;
      touched++;
      return { start: run.start, end: run.end, id: next && next.id };
    });
    // Writing one paragraph setting on part of a layer can drop the other one's tie, so both are looked after.
    if (touched > 0 || isParagraph(field)) wanted.set(field, runs);
    changed += touched;
  }
  if (changed === 0) return 0;
  const find = async (id: string | null): Promise<Variable | null> => (id === null ? null : figma.variables.getVariableByIdAsync(id));

  for (const [field, runs] of Array.from(wanted)) {
    const whole = runs.length === 1;
    // One call for all characters also reaches instances whose text has a colour of its own. And a paragraph that lets
    // go falls back to the tie the layer itself has, so that one goes first.
    if (!whole && !(isParagraph(field) && runs.some((run) => run.id === null))) continue;
    try {
      const next = whole ? await find(runs[0].id) : null;
      if (next) await loadBoundFont(node, field, next, runs[0].start, runs[0].end);
      node.setBoundVariable(field, next);
    } catch (_err) {
      // The check below tries it run by run, and counts what still fails.
    }
  }
  for (let round = 0; round < 3; round++) {
    let off = 0;
    const segments = tiesOf(node);
    for (const [field, runs] of Array.from(wanted)) {
      const now = runsOf(segments, field);
      // From the end, so that a change never moves the runs still to come.
      for (const run of runs.slice().reverse()) {
        if (now.some((r) => r.id === run.id && r.start <= run.start && r.end >= run.end)) continue;
        off++;
        try {
          const next = await find(run.id);
          if (next || run.id === null) await tieRun(node, field, run, next);
        } catch (_err) {
          // Counted below when the last round still finds it.
        }
      }
    }
    if (off === 0) return changed;
    if (round === 2) {
      const left = Math.min(off, changed);
      tally.failed += left;
      return changed - left;
    }
  }
  return changed;
}

/** Applies a swap to one layer, or to one setting of it. Returns how many places changed; what did not work is in the tally. */
export async function swapOn(node: SceneNode, swap: Swap, tally: SwapTally, only?: Part): Promise<number> {
  const uses = readUses(node).filter((u) => (u.kind === 'style' ? swap.styles.has(u.id) : swap.variables.has(u.id)) && (!only || (u.place === only.place && u.field === only.field)));
  if (uses.length === 0) return 0;
  const places = new Set(uses.map((u) => u.place));
  let changed = 0;
  const attempt = async (work: () => Promise<number> | number) => {
    try {
      changed += await work();
    } catch (_err) {
      tally.failed++;
    }
  };
  // Changing how characters look needs their fonts. The rest of a text layer does not.
  if (node.type === 'TEXT' && (places.has('text') || places.has('fill') || places.has('stroke') || places.has('content'))) {
    let ok = false;
    try {
      ok = await loadFonts(node);
    } catch (_err) {
      ok = false;
    }
    if (!ok) {
      tally.missingFonts++;
      return 0;
    }
  }

  const text = node.type === 'TEXT' && (hasMixedText(node) || hasTextBinding(boundOf(node))) ? node : null;
  const mixed = text !== null && hasMixedText(text);
  if (places.has('fill') && !mixed && 'fills' in node) {
    await attempt(async () => {
      const style = node.fillStyleId;
      const paints = node.fills as ReadonlyArray<Paint>;
      const next = typeof style === 'string' ? swap.styles.get(style) : undefined;
      if (next !== undefined) {
        await node.setFillStyleIdAsync(next);
        if (next === '') node.fills = paints.slice();
        return 1;
      }
      const swapped = swapPaints(paints, swap);
      if (!swapped) return 0;
      node.fills = swapped;
      return 1;
    });
  }
  if (places.has('stroke') && 'strokes' in node) {
    await attempt(async () => {
      const paints = node.strokes;
      const next = swap.styles.get(node.strokeStyleId);
      if (next !== undefined) {
        await node.setStrokeStyleIdAsync(next);
        if (next === '') node.strokes = paints.slice();
        return 1;
      }
      const swapped = swapPaints(paints, swap);
      if (!swapped) return 0;
      node.strokes = swapped;
      return 1;
    });
  }
  if (places.has('effect') && 'effects' in node) {
    await attempt(async () => {
      const effects = node.effects;
      const next = 'effectStyleId' in node ? swap.styles.get(node.effectStyleId) : undefined;
      if (next !== undefined) {
        await node.setEffectStyleIdAsync(next);
        if (next === '') node.effects = effects.slice();
        return 1;
      }
      const swapped = swapEffects(effects, swap);
      if (!swapped) return 0;
      node.effects = swapped;
      return 1;
    });
  }
  if (places.has('grid') && 'layoutGrids' in node) {
    await attempt(async () => {
      const grids = node.layoutGrids;
      const next = 'gridStyleId' in node ? swap.styles.get(node.gridStyleId) : undefined;
      if (next !== undefined) {
        await node.setGridStyleIdAsync(next);
        if (next === '') node.layoutGrids = grids.slice();
        return 1;
      }
      const swapped = swapGrids(grids, swap);
      if (!swapped) return 0;
      node.layoutGrids = swapped;
      return 1;
    });
  }

  if (node.type === 'TEXT' && (places.has('text') || (mixed && places.has('fill')))) {
    if (!text) {
      await attempt(async () => {
        const next = typeof node.textStyleId === 'string' ? swap.styles.get(node.textStyleId) : undefined;
        if (next === undefined) return 0;
        await node.setTextStyleIdAsync(next);
        return 1;
      });
    } else {
      // From the end, so that a run that splits or joins does not move the ones still to come. Figma's list is frozen.
      const styles = swap.styles.size > 0 && !(only && only.field);
      const segments = styles || (mixed && places.has('fill')) ? segmentsOf(node).slice().reverse() : [];
      for (const s of segments) {
        await attempt(async () => {
          let n = 0;
          const style = s.textStyleId && places.has('text') ? swap.styles.get(s.textStyleId) : undefined;
          if (style !== undefined) {
            await node.setRangeTextStyleIdAsync(s.start, s.end, style);
            n++;
          }
          if (!mixed || !places.has('fill')) return n;
          const fill = s.fillStyleId ? swap.styles.get(s.fillStyleId) : undefined;
          if (fill !== undefined) {
            await node.setRangeFillStyleIdAsync(s.start, s.end, fill);
            if (fill === '') node.setRangeFills(s.start, s.end, s.fills as Paint[]);
            return n + 1;
          }
          const swapped = s.fillStyleId ? null : swapPaints(s.fills, swap);
          if (!swapped) return n;
          node.setRangeFills(s.start, s.end, swapped);
          return n + 1;
        });
      }
      if (places.has('text') && !(only && !only.field)) await attempt(() => swapText(node, swap, tally, only && only.field));
    }
  }

  const bound = boundOf(node);
  for (const field of Object.keys(bound)) {
    if (!FIELD_PLACE[field] || (only && only.field !== field)) continue;
    const id = aliasId(bound[field]);
    const next = id === null ? undefined : swap.variables.get(id);
    if (next === undefined) continue;
    await attempt(() => {
      node.setBoundVariable(field as VariableBindableNodeField, next);
      return 1;
    });
  }
  if (node.type === 'INSTANCE' && places.has('component')) {
    for (const { name, id } of propertyTies(node)) {
      const next = only && only.field !== name ? undefined : swap.variables.get(id);
      if (next === undefined) continue;
      await attempt(() => {
        node.setProperties({ [name]: next ? figma.variables.createVariableAlias(next) : node.componentProperties[name].value });
        return 1;
      });
    }
  }
  if ((node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') && places.has('component')) {
    const defs = node.componentPropertyDefinitions;
    for (const name of Object.keys(defs)) {
      const id = aliasId(boundOf(defs[name]).defaultValue);
      const next = id === null ? undefined : swap.variables.get(id);
      if (next === undefined) continue;
      await attempt(() => {
        node.editComponentProperty(name, { defaultValue: next ? figma.variables.createVariableAlias(next) : defs[name].defaultValue });
        return 1;
      });
    }
  }
  if (places.has('prototype') && 'reactions' in node) {
    const { data, changed: any } = mapReactions(node.reactions, {
      variable: (id) => {
        const next = swap.variables.get(id);
        return next ? next.id : id;
      },
    });
    if (any) {
      await attempt(async () => {
        await node.setReactionsAsync(data as Reaction[]);
        return 1;
      });
    } else tally.kept++;
  }
  // Motion tracks can be read but not written back whole, so they stay as they are and are counted.
  if (places.has('motion')) tally.kept++;

  if (changed > 0) {
    tally.changed += changed;
    tally.layers++;
  }
  return changed;
}

export interface DefinitionTally {
  styles: number;
  variables: number;
  failed: number;
}

/** Points local styles and local variables that use a replaced variable at the new one. */
export async function swapInDefinitions(swap: Swap, skipVariables: ReadonlySet<string>): Promise<DefinitionTally> {
  const tally: DefinitionTally = { styles: 0, variables: 0, failed: 0 };
  const attempt = async (count: 'styles' | 'variables', work: () => Promise<boolean> | boolean) => {
    try {
      if (await work()) tally[count]++;
    } catch (_err) {
      tally.failed++;
    }
  };
  for (const style of await figma.getLocalPaintStylesAsync()) {
    await attempt('styles', () => {
      const paints = swapPaints(style.paints, swap);
      if (paints) style.paints = paints;
      return paints !== null;
    });
  }
  for (const style of await figma.getLocalEffectStylesAsync()) {
    await attempt('styles', () => {
      const effects = swapEffects(style.effects, swap);
      if (effects) style.effects = effects;
      return effects !== null;
    });
  }
  for (const style of await figma.getLocalGridStylesAsync()) {
    await attempt('styles', () => {
      const grids = swapGrids(style.layoutGrids, swap);
      if (grids) style.layoutGrids = grids;
      return grids !== null;
    });
  }
  for (const style of await figma.getLocalTextStylesAsync()) {
    await attempt('styles', async () => {
      const bound = boundOf(style);
      let any = false;
      for (const field of TEXT_FIELDS) {
        const id = aliasId(bound[field]);
        const next = id === null ? undefined : swap.variables.get(id);
        if (next === undefined) continue;
        if (!any) await figma.loadFontAsync(style.fontName);
        style.setBoundVariable(field, next);
        any = true;
      }
      return any;
    });
  }
  for (const variable of await figma.variables.getLocalVariablesAsync()) {
    if (skipVariables.has(variable.id)) continue;
    const values = variable.valuesByMode;
    for (const mode of Object.keys(values)) {
      // Never a loop: a variable is not pointed at itself.
      const next = (id: string): Variable | null => {
        const v = swap.variables.get(id);
        return v && v.id !== variable.id ? v : null;
      };
      if (!usesIn(values[mode]).variables.some((id) => next(id) !== null)) continue;
      await attempt('variables', () => {
        variable.setValueForMode(mode, repoint(values[mode], next));
        return true;
      });
    }
  }
  return tally;
}
