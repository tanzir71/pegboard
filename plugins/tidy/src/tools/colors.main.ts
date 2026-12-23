// Colours, sandbox side: lists every colour in a scope, says what a replacement would change, and replaces.
import { hexToRgb, rgbToHex, type RGB, type RGBA } from '@ofp/shared';
import { emit, pause } from '@ofp/sandbox';
import { changeMap, colorTally, type ColorChange, type ColorPlace, type ColorTarget, type ColorUse } from '../lib/colors';
import { instanceLookup, outermost, overrideLookup, scopePages, selectAcross, type PageRoots, type Scope } from '../sandbox';

/** Something a colour can be replaced with: a colour style or variable of this file, or a library one it already uses. */
export interface ColorLink {
  kind: 'style' | 'variable';
  id: string;
  name: string;
  hex: string;
  opacity: number;
  remote: boolean;
  /** The variable's collection. */
  collection?: string;
}

export interface ColorScan {
  scope: Scope;
  colors: ColorUse[];
  layers: number;
  pages: number;
  links: ColorLink[];
  /** The selected layers, so later calls work on the same ones after the selection has changed. */
  roots: string[];
  /** Vectors with several fills at once. Their colours are not read. */
  mixedVectors: number;
}

export interface ColorQuery {
  scope: Scope;
  roots?: string[];
}

export interface ColorReplaceQuery extends ColorQuery {
  changes: ColorChange[];
  /** Leave the opacity of every fill as it is. Without it, colours get the target's opacity. */
  keepOpacity: boolean;
  /** Uses that come from a style or variable: change that style or variable, unlink them and replace, or leave them. */
  linked: 'source' | 'replace' | 'leave';
  /** Also change layers inside instances that follow their main component, as an override. */
  instances: boolean;
}

export interface ColorPlan {
  /** Fills, strokes, text runs, effects and gradient stops that change. */
  uses: number;
  layers: number;
  /** Local styles and variables that change, which changes everything that uses them, on every page. */
  styles: string[];
  variables: string[];
  /** Uses that follow a changed style or variable. */
  following: number;
  /** Uses left alone because their style or variable comes from a library, or because linked colours stay. */
  linkedLeft: number;
  /** Uses inside instances left to their main component. */
  inInstances: number;
  /** Uses that get the plain colour, because a style or variable cannot be put there. */
  loose: number;
  failed: number;
}

type Paints = ReadonlyArray<Paint>;

const hexOf = (c: RGB | RGBA): string => rgbToHex({ r: c.r, g: c.g, b: c.b });
const rgbOf = (hex: string): RGB => {
  const c = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
  return { r: c.r, g: c.g, b: c.b };
};
const alias = (bound: { color?: VariableAlias } | undefined): string => (bound && bound.color ? bound.color.id : '');

/** One stretch of paints: a layer's fills or strokes, or a run of text with its own fills. */
interface PaintRun {
  paints: Paints;
  styleId: string;
  start: number;
  end: number;
}

function fillRuns(node: SceneNode): PaintRun[] | null {
  if (!('fills' in node)) return [];
  if (node.type === 'TEXT') {
    if (node.fills === figma.mixed || node.fillStyleId === figma.mixed) {
      return node.getStyledTextSegments(['fills', 'fillStyleId']).map((s) => ({ paints: s.fills, styleId: s.fillStyleId, start: s.start, end: s.end }));
    }
    return [{ paints: node.fills, styleId: node.fillStyleId, start: -1, end: -1 }];
  }
  const fills = node.fills;
  if (fills === figma.mixed) return null;
  const styleId = 'fillStyleId' in node ? node.fillStyleId : '';
  return [{ paints: fills, styleId: typeof styleId === 'string' ? styleId : '', start: -1, end: -1 }];
}

const strokeRun = (node: SceneNode): PaintRun | null => ('strokes' in node && node.strokes.length > 0 ? { paints: node.strokes, styleId: 'strokeStyleId' in node ? node.strokeStyleId : '', start: -1, end: -1 } : null);

