// Lint, sandbox side: walks the scope, checks each layer against the rules and the design system, and applies fixes.
// `inspect` finds the issues of one layer together with the code that fixes each, so a scan and a fix can never disagree.
import { insideInstance, loadFonts, nodePath } from '@ofp/sandbox';
import { num, rgbToHex } from '@ofp/shared';
import {
  IGNORE_KEY,
  ROW_CAP,
  emptyCounts,
  fractionalDetail,
  fractionalKeys,
  groupSides,
  isDefaultName,
  isFractional,
  isSafe,
  parseIgnored,
  roundBox,
  withIgnored,
  type Box,
  type BoxChecks,
  type Finding,
  type FindingFix,
  type LintResult,
  type RuleId,
} from '../lib/lint';
import type { ScopeArg } from '../lib/scope';
import { effectLabel, judgeNumber, mergeChoice, nearestColour, nearestEffect, nearestNumber, nearestType, type ColourMatch, type ColourUse, type NumberUse, type NumberVerdict, type SystemChoice } from '../lib/system';
import { breathe, countInside, isGenerated, newPace, resolveScope, walkScope } from './common.main';
import { effectSpecs, letterSpacingText, lineHeightText, loadSystem, type System, type Table } from './system.main';

const isColour = (p: Paint) => p.type === 'SOLID' || p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_RADIAL' || p.type === 'GRADIENT_ANGULAR' || p.type === 'GRADIENT_DIAMOND';
const shows = (p: Paint) => p.visible !== false && (p.opacity === undefined || p.opacity > 0);

function paintsSomething(node: SceneNode): boolean {
  const fills = 'fills' in node && node.fills !== figma.mixed ? node.fills : [];
  const strokes = 'strokes' in node ? node.strokes : [];
  return fills.some(shows) || strokes.some(shows);
}

// Layers whose position and size are plain numbers a person typed. Vectors and boolean shapes are left out:
// icon paths are fractional by nature and rounding them would bend the drawing.
const BOXED: Partial<Record<SceneNode['type'], true>> = { FRAME: true, COMPONENT: true, COMPONENT_SET: true, INSTANCE: true, RECTANGLE: true, ELLIPSE: true, TEXT: true, LINE: true };

/** Which of a layer's values are its own to set, or null when the rule does not apply to it. */
function boxChecks(node: SceneNode): BoxChecks | null {
  if (!BOXED[node.type]) return null;
  if ('rotation' in node && Math.abs(node.rotation) > 0.001) return null;
  const parent = node.parent;
  const inFlow = !!parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE' && !('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE');
  let width = true;
  let height = true;
  if ('layoutSizingHorizontal' in node) {
    try {
      width = node.layoutSizingHorizontal === 'FIXED';
      height = node.layoutSizingVertical === 'FIXED';
    } catch (_e) {
      // Reading can throw on layers where sizing does not apply. They keep plain fixed sizes.
    }
  }
  if (node.type === 'TEXT') {
    if (node.textAutoResize === 'WIDTH_AND_HEIGHT') width = false;
    if (node.textAutoResize !== 'NONE' && node.textAutoResize !== 'TRUNCATE') height = false;
  }
  if (node.type === 'LINE') height = false;
  return { position: !inFlow, width, height };
}

const boxOf = (node: SceneNode): Box => ({ x: node.x, y: node.y, width: node.width, height: node.height });

function fontLabel(node: TextNode): string {
  if (node.fontName === figma.mixed || node.fontSize === figma.mixed) return 'Mixed fonts';
  return `${node.fontName.family} ${node.fontName.style} · ${num(node.fontSize, 2)}`;
}

/** Round the fractional values a layer sets itself. Returns false when nothing could be changed. */
async function roundNode(node: SceneNode, checks: BoxChecks): Promise<boolean> {
  const before = boxOf(node);
  const after = roundBox(before, checks);
  let changed = false;
  if (after.x !== before.x) {
    node.x = after.x;
    changed = true;
  }
  if (after.y !== before.y) {
    node.y = after.y;
    changed = true;
  }
  if ((after.width !== before.width || after.height !== before.height) && 'resizeWithoutConstraints' in node) {
    // A text box re-flows when it is resized, which needs its fonts.
    if (node.type === 'TEXT' && !(await loadFonts(node))) return changed;
    const sizing = 'layoutSizingHorizontal' in node ? { h: node.layoutSizingHorizontal, v: node.layoutSizingVertical } : null;
    const auto = node.type === 'TEXT' ? node.textAutoResize : null;
    // Children keep their places: a nudge of under half a pixel should not ripple through constraints.
    node.resizeWithoutConstraints(after.width, after.height);
    // Resizing can switch a hugging side to fixed. Put back whatever it was.
    if (node.type === 'TEXT' && auto !== null && node.textAutoResize !== auto) node.textAutoResize = auto;
    if (sizing && 'layoutSizingHorizontal' in node) {
      try {
        if (node.layoutSizingHorizontal !== sizing.h) node.layoutSizingHorizontal = sizing.h;
        if (node.layoutSizingVertical !== sizing.v) node.layoutSizingVertical = sizing.v;
      } catch (_e) {
        // The old mode no longer applies here; the fixed size stands.
      }
    }
    changed = true;
  }
  return changed;
}

// ---------- One layer ----------

/** Something wrong with a layer, and how to put it right. `apply` answers false when Figma left the layer as it was. */
interface Issue {
  rule: RuleId;
  detail: string;
  value?: string;
  fix?: FindingFix;
  like?: string;
  apply?: () => Promise<boolean>;
}

interface Context {
  system: System;
  choice: SystemChoice;
  /** Sizes of the local text styles: they count as steps of the type scale. */
  typeSizes: number[];
  numbers: Map<string, NumberVerdict>;
  colours: Map<string, ColourMatch | null>;
  paints: { bound: number; unbound: number };
}

async function newContext(stored: unknown): Promise<Context> {
  const choice = mergeChoice(stored);
  const system = await loadSystem(choice);
  return { system, choice, typeSizes: system.types.map((t) => t.size), numbers: new Map(), colours: new Map(), paints: { bound: 0, unbound: 0 } };
}

type Bindings = Record<string, VariableAlias | VariableAlias[] | undefined>;

/** The variable on one field. Text fields hold a list with one entry per run. */
function aliasOf(node: SceneNode, field: string): VariableAlias | undefined {
  const bound = (node.boundVariables || {}) as Bindings;
  const alias = bound[field];
  return Array.isArray(alias) ? alias[0] : alias;
}

function verdictFor(ctx: Context, table: Table, value: number, use: NumberUse): NumberVerdict {
  const key = `${table.id}:${use}:${value}`;
  let verdict = ctx.numbers.get(key);
  if (!verdict) {
    verdict = judgeNumber(value, use, table.numbers, ctx.choice, use === 'fontSize' ? ctx.typeSizes : []);
    ctx.numbers.set(key, verdict);
  }
  return verdict;
}

const setField = (node: SceneNode, field: string, value: number) => {
  (node as unknown as Record<string, number>)[field] = value;
};

interface Side {
  field: string;
  label: string;
  value: number;
}

/**
 * Issues for a set of number fields that belong together, such as the four paddings.
 * Sides with the same value are one issue and one fix.
 */