/** Every colour in a list of paints, with the variable it comes from. */
function eachColor(paints: Paints, visit: (hex: string, gradient: boolean, variableId: string) => void): void {
  for (const paint of paints) {
    if (paint.type === 'SOLID') visit(hexOf(paint.color), false, alias(paint.boundVariables));
    else if ('gradientStops' in paint) for (const stop of paint.gradientStops) visit(hexOf(stop.color), true, alias(stop.boundVariables));
  }
}

/** The colour fields an effect can have. Two-tone noise has a second one. */
function eachEffectColor(effect: Effect, visit: (hex: string, field: 'color' | 'secondaryColor', variableId: string) => void): void {
  if ('color' in effect && effect.color) visit(hexOf(effect.color), 'color', 'boundVariables' in effect ? alias(effect.boundVariables as { color?: VariableAlias }) : '');
  if ('secondaryColor' in effect && effect.secondaryColor) visit(hexOf(effect.secondaryColor), 'secondaryColor', '');
}

async function rootsOf(p: ColorQuery): Promise<PageRoots[]> {
  if (p.scope !== 'selection' || !p.roots) return scopePages(p.scope, 'colors.progress');
  const roots: SceneNode[] = [];
  for (const id of p.roots) {
    const node = await figma.getNodeByIdAsync(id);
    if (node && !node.removed && node.type !== 'PAGE' && node.type !== 'DOCUMENT') roots.push(node as SceneNode);
  }
  return [{ page: figma.currentPage, roots: outermost(roots) }];
}

/** Call `each` for every layer in the scope, a parent before what is inside it. */
async function eachLayer(p: ColorQuery, each: (node: SceneNode) => void): Promise<{ layers: number; pages: number; roots: string[] }> {
  const pages = await rootsOf(p);
  let layers = 0;
  for (const { roots } of pages) {
    const stack: SceneNode[] = roots.slice().reverse();
    while (stack.length > 0) {
      const node = stack.pop() as SceneNode;
      each(node);
      if ('children' in node) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
      if (++layers % 500 === 0) {
        emit('colors.progress', { scanned: layers });
        await pause();
      }
    }
  }
  return { layers, pages: pages.length, roots: p.scope === 'selection' ? pages[0].roots.map((node) => node.id) : [] };
}

/** Looks a style or variable up once. */
function links() {
  const styles = new Map<string, BaseStyle | null>();
  const variables = new Map<string, Variable | null>();
  return {
    style: async (id: string): Promise<BaseStyle | null> => {
      if (!styles.has(id)) styles.set(id, await figma.getStyleByIdAsync(id));
      return styles.get(id) || null;
    },
    variable: async (id: string): Promise<Variable | null> => {
      if (!variables.has(id)) variables.set(id, await figma.variables.getVariableByIdAsync(id));
      return variables.get(id) || null;
    },
  };
}

const isColor = (value: VariableValue | undefined): value is RGBA => typeof value === 'object' && value !== null && 'r' in value;
const isAlias = (value: VariableValue | undefined): value is VariableAlias => typeof value === 'object' && value !== null && 'type' in value && value.type === 'VARIABLE_ALIAS';

/** The colour a variable has in the default mode, through other variables if need be. */
async function variableColor(variable: Variable, find: ReturnType<typeof links>, modes: Record<string, string>): Promise<RGBA | null> {
  let current: Variable | null = variable;
  for (let hops = 0; current && hops < 10; hops++) {
    const own: Variable = current;
    const mode = modes[own.variableCollectionId];
    const value: VariableValue | undefined = own.valuesByMode[mode in own.valuesByMode ? mode : Object.keys(own.valuesByMode)[0]];
    if (isColor(value)) return value;
    current = isAlias(value) ? await find.variable(value.id) : null;
  }
  return null;
}

const paintOf = (style: BaseStyle): SolidPaint | null => {
  const paints = (style as PaintStyle).paints;
  return paints && paints.length === 1 && paints[0].type === 'SOLID' ? paints[0] : null;
};