async function numberIssues(ctx: Context, table: Table, node: SceneNode, rule: RuleId, use: NumberUse, sides: ReadonlyArray<Side>, total: number, all: string, unit = ''): Promise<Issue[]> {
  const raw: Side[] = [];
  const foreign: Side[] = [];
  for (const side of sides) {
    const alias = aliasOf(node, side.field);
    if (!alias) raw.push(side);
    else if (!(await ctx.system.covers(alias.id))) foreign.push(side);
  }
  const out: Issue[] = [];
  for (const [list, outside] of [
    [raw, false],
    [foreign, true],
  ] as Array<[Side[], boolean]>) {
    for (const group of groupSides(list, total)) {
      const verdict = verdictFor(ctx, table, group.value, use);
      if (verdict.ok && !outside) continue;
      const to = verdict.ok ? null : verdict.to;
      const text = `${num(group.value, 2)}${unit}`;
      const label = group.label || all;
      const issue: Issue = { rule, value: text, detail: `${label ? `${label} ` : ''}${text}${outside ? ', from another collection' : ''}` };
      if (to && to.kind === 'variable') {
        const token = to.token;
        issue.fix = { kind: 'variable', to: token.name, value: `${num(token.value, 2)}${unit}`, exact: to.exact };
        issue.like = `${use}|${text}|${token.ref}`;
        issue.apply = async () => {
          const variable = ctx.system.variable(token.ref);
          if (!variable || (node.type === 'TEXT' && !(await loadFonts(node)))) return false;
          for (const field of group.fields) node.setBoundVariable(field as VariableBindableNodeField, variable);
          return true;
        };
      } else if (to && !outside) {
        issue.fix = { kind: 'scale', to: `${num(to.value, 2)}${unit}`, value: '', exact: false };
        issue.like = `${use}|${text}|${to.value}`;
        issue.apply = async () => {
          if (node.type === 'TEXT' && !(await loadFonts(node))) return false;
          for (const field of group.fields) setField(node, field, use === 'opacity' ? to.value / 100 : to.value);
          return true;
        };
      }
      out.push(issue);
    }
  }
  return out;
}

/** One place that holds paints: a layer's fills, its strokes, or the fills of one run of text. */
interface PaintSlot {
  label: string;
  use: ColourUse;
  paints: ReadonlyArray<Paint>;
  styleId: string;
  read: () => ReadonlyArray<Paint>;
  write: (paints: Paint[]) => void;
  setStyle: (id: string) => Promise<void>;
}

function paintSlots(node: SceneNode): PaintSlot[] {
  const slots: PaintSlot[] = [];
  const use: ColourUse = node.type === 'TEXT' ? 'text' : node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'COMPONENT_SET' || node.type === 'INSTANCE' ? 'frame' : 'shape';
  if ('fills' in node) {
    const fills = node.fills;
    const styleId = node.fillStyleId;
    if (fills !== figma.mixed && styleId !== figma.mixed) {
      slots.push({ label: 'Fill', use, paints: fills, styleId, read: () => node.fills as ReadonlyArray<Paint>, write: (next) => void (node.fills = next), setStyle: (id) => node.setFillStyleIdAsync(id) });
    } else if (node.type === 'TEXT') {
      // Text with several colours: every run has to take its colour from the system.
      for (const run of node.getStyledTextSegments(['fills', 'fillStyleId'])) {
        slots.push({
          label: 'Part of the text',
          use,
          paints: run.fills,
          styleId: run.fillStyleId,
          read: () => node.getRangeFills(run.start, run.end) as ReadonlyArray<Paint>,
          write: (next) => node.setRangeFills(run.start, run.end, next),
          setStyle: (id) => node.setRangeFillStyleIdAsync(run.start, run.end, id),
        });
      }
    }
  }
  if ('strokes' in node && !('strokeWeight' in node && node.strokeWeight !== figma.mixed && node.strokeWeight === 0)) {
    slots.push({ label: 'Stroke', use: 'stroke', paints: node.strokes, styleId: node.strokeStyleId, read: () => node.strokes, write: (next) => void (node.strokes = next), setStyle: (id) => node.setStrokeStyleIdAsync(id) });
  }
  return slots;
}

/** Whether an instance sets a colour itself. One it takes from its component is put right there: fixing it here would cut the tie. */
function overrides(node: InstanceNode, slot: PaintSlot): boolean {
  const own = node.overrides.find((o) => o.id === node.id);
  const fields = slot.use === 'stroke' ? ['strokes', 'strokeStyleId'] : ['fills', 'fillStyleId'];
  return !!own && own.overriddenFields.some((f) => fields.indexOf(f) !== -1);
}

/** Images and videos are not colours and do not count. Neither do paints that are switched off. */
async function paintIssues(ctx: Context, table: Table, node: SceneNode): Promise<Issue[]> {
  const out: Issue[] = [];
  for (const slot of paintSlots(node)) {
    const colours = slot.paints.filter((p) => shows(p) && isColour(p)).length;
    if (colours === 0) continue;
    if (node.type === 'INSTANCE' && !overrides(node, slot)) continue;
    if (slot.styleId !== '') {
      ctx.paints.bound++;
      continue;
    }
    let loose = false;
    for (let i = 0; i < slot.paints.length; i++) {
      const paint = slot.paints[i];
      if (!shows(paint) || !isColour(paint)) continue;
      if ('gradientStops' in paint) {
        if (paint.gradientStops.some((s) => !(s.boundVariables && s.boundVariables.color))) {
          loose = true;
          out.push({ rule: 'unboundPaint', detail: `${slot.label} gradient` });
        }
        continue;
      }
      if (paint.type !== 'SOLID') continue;
      const alias = paint.boundVariables && paint.boundVariables.color;
      const outside = !!alias && !(await ctx.system.covers(alias.id));
      if (alias && !outside) continue;
      loose = true;
      const hex = rgbToHex(paint.color);
      const opacity = paint.opacity === undefined ? 1 : paint.opacity;
      // A style takes over the whole slot, so it can only replace a slot with one paint.
      const single = slot.paints.length === 1;
      const key = `${table.id}:${slot.use}:${hex}:${num(opacity, 3)}:${single}`;
      let match = ctx.colours.get(key);
      if (match === undefined) {
        match = nearestColour(paint.color, opacity, slot.use, single ? table.colours : table.colours.filter((c) => c.kind === 'variable'));
        ctx.colours.set(key, match);
      }
      const issue: Issue = { rule: 'unboundPaint', detail: `${slot.label} ${hex}${outside ? ', from another collection' : ''}`, value: hex };
      if (match) {
        const token = match.token;
        const seeThrough = token.color.a < 0.995;
        const index = i;
        issue.fix = { kind: token.kind, to: token.name, value: rgbToHex({ r: token.color.r, g: token.color.g, b: token.color.b }), hex: rgbToHex({ r: token.color.r, g: token.color.g, b: token.color.b }), exact: match.exact };
        issue.like = `${slot.use}|${hex}|${num(opacity, 2)}|${token.ref}`;
        issue.apply = async () => {
          if (token.kind === 'style') {
            await slot.setStyle(token.ref);
            return true;
          }
          const variable = ctx.system.variable(token.ref);
          const now = slot.read().slice();
          const target = now[index];
          if (!variable || !target || target.type !== 'SOLID') return false;
          // A see-through variable brings its own alpha. Keeping the paint's as well would apply it twice.
          now[index] = figma.variables.setBoundVariableForPaint(seeThrough ? { ...target, opacity: 1 } : target, 'color', variable);
          slot.write(now);
          return true;
        };
      }
      out.push(issue);
    }
    if (loose) ctx.paints.unbound++;
    else ctx.paints.bound++;
  }
  return out;
}

function effectIssue(ctx: Context, table: Table, node: SceneNode): Issue | null {
  if (!('effects' in node) || node.effectStyleId !== '') return null;
  const shown = node.effects.filter((e) => e.visible);
  const loose = shown.filter((e) => !('boundVariables' in e && e.boundVariables && Object.keys(e.boundVariables).length > 0));
  if (loose.length === 0) return null;
  const specs = effectSpecs(node.effects);
  const label = effectLabel(specs);
  const issue: Issue = { rule: 'effects', detail: label };
  const style = nearestEffect(specs, ctx.system.effects);
  if (style) {
    issue.fix = { kind: 'style', to: style.token.name, value: effectLabel(style.token.effects), exact: style.exact };
    issue.like = `effect|${JSON.stringify(specs)}|${style.token.ref}`;
    issue.apply = async () => {
      await node.setEffectStyleIdAsync(style.token.ref);
      return true;
    };
    return issue;
  }
  // No effect style of this kind: a variable for the blur is the next best thing.
  if (node.effects.length === 1 && specs[0].radius > 0) {
    const match = nearestNumber(specs[0].radius, 'blur', table.numbers.filter((t) => t.scopes.indexOf('EFFECT_FLOAT') !== -1));
    if (match) {
      const token = match.token;
      issue.fix = { kind: 'variable', to: token.name, value: num(token.value, 2), exact: match.exact };
      issue.like = `effect|${JSON.stringify(specs)}|${token.ref}`;
      issue.apply = async () => {
        const variable = ctx.system.variable(token.ref);
        if (!variable || node.effects.length !== 1) return false;
        node.effects = [figma.variables.setBoundVariableForEffect(node.effects[0], 'radius', variable)];
        return true;
      };
    }
  }
  return issue;
}