/** What a replacement could go to: the file's own styles and variables, and the library ones already in use. */
async function linkList(usedStyles: Set<string>, usedVariables: Set<string>): Promise<ColorLink[]> {
  const find = links();
  const out: ColorLink[] = [];
  const styles: BaseStyle[] = await figma.getLocalPaintStylesAsync();
  const own = new Set<string>(styles.map((s) => s.id));
  for (const id of Array.from(usedStyles)) {
    const style = own.has(id) ? null : await find.style(id);
    if (style && style.type === 'PAINT') styles.push(style);
  }
  for (const style of styles) {
    const paint = paintOf(style);
    if (paint) out.push({ kind: 'style', id: style.id, name: style.name, hex: hexOf(paint.color), opacity: paint.opacity === undefined ? 1 : paint.opacity, remote: style.remote });
  }
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const modes: Record<string, string> = {};
  const names: Record<string, string> = {};
  for (const c of collections) {
    modes[c.id] = c.defaultModeId;
    names[c.id] = c.name;
  }
  const variables = await figma.variables.getLocalVariablesAsync('COLOR');
  const mine = new Set<string>(variables.map((v) => v.id));
  for (const id of Array.from(usedVariables)) {
    const variable = mine.has(id) ? null : await find.variable(id);
    if (variable && variable.resolvedType === 'COLOR') variables.push(variable);
  }
  for (const variable of variables) {
    const color = await variableColor(variable, find, modes);
    if (color) out.push({ kind: 'variable', id: variable.id, name: variable.name, hex: hexOf(color), opacity: color.a === undefined ? 1 : color.a, remote: variable.remote, collection: names[variable.variableCollectionId] || 'Library' });
  }
  return out;
}