async function textIssues(ctx: Context, table: Table, node: TextNode): Promise<Issue[]> {
  const out: Issue[] = [];
  if (node.hasMissingFont) out.push({ rule: 'missingFont', detail: node.fontName === figma.mixed ? 'Mixed fonts' : `${node.fontName.family} ${node.fontName.style}` });
  const styleId = node.textStyleId;
  if (styleId === figma.mixed) {
    if (node.getStyledTextSegments(['textStyleId']).some((run) => run.textStyleId === '')) out.push({ rule: 'noTextStyle', detail: 'Part of the text' });
    return out;
  }
  if (styleId !== '') return out;

  const { fontName, fontSize, lineHeight, letterSpacing } = node;
  if (fontName === figma.mixed || fontSize === figma.mixed || lineHeight === figma.mixed || letterSpacing === figma.mixed) {
    out.push({ rule: 'noTextStyle', detail: fontName === figma.mixed || fontSize === figma.mixed ? 'Mixed fonts' : fontLabel(node) });
    return out;
  }
  const spec = { family: fontName.family, style: fontName.style, size: fontSize, lineHeight: lineHeightText(lineHeight), letterSpacing: letterSpacingText(letterSpacing) };
  const match = nearestType(spec, ctx.system.types);
  const issue: Issue = { rule: 'noTextStyle', detail: fontLabel(node) };
  if (match && !node.hasMissingFont) {
    const token = match.token;
    issue.fix = { kind: 'style', to: token.name, value: `${token.family} ${token.style} · ${num(token.size, 2)}`, exact: match.exact };
    issue.like = `type|${spec.family}|${spec.style}|${num(spec.size, 2)}|${spec.lineHeight}|${spec.letterSpacing}|${token.ref}`;
    issue.apply = async () => {
      if (!(await loadFonts(node))) return false;
      await figma.loadFontAsync({ family: token.family, style: token.style });
      await node.setTextStyleIdAsync(token.ref);
      return true;
    };
  }
  out.push(issue);
  // The very same type exists as a style: that one fix settles the single values too.
  if ((match && match.exact) || node.hasMissingFont) return out;

  out.push(...(await numberIssues(ctx, table, node, 'textValues', 'fontSize', [{ field: 'fontSize', label: 'Size', value: fontSize }], 1, 'Size')));
  // Variables for these two are in pixels, so a percentage or auto has nothing to be compared with. Neither has a typed scale.
  if (lineHeight.unit === 'PIXELS') out.push(...(await numberIssues(ctx, table, node, 'textValues', 'lineHeight', [{ field: 'lineHeight', label: 'Line height', value: lineHeight.value }], 1, 'Line height')));
  if (letterSpacing.unit === 'PIXELS' && letterSpacing.value !== 0) out.push(...(await numberIssues(ctx, table, node, 'textValues', 'letterSpacing', [{ field: 'letterSpacing', label: 'Letter spacing', value: letterSpacing.value }], 1, 'Letter spacing')));
  return out;
}

/** Padding, gap, corners, stroke width, fixed sizes and opacity. */
async function valueIssues(ctx: Context, table: Table, node: SceneNode, checks: BoxChecks | null): Promise<Issue[]> {
  const out: Issue[] = [];
  const side = (field: string, label: string, value: number): Side => ({ field, label, value });

  if ('layoutMode' in node && node.layoutMode !== 'NONE') {
    const padding = [side('paddingLeft', 'Left', node.paddingLeft), side('paddingRight', 'Right', node.paddingRight), side('paddingTop', 'Top', node.paddingTop), side('paddingBottom', 'Bottom', node.paddingBottom)].filter((s) => s.value > 0);
    out.push(...(await numberIssues(ctx, table, node, 'padding', 'space', padding, 4, 'All sides')));

    const gaps: Side[] = [];
    if (node.layoutMode === 'GRID') {
      gaps.push(side('gridColumnGap', 'Between columns', node.gridColumnGap), side('gridRowGap', 'Between rows', node.gridRowGap));
    } else {
      // With "auto" spacing the number is left over and does nothing. So it is with a single child.
      if (node.primaryAxisAlignItems !== 'SPACE_BETWEEN' && node.children.length > 1) gaps.push(side('itemSpacing', 'Between items', node.itemSpacing));
      if (node.layoutWrap === 'WRAP' && node.counterAxisSpacing !== null) gaps.push(side('counterAxisSpacing', 'Between rows', node.counterAxisSpacing));
    }
    out.push(...(await numberIssues(ctx, table, node, 'gap', 'space', gaps.filter((s) => s.value > 0), 2, 'Rows and columns')));
  }

  if ('topLeftRadius' in node) {
    // Half the short side or more is a pill or a circle. That is a shape, not a step on a scale.
    const pill = Math.min(node.width, node.height) / 2;
    const corners = [side('topLeftRadius', 'Top left', node.topLeftRadius), side('topRightRadius', 'Top right', node.topRightRadius), side('bottomRightRadius', 'Bottom right', node.bottomRightRadius), side('bottomLeftRadius', 'Bottom left', node.bottomLeftRadius)];
    out.push(...(await numberIssues(ctx, table, node, 'radius', 'radius', corners.filter((s) => s.value > 0 && s.value < pill - 0.01), 4, 'All corners')));

    if ('strokeTopWeight' in node && node.strokes.some(shows)) {
      const widths =
        node.strokeWeight !== figma.mixed
          ? [side('strokeWeight', '', node.strokeWeight)]
          : [side('strokeTopWeight', 'Top', node.strokeTopWeight), side('strokeRightWeight', 'Right', node.strokeRightWeight), side('strokeBottomWeight', 'Bottom', node.strokeBottomWeight), side('strokeLeftWeight', 'Left', node.strokeLeftWeight)];
      // A width bound to a variable can be listed under the four sides instead of the one field.
      const split = node.strokeWeight !== figma.mixed && !aliasOf(node, 'strokeWeight') && !!aliasOf(node, 'strokeTopWeight');
      if (!split) out.push(...(await numberIssues(ctx, table, node, 'strokeWidth', 'stroke', widths.filter((s) => s.value > 0), widths.length, '')));
    }
  }

  // Sizes that follow their content or fill their parent are not typed by anyone. Screens at the top level are as large as the device.
  const parent = node.parent;
  if (checks && node.type !== 'TEXT' && node.type !== 'LINE' && parent && parent.type !== 'PAGE' && parent.type !== 'SECTION') {
    const sizes: Side[] = [];
    if (checks.width && !isFractional(node.width)) sizes.push(side('width', 'Width', node.width));
    if (checks.height && !isFractional(node.height)) sizes.push(side('height', 'Height', node.height));
    out.push(...(await numberIssues(ctx, table, node, 'size', 'size', sizes, 2, 'Width and height')));
  }

  if ('opacity' in node && node.opacity >= 0.1 && node.opacity < 0.995) out.push(...(await numberIssues(ctx, table, node, 'opacity', 'opacity', [side('opacity', '', node.opacity * 100)], 1, '', '%')));
  return out;
}