/** The changes of one layer, worked out before anything is touched. */
interface Job {
  node: SceneNode;
  followed: boolean;
  uses: number;
  loose: number;
  steps: Array<() => Promise<void> | void>;
  /** Whether the layer still has the old colours. A layer in an instance may have followed its component by now. */
  due: () => boolean;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Work out a replacement, and carry it out when `apply` is set. One path for both, so the numbers in the panel are the result. */
async function run(p: ColorReplaceQuery, apply: boolean): Promise<ColorPlan> {
  const to = changeMap(p.changes);
  if (p.changes.length === 0) throw new Error('Pick a colour to replace.');
  const plan: ColorPlan = { uses: 0, layers: 0, styles: [], variables: [], following: 0, linkedLeft: 0, inInstances: 0, loose: 0, failed: 0 };
  const find = links();
  const instanceOf = instanceLookup();
  const overridden = overrideLookup();

  // The styles and variables colours go to.
  const targets: Record<string, Variable> = {};
  for (const change of p.changes) {
    const target = change.to;
    if (target.kind === 'variable') {
      const variable = await find.variable(target.id);
      if (!variable) throw new Error('That variable no longer exists. Pick another one.');
      targets[target.id] = variable;
    } else if (target.kind === 'style' && !(await find.style(target.id))) {
      throw new Error('That style no longer exists. Pick another one.');
    }
  }

  const remote = new Map<string, boolean>();
  const sources = { styles: new Set<string>(), variables: new Set<string>() };
  const usedStyles = new Set<string>();
  const usedVariables = new Set<string>();
  const jobs: Job[] = [];

  /** What happens to one use. null leaves it. */
  const decide = (hex: string, styleId: string, variableId: string): { target: ColorTarget } | null => {
    const target = to(hex);
    if (!target) return null;
    if (!styleId && !variableId) return { target };
    if (p.linked === 'leave') {
      plan.linkedLeft++;
      return null;
    }
    // Changing the source only makes sense when the new thing is a plain colour.
    if (p.linked === 'source' && target.kind === 'color') {
      const id = styleId || variableId;
      if (remote.get(id)) plan.linkedLeft++;
      else {
        (styleId ? sources.styles : sources.variables).add(id);
        plan.following++;
      }
      return null;
    }
    return { target };
  };

  /** The paints after the change, how many colours changed, and how many could not take the style or variable. */
  const recolor = (paints: Paints, styleId: string): { paints: Paint[]; uses: number; loose: number; style: string } | null => {
    let uses = 0;
    let loose = 0;
    let style = '';
    const next = paints.map((paint): Paint => {
      if (paint.type === 'SOLID') {
        const hit = decide(hexOf(paint.color), styleId, alias(paint.boundVariables));
        if (!hit) return paint;
        uses++;
        const target = hit.target;
        const opacity = p.keepOpacity ? (paint.opacity === undefined ? 1 : paint.opacity) : target.kind === 'color' ? 1 : target.opacity;
        const { boundVariables: _bound, ...rest } = paint;
        const plain: SolidPaint = { ...rest, color: rgbOf(target.hex), opacity };
        // A bound paint takes the variable's opacity, so it is only bound when that changes nothing.
        if (target.kind === 'variable') {
          if (Math.abs(opacity - target.opacity) < 0.005) return figma.variables.setBoundVariableForPaint(plain, 'color', targets[target.id]);
          loose++;
        }
        if (target.kind === 'style') {
          // A style replaces the whole list, with the opacity the style has.
          if (paints.length === 1 && Math.abs(opacity - target.opacity) < 0.005 && paint.visible !== false) style = target.id;
          else loose++;
        }
        return plain;
      }
      if (!('gradientStops' in paint)) return paint;
      let touched = false;
      const stops = paint.gradientStops.map((stop): ColorStop => {
        const hit = decide(hexOf(stop.color), styleId, alias(stop.boundVariables));
        if (!hit) return stop;
        uses++;
        touched = true;
        const target = hit.target;
        const a = p.keepOpacity ? stop.color.a : target.kind === 'color' ? 1 : target.opacity;
        const color = { ...rgbOf(target.hex), a };
        if (target.kind === 'variable' && Math.abs(a - target.opacity) < 0.005) return { position: stop.position, color, boundVariables: { color: figma.variables.createVariableAlias(targets[target.id]) } };
        if (target.kind !== 'color') loose++;
        return { position: stop.position, color };
      });
      return touched ? { ...paint, gradientStops: stops } : paint;
    });
    return uses > 0 ? { paints: next, uses, loose, style } : null;
  };

  const recolorEffects = (effects: ReadonlyArray<Effect>, styleId: string): { effects: Effect[]; uses: number; loose: number } | null => {
    let uses = 0;
    let loose = 0;
    const next = effects.map((effect): Effect => {
      let out: Effect = effect;
      eachEffectColor(effect, (hex, field, variableId) => {
        const hit = decide(hex, styleId, variableId);
        if (!hit) return;
        uses++;
        const target = hit.target;
        const old = (effect as unknown as Record<string, RGBA>)[field];
        const a = p.keepOpacity ? old.a : target.kind === 'color' ? 1 : target.opacity;
        out = { ...out, [field]: { ...rgbOf(target.hex), a } } as Effect;
        if (variableId) out = figma.variables.setBoundVariableForEffect(out, 'color', null);
        if (target.kind === 'variable' && field === 'color' && Math.abs(a - target.opacity) < 0.005) out = figma.variables.setBoundVariableForEffect(out, 'color', targets[target.id]);
        else if (target.kind !== 'color') loose++;
      });
      return out;
    });
    return uses > 0 ? { effects: next, uses, loose } : null;
  };

  // First the layers that have one of the colours, and which styles and variables those come from. Only these are
  // worked out below, which is what keeps a page of ten thousand layers quick.
  const layers: SceneNode[] = [];
  await eachLayer(p, (node) => {
    let hit = false;
    const note = (hex: string, styleId: string, variableId: string) => {
      if (!to(hex)) return;
      hit = true;
      if (styleId) usedStyles.add(styleId);
      else if (variableId) usedVariables.add(variableId);
    };
    for (const r of fillRuns(node) || []) eachColor(r.paints, (hex, _gradient, variableId) => note(hex, r.styleId, variableId));
    const stroke = strokeRun(node);
    if (stroke) eachColor(stroke.paints, (hex, _gradient, variableId) => note(hex, stroke.styleId, variableId));
    if ('effects' in node) for (const effect of node.effects) eachEffectColor(effect, (hex, _field, variableId) => note(hex, node.effectStyleId, variableId));
    if (hit) layers.push(node);
  });
  for (const id of Array.from(usedStyles)) {
    const style = await find.style(id);
    remote.set(id, !style || style.remote);
  }
  for (const id of Array.from(usedVariables)) {
    const variable = await find.variable(id);
    remote.set(id, !variable || variable.remote);
  }

  // Then every one of them, still without touching any.
  for (let i = 0; i < layers.length; i++) {
    const node = layers[i];
    const instance = instanceOf(node);
    const job: Job = { node, followed: false, uses: 0, loose: 0, steps: [], due: () => true };
    const checks: Array<() => boolean> = [];
    /** A colour inside an instance that nobody changed there belongs to the main component. */
    const follows = (fields: string[]): boolean => instance !== null && !overridden(instance, node.id, fields);
    const leave = (count: number): void => {
      plan.inInstances += count;
    };
    // The counters of `decide` only count for layers that are looked at for real.
    const before = { linkedLeft: plan.linkedLeft, following: plan.following };
    const attempt = <T extends { uses: number }>(fields: string[], work: () => T | null): T | null => {
      const inherited = follows(fields);
      const result = work();
      if (inherited && !p.instances) {
        plan.linkedLeft = before.linkedLeft;
        plan.following = before.following;
        if (result) leave(result.uses);
        return null;
      }
      before.linkedLeft = plan.linkedLeft;
      before.following = plan.following;
      if (inherited && result) job.followed = true;
      return result;
    };

    for (const r of fillRuns(node) || []) {
      const result = attempt(['fills', 'fillStyleId'], () => recolor(r.paints, r.styleId));
      if (!result) continue;
      job.uses += result.uses;
      job.loose += result.loose;
      const range = r.start >= 0 && node.type === 'TEXT';
      if (range) {
        const text = node as TextNode;
        checks.push(() => same(text.getRangeFills(r.start, r.end), r.paints));
        job.steps.push(() => (result.style ? text.setRangeFillStyleIdAsync(r.start, r.end, result.style) : text.setRangeFills(r.start, r.end, result.paints)));
      } else {
        const shape = node as GeometryMixin & SceneNode;
        checks.push(() => same(shape.fills, r.paints));
        job.steps.push(() => (result.style ? shape.setFillStyleIdAsync(result.style) : void (shape.fills = result.paints)));
      }
    }
    const stroke = strokeRun(node);
    if (stroke) {
      const result = attempt(['strokes', 'strokeStyleId'], () => recolor(stroke.paints, stroke.styleId));
      if (result) {
        job.uses += result.uses;
        job.loose += result.loose;
        const shape = node as GeometryMixin & SceneNode;
        checks.push(() => same(shape.strokes, stroke.paints));
        job.steps.push(() => (result.style ? shape.setStrokeStyleIdAsync(result.style) : void (shape.strokes = result.paints)));
      }
    }
    if ('effects' in node && node.effects.length > 0) {
      const effects = node.effects;
      const result = attempt(['effects', 'effectStyleId'], () => recolorEffects(effects, node.effectStyleId));
      if (result) {
        job.uses += result.uses;
        job.loose += result.loose;
        checks.push(() => same(node.effects, effects));
        job.steps.push(() => void (node.effects = result.effects));
      }
    }
    if (job.steps.length > 0) {
      job.due = () => checks.some((check) => check());
      jobs.push(job);
      plan.uses += job.uses;
      plan.loose += job.loose;
      plan.layers++;
    }
    if (i % 300 === 299) {
      emit('colors.progress', { done: i, total: layers.length * (apply ? 2 : 1) });
      await pause();
    }
  }

  // The definitions behind linked colours. A variable can point at another one, which is then the one to change.
  const recolorVariables = new Map<string, { variable: Variable; values: Array<{ mode: string; value: RGBA }> }>();
  const follow = async (id: string, hops: number): Promise<void> => {
    const variable = await find.variable(id);
    if (!variable || variable.remote || recolorVariables.has(id) || hops > 10) return;
    const values: Array<{ mode: string; value: RGBA }> = [];
    recolorVariables.set(id, { variable, values });
    for (const mode of Object.keys(variable.valuesByMode)) {
      const value = variable.valuesByMode[mode];
      if (isAlias(value)) await follow(value.id, hops + 1);
      else if (isColor(value)) {
        const target = to(hexOf(value));
        if (target) values.push({ mode, value: { ...rgbOf(target.hex), a: value.a === undefined ? 1 : value.a } });
      }
    }
  };
  const recolorStyles: Array<{ style: BaseStyle; set: () => void }> = [];
  for (const id of Array.from(sources.styles)) {
    const style = await find.style(id);
    if (!style || style.remote) continue;
    const plainOnly = (variableId: string): boolean => {
      if (variableId) sources.variables.add(variableId);
      return !variableId;
    };
    if (style.type === 'PAINT') {
      const paint = style as PaintStyle;
      let changed = false;
      const next = paint.paints.map((entry): Paint => {
        if (entry.type === 'SOLID') {
          const target = to(hexOf(entry.color));
          if (!target || !plainOnly(alias(entry.boundVariables))) return entry;
          changed = true;
          return { ...entry, color: rgbOf(target.hex) };
        }
        if (!('gradientStops' in entry)) return entry;
        return {
          ...entry,
          gradientStops: entry.gradientStops.map((stop) => {
            const target = to(hexOf(stop.color));
            if (!target || !plainOnly(alias(stop.boundVariables))) return stop;
            changed = true;
            return { ...stop, color: { ...rgbOf(target.hex), a: stop.color.a } };
          }),
        };
      });
      if (changed) recolorStyles.push({ style, set: () => void (paint.paints = next) });
    } else if (style.type === 'EFFECT') {
      const effectStyle = style as EffectStyle;
      let changed = false;
      const next = effectStyle.effects.map((effect): Effect => {
        let out = effect;
        eachEffectColor(effect, (hex, field, variableId) => {
          const target = to(hex);
          if (!target || !plainOnly(variableId)) return;
          changed = true;
          out = { ...out, [field]: { ...rgbOf(target.hex), a: (effect as unknown as Record<string, RGBA>)[field].a } } as Effect;
        });
        return out;
      });
      if (changed) recolorStyles.push({ style, set: () => void (effectStyle.effects = next) });
    }
  }
  for (const id of Array.from(sources.variables)) await follow(id, 0);
  for (const { style } of recolorStyles) plan.styles.push(style.name);
  recolorVariables.forEach((entry) => {
    if (entry.values.length > 0) plan.variables.push(entry.variable.name);
  });
  if (plan.styles.length + plan.variables.length === 0) {
    // The colour comes from a library after all, one link further on.
    plan.linkedLeft += plan.following;
    plan.following = 0;
  }
  if (!apply) return plan;

  // Now the changes: definitions, then layers, then what is inside instances and did not follow.
  for (const { set } of recolorStyles) {
    try {
      set();
    } catch (_err) {
      plan.failed++;
    }
  }
  for (const { variable, values } of Array.from(recolorVariables.values())) {
    for (const { mode, value } of values) {
      try {
        variable.setValueForMode(mode, value);
      } catch (_err) {
        plan.failed++;
      }
    }
  }
  const ordered = jobs.filter((job) => !job.followed).concat(jobs.filter((job) => job.followed));
  for (let i = 0; i < ordered.length; i++) {
    const job = ordered[i];
    try {
      if (job.node.removed || (job.followed && !job.due())) continue;
      for (const step of job.steps) await step();
    } catch (_err) {
      plan.failed++;
      plan.layers--;
      plan.uses -= job.uses;
    }
    if (i % 200 === 199) {
      emit('colors.progress', { done: layers.length + (i / ordered.length) * layers.length, total: layers.length * 2 });
      await pause();
    }
  }
  return plan;
}

export const colorsHandlers = {
  /** Every colour in the scope with where it is used, and what a colour could be replaced with. */
  'colors.scan': async (p: ColorQuery): Promise<ColorScan> => {
    const tally = colorTally();
    const instanceOf = instanceLookup();
    const overridden = overrideLookup();
    const usedStyles = new Set<string>();
    const usedVariables = new Set<string>();
    // Names are looked up after the walk, so uses are kept by link until then.
    const byLink: Array<{ hex: string; id: string }> = [];
    const noted = new Set<string>();
    let mixedVectors = 0;

    const { layers, pages, roots } = await eachLayer(p, (node) => {
      const instance = instanceOf(node);
      const note = (hex: string, place: ColorPlace, styleId: string, variableId: string, fields: string[]) => {
        const link = styleId || variableId;
        if (styleId) usedStyles.add(styleId);
        else if (variableId) usedVariables.add(variableId);
        if (link && !noted.has(hex + link)) {
          noted.add(hex + link);
          byLink.push({ hex, id: link });
        }
        tally.add(hex, place, node.id, { linked: link !== '', followed: instance !== null && !overridden(instance, node.id, fields) });
      };
      const fills = fillRuns(node);
      if (!fills) mixedVectors++;
      for (const r of fills || []) eachColor(r.paints, (hex, gradient, variableId) => note(hex, gradient ? 'gradient' : node.type === 'TEXT' ? 'text' : 'fill', r.styleId, variableId, ['fills', 'fillStyleId']));
      const stroke = strokeRun(node);
      if (stroke) eachColor(stroke.paints, (hex, gradient, variableId) => note(hex, gradient ? 'gradient' : 'stroke', stroke.styleId, variableId, ['strokes', 'strokeStyleId']));
      if ('effects' in node) for (const effect of node.effects) eachEffectColor(effect, (hex, _field, variableId) => note(hex, 'effect', node.effectStyleId, variableId, ['effects', 'effectStyleId']));
    });

    const colors = tally.list();
    const byHex: Record<string, ColorUse> = {};
    for (const color of colors) byHex[color.hex] = color;
    const find = links();
    for (const { hex, id } of byLink) {
      const link = usedStyles.has(id) ? await find.style(id) : await find.variable(id);
      if (link && byHex[hex].names.indexOf(link.name) === -1) byHex[hex].names.push(link.name);
    }
    return { scope: p.scope, colors, layers, pages, links: await linkList(usedStyles, usedVariables), roots, mixedVectors };
  },

  /** Select the layers that use any of these colours. */
  'colors.select': async (p: ColorQuery & { hexes: string[] }): Promise<{ selected: number; elsewhere: number }> => {
    const wanted = new Set<string>(p.hexes);
    const hits: SceneNode[] = [];
    await eachLayer(p, (node) => {
      let hit = false;
      const look = (hex: string) => {
        if (wanted.has(hex)) hit = true;
      };
      for (const r of fillRuns(node) || []) eachColor(r.paints, look);
      const stroke = strokeRun(node);
      if (stroke) eachColor(stroke.paints, look);
      if ('effects' in node) for (const effect of node.effects) eachEffectColor(effect, look);
      if (hit) hits.push(node);
    });
    return selectAcross(hits);
  },

  /** What a replacement would change, without changing it. */
  'colors.plan': (p: ColorReplaceQuery): Promise<ColorPlan> => run(p, false),

  /** Replace colours. All of them are read first, so two colours can trade places. */
  'colors.replace': async (p: ColorReplaceQuery): Promise<ColorPlan> => {
    const plan = await run(p, true);
    if (plan.uses > 0 || plan.styles.length > 0 || plan.variables.length > 0) figma.commitUndo();
    return plan;
  },
};