async function detachedFrom(node: FrameNode): Promise<string | null> {
  const info = node.detachedInfo;
  if (!info) return null;
  if (info.type === 'library') return 'Was an instance from a library';
  const main = await figma.getNodeByIdAsync(info.componentId).catch(() => null);
  if (!main) return 'Was an instance. Its component is gone';
  return `Was ${main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent.name : main.name}`;
}

/** Everything wrong with one visible layer, its children not included. */
async function inspect(ctx: Context, node: SceneNode): Promise<Issue[]> {
  const out: Issue[] = [];
  const table = await ctx.system.tableFor(node);
  if (isDefaultName(node.name)) out.push({ rule: 'defaultName', detail: '' });
  if ('opacity' in node && node.opacity < 0.1) out.push({ rule: 'lowOpacity', detail: `Opacity ${num(node.opacity * 100, 1)}%` });
  if ((node.type === 'FRAME' || node.type === 'GROUP') && node.children.length === 0 && !paintsSomething(node)) out.push({ rule: 'emptyContainer', detail: `${num(node.width, 1)} × ${num(node.height, 1)}` });
  if (node.type === 'FRAME') {
    const detail = await detachedFrom(node);
    if (detail) out.push({ rule: 'detached', detail });
  }

  const checks = boxChecks(node);
  if (checks) {
    const box = boxOf(node);
    const keys = fractionalKeys(box, checks);
    if (keys.length > 0) {
      const after = roundBox(box, checks);
      out.push({ rule: 'fractional', detail: fractionalDetail(box, keys), fix: { kind: 'round', to: keys.map((k) => num(after[k])).join(', '), value: '', exact: false }, like: 'round', apply: () => roundNode(node, checks) });
    }
  }

  // Sections are canvas furniture, not part of the design, so their looks are not judged.
  // An instance takes its values from its component, so only its colours and place are its own to answer for.
  if (node.type !== 'SECTION') {
    out.push(...(await paintIssues(ctx, table, node)));
    if (node.type !== 'INSTANCE') {
      const effect = effectIssue(ctx, table, node);
      if (effect) out.push(effect);
      out.push(...(await valueIssues(ctx, table, node, checks)));
    }
  }
  if (node.type === 'TEXT') out.push(...(await textIssues(ctx, table, node)));
  return out;
}

/** Fix the issues `want` picks. `only` limits the work to those layers and leaves what is inside them alone. */
async function runFix(p: { scope: ScopeArg; system?: unknown; only?: string[] }, want: (issue: Issue) => boolean): Promise<{ fixed: number; layers: number; skipped: number }> {
  const ctx = await newContext(p.system);
  const pace = newPace();
  const res = { fixed: 0, layers: 0, skipped: 0 };
  const { roots } = await resolveScope(p.only || p.scope, true);
  const open = roots.filter((root) => !insideInstance(root) && (!p.only || p.only.indexOf(root.id) !== -1));
  for (const node of p.only ? open : walkScope(open, pace)) {
    await breathe(pace);
    if (isGenerated(node) || !node.visible) {
      pace.skip = true;
      continue;
    }
    let touched = false;
    let ignored: RuleId[] | null = null;
    for (const issue of await inspect(ctx, node)) {
      if (!issue.apply || !want(issue)) continue;
      if (ignored === null) ignored = parseIgnored(node.getPluginData(IGNORE_KEY));
      if (ignored.indexOf(issue.rule) !== -1) continue;
      try {
        if (await issue.apply()) {
          res.fixed++;
          touched = true;
        } else res.skipped++;
      } catch (_e) {
        // Figma refuses some layers: a missing font, a locked field of a component. They are counted and reported.
        res.skipped++;
      }
    }
    if (touched) res.layers++;
    if (node.type === 'INSTANCE') pace.skip = true;
  }
  if (res.fixed > 0) figma.commitUndo();
  return res;
}

export const lintHandlers = {
  /** Check every layer in scope against all rules. The panel decides which rules to show. */
  'lint.scan': async (p: { scope: ScopeArg; system?: unknown }): Promise<LintResult> => {
    const { roots, info } = await resolveScope(p.scope);
    const ctx = await newContext(p.system);
    const counts = emptyCounts();
    const safe = emptyCounts();
    const likes: Record<string, number> = {};
    const findings: Finding[] = [];
    const ignored: Finding[] = [];
    const skipped = { instances: 0, layers: 0 };
    let ignoredCount = 0;
    let layers = 0;

    const report = (node: SceneNode, issues: ReadonlyArray<Issue>) => {
      const off = parseIgnored(node.getPluginData(IGNORE_KEY));
      for (const { apply: _apply, ...rest } of issues) {
        const quiet = off.indexOf(rest.rule) !== -1;
        const room = quiet ? ignoredCount++ < ROW_CAP : counts[rest.rule]++ < ROW_CAP;
        if (!quiet) {
          if (isSafe(rest)) safe[rest.rule]++;
          if (rest.like) likes[rest.like] = (likes[rest.like] || 0) + 1;
        }
        if (room) (quiet ? ignored : findings).push({ ...rest, id: node.id, name: node.name, path: nodePath(node) });
      }
    };

    const checkable = roots.filter((root) => {
      if (!insideInstance(root)) return true;
      skipped.layers += 1 + countInside(root);
      return false;
    });

    const pace = newPace();
    for (const node of walkScope(checkable, pace)) {
      await breathe(pace);
      if (isGenerated(node)) {
        pace.skip = true;
        continue;
      }
      layers++;
      if (!node.visible) {
        report(node, [{ rule: 'hidden', detail: '' }]);
        pace.skip = true;
        continue;
      }
      const issues = await inspect(ctx, node);
      if (issues.length > 0) report(node, issues);
      if (node.type === 'INSTANCE') {
        skipped.instances++;
        skipped.layers += countInside(node);
        pace.skip = true;
      }
    }

    // Only what repeats is worth offering as "all like this".
    for (const key of Object.keys(likes)) if (likes[key] < 2) delete likes[key];
    const system = { colours: ctx.system.variables.colours, numbers: ctx.system.variables.numbers, styles: ctx.system.styles, notes: ctx.system.notes };
    return { scope: info, layers, findings, counts, safe, likes, ignored, ignoredCount, system, paints: ctx.paints, skipped };
  },

  /**
   * Apply fixes, as one undo step. The layers are read again, so nothing is changed on the strength of an old list.
   * `ids` with `like` is one row, `like` alone is every finding of that kind in scope,
   * and `rules` alone is every fix of those rules that changes nothing visible or rounds by less than a pixel.
   */
  'lint.fix': (p: { scope: ScopeArg; system?: unknown; rules?: RuleId[]; like?: string; ids?: string[] }): Promise<{ fixed: number; layers: number; skipped: number }> => {
    const rules = p.rules || [];
    return runFix({ scope: p.scope, system: p.system, only: p.ids }, (issue) => (p.like !== undefined ? issue.like === p.like : rules.indexOf(issue.rule) !== -1 && isSafe(issue)));
  },

  /** Stop, or start again, reporting one rule on some layers. Remembered on the layer itself, so it travels with the file. */
  'lint.ignore': async (p: { ids: string[]; rule: RuleId; on: boolean }): Promise<number> => {
    let changed = 0;
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') continue;
      const before = node.getPluginData(IGNORE_KEY);
      const after = withIgnored(before, p.rule, p.on);
      if (after === before) continue;
      node.setPluginData(IGNORE_KEY, after);
      changed++;
    }
    if (changed > 0) figma.commitUndo();
    return changed;
  },

  /**
   * Round fractional positions and sizes on the layers that set them directly.
   * `shallow` rounds only the listed layers and leaves what is inside them alone.
   */
  'lint.round': async (p: { scope: ScopeArg; shallow?: boolean }): Promise<{ rounded: number; skipped: number }> => {
    const res = await runFix({ scope: p.scope, only: p.shallow && Array.isArray(p.scope) ? p.scope : undefined }, (issue) => issue.rule === 'fractional');
    return { rounded: res.fixed, skipped: res.skipped };
  },
};
