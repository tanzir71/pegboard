// The shared reader, sandbox side: turns a layer tree into the plain JSON snapshot in lib/snapshot.ts.
// Code, Inspect, Specs and Email all start here, so everything after this file is pure.
// Mixed values (several fonts or fills in one layer) fall back to the first character's value and are flagged.
import { pause } from '@ofp/sandbox';
import { NOTES_KEY, altText, parseNotes } from '../lib/notes';
import {
  blankLayout,
  blankNode,
  gradientPlace,
  isItalicStyle,
  round2,
  tidyCells,
  weightFromStyle,
  type SnapEffect,
  type SnapInstance,
  type SnapKind,
  type SnapLayout,
  type SnapLimits,
  type SnapLineHeight,
  type SnapNode,
  type SnapPaint,
  type SnapProp,
  type SnapRun,
  type SnapStroke,
  type SnapText,
  type SnapVariable,
  type Sizing,
  type Snapshot,
} from '../lib/snapshot';
import { VariableReader } from './variables.main';

/** Above this many layers the tree is cut off and the snapshot says so. */
export const MAX_LAYERS = 1500;
/** Enough for any one design. Past this the values per mode are left out, not the names. */
const MAX_VARIABLES = 400;

export interface SnapshotOptions {
  maxLayers?: number;
  /** 0 reads only the layer itself, 1 its children too, and so on. Default: the whole tree. */
  maxDepth?: number;
}

interface Ctx {
  reader: VariableReader;
  /** Variable ids met so far, in order. */
  variables: string[];
  /** Component set or component, by the id of the main component. */
  components: Map<string, { key: string; name: string } | null>;
  names: Map<string, string>;
  styles: Map<string, string | undefined>;
  count: number;
  max: number;
  maxDepth: number;
  truncated: boolean;
}

type Mixed = PluginAPI['mixed'];

const BLEND: Partial<Record<BlendMode, string>> = {
  DARKEN: 'darken',
  MULTIPLY: 'multiply',
  LINEAR_BURN: 'plus-darker',
  COLOR_BURN: 'color-burn',
  LIGHTEN: 'lighten',
  SCREEN: 'screen',
  LINEAR_DODGE: 'plus-lighter',
  COLOR_DODGE: 'color-dodge',
  OVERLAY: 'overlay',
  SOFT_LIGHT: 'soft-light',
  HARD_LIGHT: 'hard-light',
  DIFFERENCE: 'difference',
  EXCLUSION: 'exclusion',
  HUE: 'hue',
  SATURATION: 'saturation',
  COLOR: 'color',
  LUMINOSITY: 'luminosity',
};

const CONTAINERS = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION'];
const GROUPS = ['GROUP', 'TRANSFORM_GROUP'];

async function variableName(ctx: Ctx, alias: VariableAlias | undefined): Promise<string | undefined> {
  if (!alias || typeof alias.id !== 'string') return undefined;
  const variable = await ctx.reader.variable(alias.id);
  if (!variable) return undefined;
  if (ctx.variables.indexOf(alias.id) === -1) ctx.variables.push(alias.id);
  return variable.name;
}

async function styleName(ctx: Ctx, id: string | Mixed | undefined): Promise<string | undefined> {
  if (typeof id !== 'string' || id === '') return undefined;
  if (ctx.styles.has(id)) return ctx.styles.get(id);
  let name: string | undefined;
  try {
    const style = await figma.getStyleByIdAsync(id);
    name = style ? style.name : undefined;
  } catch (_e) {
    name = undefined;
  }
  ctx.styles.set(id, name);
  return name;
}

async function readPaints(ctx: Ctx, paints: ReadonlyArray<Paint>, width: number, height: number): Promise<SnapPaint[]> {
  const out: SnapPaint[] = [];
  for (const p of paints) {
    if (p.visible === false) continue;
    const opacity = p.opacity === undefined ? 1 : p.opacity;
    if (opacity === 0) continue;
    if (p.type === 'SOLID') {
      const variable = await variableName(ctx, p.boundVariables ? p.boundVariables.color : undefined);
      const paint: SnapPaint = { kind: 'solid', color: { r: p.color.r, g: p.color.g, b: p.color.b, a: round2(opacity) } };
      if (variable) paint.variable = variable;
      out.push(paint);
    } else if (p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_RADIAL' || p.type === 'GRADIENT_ANGULAR' || p.type === 'GRADIENT_DIAMOND') {
      const stops = [];
      for (const s of p.gradientStops) {
        const variable = await variableName(ctx, s.boundVariables ? s.boundVariables.color : undefined);
        const stop: { position: number; color: RGBA; variable?: string } = { position: round2(s.position), color: { r: s.color.r, g: s.color.g, b: s.color.b, a: round2(s.color.a) } };
        if (variable) stop.variable = variable;
        stops.push(stop);
      }
      const type = p.type === 'GRADIENT_LINEAR' ? 'linear' : p.type === 'GRADIENT_RADIAL' ? 'radial' : p.type === 'GRADIENT_ANGULAR' ? 'angular' : 'diamond';
      out.push(Object.assign({ kind: 'gradient' as const, type, stops, opacity: round2(opacity) } as const, gradientPlace(type, p.gradientTransform, width, height)));
    } else if (p.type === 'IMAGE') {
      const image: SnapPaint = { kind: 'image', scaleMode: p.scaleMode.toLowerCase() as 'fill' | 'fit' | 'crop' | 'tile', opacity: round2(opacity) };
      if (p.imageHash) image.hash = p.imageHash;
      const filters = p.filters as Record<string, number | undefined> | undefined;
      if (p.scaleMode === 'CROP' || p.rotation || (filters && Object.keys(filters).some((k) => !!filters[k]))) image.edited = true;
      if (p.scaleMode === 'TILE' && p.scalingFactor) image.tile = round2(p.scalingFactor);
      out.push(image);
    } else {
      out.push({ kind: 'other', type: p.type });
    }
  }
  return out;
}

async function readEffects(ctx: Ctx, effects: ReadonlyArray<Effect>): Promise<SnapEffect[]> {
  const out: SnapEffect[] = [];
  for (const e of effects) {
    if ('visible' in e && e.visible === false) continue;
    if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW') {
      const variable = await variableName(ctx, e.boundVariables ? e.boundVariables.color : undefined);
      const effect: SnapEffect = {
        kind: e.type === 'DROP_SHADOW' ? 'drop-shadow' : 'inner-shadow',
        color: { r: e.color.r, g: e.color.g, b: e.color.b, a: round2(e.color.a) },
        x: round2(e.offset.x),
        y: round2(e.offset.y),
        blur: round2(e.radius),
        spread: round2(e.spread || 0),
      };
      if (variable) effect.variable = variable;
      out.push(effect);
    } else if (e.type === 'LAYER_BLUR' || e.type === 'BACKGROUND_BLUR') {
      out.push({ kind: e.type === 'LAYER_BLUR' ? 'layer-blur' : 'background-blur', x: 0, y: 0, blur: round2(e.radius), spread: 0 });
    } else {
      out.push({ kind: 'other', label: String(e.type).toLowerCase().replace(/_/g, ' '), x: 0, y: 0, blur: 0, spread: 0 });
    }
  }
  return out;
}

/** Track sizes as CSS, or undefined when every track has an equal share. */
function tracks(sizes: ReadonlyArray<GridTrackSize> | undefined): string[] | undefined {
  if (!sizes || sizes.length === 0 || sizes.every((t) => t.type === 'FLEX' && (t.value === undefined || t.value === 1))) return undefined;
  return sizes.map((t) => (t.type === 'FIXED' ? `${round2(t.value || 0)}px` : t.type === 'FLEX' ? `minmax(0, ${t.value || 1}fr)` : 'auto'));
}

function readLayout(node: SceneNode): SnapLayout {
  const layout = blankLayout();
  if (!('layoutMode' in node) || node.layoutMode === 'NONE') return layout;
  layout.mode = node.layoutMode === 'HORIZONTAL' ? 'row' : node.layoutMode === 'VERTICAL' ? 'column' : 'grid';
  layout.padding = { top: round2(node.paddingTop), right: round2(node.paddingRight), bottom: round2(node.paddingBottom), left: round2(node.paddingLeft) };
  if (layout.mode === 'grid') {
    layout.columns = node.gridColumnCount;
    layout.gap = round2(node.gridColumnGap);
    layout.crossGap = round2(node.gridRowGap);
    const columns = tracks(node.gridColumnSizes);
    const rows = tracks(node.gridRowSizes);
    if (columns) layout.columnTracks = columns;
    if (rows) layout.rowTracks = rows;
    // Equal rows only share the height when there is a height to share.
    else if (node.gridRowCount > 1 && node.layoutSizingVertical !== 'HUG') layout.rowTracks = [`repeat(${node.gridRowCount}, minmax(0, 1fr))`];
    return layout;
  }
  layout.wrap = node.layoutWrap === 'WRAP';
  layout.gap = round2(node.itemSpacing);
  layout.crossGap = round2(node.counterAxisSpacing || 0);
  const primary = node.primaryAxisAlignItems;
  layout.justify = primary === 'CENTER' ? 'center' : primary === 'MAX' ? 'end' : primary === 'SPACE_BETWEEN' ? 'between' : 'start';
  const counter = node.counterAxisAlignItems;
  layout.align = counter === 'CENTER' ? 'center' : counter === 'MAX' ? 'end' : counter === 'BASELINE' ? 'baseline' : 'start';
  layout.spreadLines = layout.wrap && node.counterAxisAlignContent === 'SPACE_BETWEEN';
  if (layout.gap < 0 && node.itemReverseZIndex) layout.firstOnTop = true;
  return layout;
}

function sizingOf(value: string): Sizing {
  return value === 'HUG' ? 'hug' : value === 'FILL' ? 'fill' : 'fixed';
}

function readSizing(node: SceneNode, parentIsAuto: boolean): { horizontal: Sizing; vertical: Sizing } {
  let horizontal: Sizing = 'fixed';
  let vertical: Sizing = 'fixed';
  // Reading these on a layer that has nothing to do with auto-layout can throw in older builds.
  try {
    if ('layoutSizingHorizontal' in node) {
      horizontal = sizingOf(node.layoutSizingHorizontal);
      vertical = sizingOf(node.layoutSizingVertical);
    }
  } catch (_e) {
    horizontal = 'fixed';
    vertical = 'fixed';
  }
  if (node.type === 'TEXT') {
    // A text layer hugs according to its resize setting, whatever its parent is.
    if (horizontal !== 'fill') horizontal = node.textAutoResize === 'WIDTH_AND_HEIGHT' ? 'hug' : 'fixed';
    if (vertical !== 'fill') vertical = node.textAutoResize === 'WIDTH_AND_HEIGHT' || node.textAutoResize === 'HEIGHT' ? 'hug' : 'fixed';
  } else if (!('layoutMode' in node) || node.layoutMode === 'NONE') {
    // Only auto-layout frames can hug. Everything else has the size it was drawn at.
    if (horizontal === 'hug') horizontal = 'fixed';
    if (vertical === 'hug') vertical = 'fixed';
  }
  if (!parentIsAuto) {
    if (horizontal === 'fill') horizontal = 'fixed';
    if (vertical === 'fill') vertical = 'fixed';
  }
  return { horizontal, vertical };
}

async function readStroke(ctx: Ctx, node: SceneNode, mixed: string[]): Promise<SnapStroke | null> {
  if (!('strokes' in node) || node.strokes.length === 0) return null;
  const paints = await readPaints(ctx, node.strokes, node.width, node.height);
  if (paints.length === 0) return null;
  let weights = { top: 1, right: 1, bottom: 1, left: 1 };
  if ('strokeTopWeight' in node) {
    weights = { top: round2(node.strokeTopWeight), right: round2(node.strokeRightWeight), bottom: round2(node.strokeBottomWeight), left: round2(node.strokeLeftWeight) };
  } else if (node.strokeWeight !== figma.mixed) {
    const w = round2(node.strokeWeight);
    weights = { top: w, right: w, bottom: w, left: w };
  } else {
    mixed.push('stroke weight');
  }
  const stroke: SnapStroke = {
    paints,
    weights,
    align: node.strokeAlign === 'OUTSIDE' ? 'outside' : node.strokeAlign === 'CENTER' ? 'center' : 'inside',
    dashed: 'dashPattern' in node && node.dashPattern.length > 0,
  };
  if ('strokesIncludedInLayout' in node && node.strokesIncludedInLayout) stroke.inLayout = true;
  const style = await styleName(ctx, 'strokeStyleId' in node ? node.strokeStyleId : undefined);
  if (style) stroke.style = style;
  return stroke;
}

/** The value for the whole text, or the first character's value when the text mixes several. */
function firstOf<T>(value: T | Mixed, fromFirst: () => T | Mixed, label: string, mixed: string[]): T | null {
  if (value !== figma.mixed) return value as T;
  mixed.push(label);
  try {
    const v = fromFirst();
    return v === figma.mixed ? null : (v as T);
  } catch (_e) {
    return null;
  }
}

const lineHeightOf = (value: LineHeight | null): SnapLineHeight => (!value || value.unit === 'AUTO' ? { unit: 'auto' } : { unit: value.unit === 'PIXELS' ? 'px' : 'percent', value: round2(value.value) });
const spacingOf = (value: LetterSpacing | null): SnapText['letterSpacing'] => (value ? { unit: value.unit === 'PIXELS' ? 'px' : 'percent', value: round2(value.value) } : { unit: 'percent', value: 0 });
const caseOf = (value: TextCase): SnapText['textCase'] => (value === 'UPPER' ? 'upper' : value === 'LOWER' ? 'lower' : value === 'TITLE' ? 'title' : value === 'SMALL_CAPS' || value === 'SMALL_CAPS_FORCED' ? 'small-caps' : 'none');
const decorationOf = (value: TextDecoration): SnapText['decoration'] => (value === 'UNDERLINE' ? 'underline' : value === 'STRIKETHROUGH' ? 'strikethrough' : 'none');

/** The stretches of a text layer with their own look, plus whether the whole layer is a list. */
async function readRuns(ctx: Ctx, node: TextNode): Promise<{ runs: SnapRun[]; list?: SnapText['list'] }> {
  if (node.characters.length === 0) return { runs: [] };
  const parts = node.getStyledTextSegments(['fontName', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration', 'fills', 'hyperlink', 'listOptions']);
  const runs: SnapRun[] = [];
  for (const p of parts) {
    const fills = await readPaints(ctx, p.fills, node.width, node.height);
    const run: SnapRun = {
      characters: p.characters,
      fontFamily: p.fontName.family,
      fontStyle: p.fontName.style,
      fontWeight: p.fontWeight,
      italic: isItalicStyle(p.fontName.style),
      fontSize: round2(p.fontSize),
      lineHeight: lineHeightOf(p.lineHeight),
      letterSpacing: spacingOf(p.letterSpacing),
      textCase: caseOf(p.textCase),
      decoration: decorationOf(p.textDecoration),
    };
    const top = fills[fills.length - 1];
    if (top) run.fill = top;
    if (p.hyperlink && p.hyperlink.type === 'URL') run.link = p.hyperlink.value;
    runs.push(run);
  }
  const kinds = parts.map((p) => p.listOptions.type);
  const list = kinds.every((k) => k === 'ORDERED') ? 'ordered' : kinds.every((k) => k === 'UNORDERED') ? 'unordered' : undefined;
  return { runs, list };
}

const linePixels = (t: SnapText): number => (t.lineHeight.unit === 'px' ? t.lineHeight.value : t.lineHeight.unit === 'percent' ? (t.fontSize * t.lineHeight.value) / 100 : t.fontSize * 1.2) || t.fontSize;

async function readText(ctx: Ctx, node: TextNode, mixed: string[]): Promise<SnapText> {
  const font = firstOf<FontName>(node.fontName, () => node.getRangeFontName(0, 1), 'font', mixed) || { family: 'Inter', style: 'Regular' };
  const size = firstOf<number>(node.fontSize, () => node.getRangeFontSize(0, 1), 'font size', mixed) || 12;
  const lineHeight = firstOf<LineHeight>(node.lineHeight, () => node.getRangeLineHeight(0, 1), 'line height', mixed);
  const spacing = firstOf<LetterSpacing>(node.letterSpacing, () => node.getRangeLetterSpacing(0, 1), 'letter spacing', mixed);
  const textCase = firstOf<TextCase>(node.textCase, () => node.getRangeTextCase(0, 1), 'case', mixed) || 'ORIGINAL';
  const decoration = firstOf<TextDecoration>(node.textDecoration, () => node.getRangeTextDecoration(0, 1), 'decoration', mixed) || 'NONE';
  const styleId = firstOf<string>(node.textStyleId, () => node.getRangeTextStyleId(0, 1), 'text style', mixed);
  const weight = node.fontWeight !== figma.mixed ? node.fontWeight : weightFromStyle(font.style);
  const text: SnapText = {
    characters: node.characters,
    fontFamily: font.family,
    fontStyle: font.style,
    fontWeight: weight,
    italic: isItalicStyle(font.style),
    fontSize: round2(size),
    lineHeight: lineHeightOf(lineHeight),
    letterSpacing: spacingOf(spacing),
    alignH: node.textAlignHorizontal === 'CENTER' ? 'center' : node.textAlignHorizontal === 'RIGHT' ? 'right' : node.textAlignHorizontal === 'JUSTIFIED' ? 'justify' : 'left',
    alignV: node.textAlignVertical === 'CENTER' ? 'center' : node.textAlignVertical === 'BOTTOM' ? 'bottom' : 'top',
    textCase: caseOf(textCase),
    decoration: decorationOf(decoration),
    truncate: node.textTruncation === 'ENDING' || node.textAutoResize === 'TRUNCATE',
    maxLines: node.maxLines || 0,
  };
  // A box of a fixed height that cuts its text off shows as many lines as fit, without saying how many that is.
  if (text.truncate && text.maxLines === 0 && node.textAutoResize !== 'WIDTH_AND_HEIGHT') text.maxLines = Math.max(1, Math.floor((node.height + 0.5) / linePixels(text)));
  const style = await styleName(ctx, styleId || undefined);
  if (style) text.style = style;
  try {
    const { runs, list } = await readRuns(ctx, node);
    if (runs.length > 1) text.runs = runs;
    if (list) text.list = list;
  } catch (_e) {
    // The first character's look still stands, and `mixed` says what was left out.
  }
  return text;
}

const BOUND_FIELDS: Array<[string, string]> = [
  ['width', 'width'],
  ['height', 'height'],
  ['itemSpacing', 'gap'],
  ['counterAxisSpacing', 'crossGap'],
  ['paddingTop', 'paddingTop'],
  ['paddingRight', 'paddingRight'],
  ['paddingBottom', 'paddingBottom'],
  ['paddingLeft', 'paddingLeft'],
  ['cornerRadius', 'radius'],
  ['topLeftRadius', 'radius'],
  ['strokeWeight', 'strokeWeight'],
  ['opacity', 'opacity'],
  ['minWidth', 'minWidth'],
  ['maxWidth', 'maxWidth'],
  ['minHeight', 'minHeight'],
  ['maxHeight', 'maxHeight'],
  ['fontSize', 'fontSize'],
  ['lineHeight', 'lineHeight'],
  ['letterSpacing', 'letterSpacing'],
  ['fontFamily', 'fontFamily'],
  ['fontWeight', 'fontWeight'],
];

async function readBound(ctx: Ctx, node: SceneNode): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const bound = ('boundVariables' in node ? node.boundVariables : undefined) as Record<string, unknown> | undefined;
  if (!bound) return out;
  for (const [field, key] of BOUND_FIELDS) {
    const entry = bound[field];
    // Text fields hold a list with one entry per stretch. Only a single one speaks for the whole layer.
    const alias = Array.isArray(entry) ? (entry.length === 1 ? entry[0] : undefined) : entry;
    if (!alias || out[key]) continue;
    const name = await variableName(ctx, alias as VariableAlias);
    if (name) out[key] = name;
  }
  return out;
}

/** 0 to 3 quarter turns to the left, or null for anything in between. */
function quarterTurns(rotation: number): number | null {
  const turns = Math.round(rotation / 90);
  return Math.abs(rotation - turns * 90) < 0.01 ? ((turns % 4) + 4) % 4 : null;
}

function kindOf(node: SceneNode): SnapKind {
  if (node.type === 'TEXT') return 'text';
  if (node.type === 'RECTANGLE') return 'rect';
  if (CONTAINERS.indexOf(node.type) !== -1 || GROUPS.indexOf(node.type) !== -1) {
    // A mask changes what its siblings look like, and CSS has no simple match. Treat the whole layer as artwork.
    if ('children' in node && node.children.some((c) => 'isMask' in c && c.isMask && c.visible)) return 'vector';
    return GROUPS.indexOf(node.type) !== -1 ? 'group' : 'frame';
  }
  if (node.type === 'ELLIPSE') {
    const arc = node.arcData;
    const full = arc.innerRadius === 0 && Math.abs(Math.abs(arc.endingAngle - arc.startingAngle) - Math.PI * 2) < 0.001;
    return full ? 'ellipse' : 'vector';
  }
  if (node.type === 'LINE') return quarterTurns(node.rotation) === null ? 'vector' : 'line';
  return 'vector';
}

/** Figma puts "#12:3" behind the names of text, boolean and swap properties. */
export const propertyName = (raw: string): string => raw.replace(/#[^#]*$/, '');

const PROP_TYPES: Record<string, SnapProp['type']> = { VARIANT: 'variant', BOOLEAN: 'boolean', TEXT: 'text', INSTANCE_SWAP: 'swap' };

async function nodeName(ctx: Ctx, id: string): Promise<string> {
  const known = ctx.names.get(id);
  if (known !== undefined) return known;
  const node = await figma.getNodeByIdAsync(id);
  const name = !node ? '' : node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent.name : node.name;
  ctx.names.set(id, name);
  return name;
}

async function readInstance(ctx: Ctx, node: InstanceNode): Promise<SnapInstance | null> {
  try {
    const main = await node.getMainComponentAsync();
    if (!main) return null;
    let found = ctx.components.get(main.id);
    if (found === undefined) {
      const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null;
      found = { key: set ? set.id : main.id, name: set ? set.name : main.name };
      ctx.components.set(main.id, found);
    }
    if (!found) return null;
    const props: SnapProp[] = [];
    const set = node.componentProperties;
    for (const raw of Object.keys(set)) {
      const type = PROP_TYPES[set[raw].type];
      if (!type) continue;
      const value = set[raw].value;
      props.push({ name: propertyName(raw), type, value: type === 'swap' ? await nodeName(ctx, String(value)) : value });
    }
    return { key: found.key, name: found.name, props };
  } catch (_e) {
    // The component's library is gone, or its variants conflict. The layer is then read as a plain frame.
    return null;
  }
}

function readRefs(node: SceneNode): SnapNode['refs'] {
  let raw: { [field in 'visible' | 'characters' | 'mainComponent']?: string } | null = null;
  try {
    raw = 'componentPropertyReferences' in node ? node.componentPropertyReferences : null;
  } catch (_e) {
    raw = null;
  }
  if (!raw) return undefined;
  const refs: NonNullable<SnapNode['refs']> = {};
  if (raw.characters) refs.text = propertyName(raw.characters);
  if (raw.visible) refs.visible = propertyName(raw.visible);
  if (raw.mainComponent) refs.swap = propertyName(raw.mainComponent);
  return refs.text || refs.visible || refs.swap ? refs : undefined;
}

/** Where a click on this layer goes: a web address, or the name of another frame. */
async function readLink(ctx: Ctx, node: SceneNode): Promise<{ link?: string; goesTo?: string }> {
  if (node.type === 'TEXT') {
    const target = node.hyperlink;
    if (target && target !== figma.mixed && target.type === 'URL') return { link: target.value };
  }
  if (!('reactions' in node)) return {};
  for (const reaction of node.reactions) {
    if (!reaction.trigger || (reaction.trigger.type !== 'ON_CLICK' && reaction.trigger.type !== 'ON_PRESS')) continue;
    for (const action of reaction.actions || (reaction.action ? [reaction.action] : [])) {
      if (action.type === 'URL') return { link: action.url };
      if (action.type === 'NODE' && String(action.navigation) === 'NAVIGATE' && action.destinationId) return { goesTo: await nodeName(ctx, action.destinationId) };
    }
  }
  return {};
}

function readLimits(node: SceneNode): SnapLimits | undefined {
  if (!('minWidth' in node)) return undefined;
  const limits: SnapLimits = {};
  for (const field of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const) {
    const value = node[field];
    if (typeof value === 'number' && value > 0) limits[field] = round2(value);
  }
  return Object.keys(limits).length > 0 ? limits : undefined;
}

function readAlt(node: SceneNode): string | undefined {
  const texts = parseNotes(node.getPluginData(NOTES_KEY)).map((n) => n.text);
  if ('annotations' in node) for (const a of node.annotations) texts.push(a.label || a.labelMarkdown || '');
  for (const text of texts) {
    const alt = altText(text);
    if (alt !== null) return alt;
  }
  return undefined;
}

function localPosition(node: SceneNode): { x: number; y: number } {
  const parent = node.parent;
  // Layers in a group are measured from the frame around the group, so subtract the group's own position.
  if (parent && (parent.type === 'GROUP' || parent.type === 'BOOLEAN_OPERATION' || parent.type === 'TRANSFORM_GROUP')) {
    return { x: round2(node.x - parent.x), y: round2(node.y - parent.y) };
  }
  return { x: round2(node.x), y: round2(node.y) };
}

async function read(ctx: Ctx, node: SceneNode, parentIsAuto: boolean, depth: number): Promise<SnapNode> {
  ctx.count++;
  if (ctx.count % 300 === 0) await pause();
  const kind = kindOf(node);
  const mixed: string[] = [];
  const position = localPosition(node);
  const box = node.absoluteBoundingBox;
  const snap = blankNode({
    id: node.id,
    type: node.type,
    kind,
    name: node.name,
    x: position.x,
    y: position.y,
    width: round2(node.width),
    height: round2(node.height),
    pageX: round2(box ? box.x : node.absoluteTransform[0][2]),
    pageY: round2(box ? box.y : node.absoluteTransform[1][2]),
    rotation: 'rotation' in node ? round2(node.rotation) : 0,
    sizing: readSizing(node, parentIsAuto),
    absolute: parentIsAuto && 'layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE',
    opacity: 'opacity' in node ? round2(node.opacity) : 1,
    clips: 'clipsContent' in node ? node.clipsContent : false,
    bound: await readBound(ctx, node),
  });
  if (kind === 'line') {
    const turns = quarterTurns(snap.rotation) || 0;
    const length = snap.width;
    snap.line = { upright: turns % 2 === 1, before: turns < 2 };
    snap.rotation = 0;
    // The layer's own corner is at the start of the line, which is its far end after a turn.
    if (turns === 2) snap.x = round2(snap.x - length);
    if (turns === 1) snap.y = round2(snap.y - length);
    if (turns % 2 === 1) {
      snap.width = 0;
      snap.height = length;
    }
  }
  if ('blendMode' in node) snap.blend = BLEND[node.blendMode] || 'normal';
  if (kind === 'frame') snap.layout = readLayout(node);

  if ('fills' in node) {
    let fills: ReadonlyArray<Paint> | Mixed = node.fills;
    let fillStyleId: string | Mixed = 'fillStyleId' in node ? node.fillStyleId : '';
    if (fills === figma.mixed && node.type === 'TEXT' && node.characters.length > 0) {
      mixed.push('fill');
      fills = node.getRangeFills(0, 1);
      fillStyleId = node.getRangeFillStyleId(0, 1);
    }
    if (fills !== figma.mixed) snap.fills = await readPaints(ctx, fills, node.width, node.height);
    const fillStyle = await styleName(ctx, fillStyleId);
    if (fillStyle) snap.fillStyle = fillStyle;
  }
  snap.stroke = await readStroke(ctx, node, mixed);

  if ('topLeftRadius' in node) {
    snap.radius = { tl: round2(node.topLeftRadius), tr: round2(node.topRightRadius), br: round2(node.bottomRightRadius), bl: round2(node.bottomLeftRadius) };
  } else if ('cornerRadius' in node && typeof node.cornerRadius === 'number') {
    const r = round2(node.cornerRadius);
    snap.radius = { tl: r, tr: r, br: r, bl: r };
  }
  if ('effects' in node) snap.effects = await readEffects(ctx, node.effects);
  const effectStyle = await styleName(ctx, 'effectStyleId' in node ? node.effectStyleId : undefined);
  if (effectStyle) snap.effectStyle = effectStyle;
  if (node.type === 'TEXT') snap.text = await readText(ctx, node, mixed);
  snap.mixed = mixed;

  const limits = readLimits(node);
  if (limits) snap.limits = limits;
  if (depth > 0 || node.type === 'INSTANCE') {
    const refs = readRefs(node);
    if (refs) snap.refs = refs;
  }
  if (node.type === 'INSTANCE') {
    const instance = await readInstance(ctx, node);
    if (instance) snap.instance = instance;
  }
  const { link, goesTo } = await readLink(ctx, node);
  if (link) snap.link = link;
  if (goesTo) snap.goesTo = goesTo;
  const alt = readAlt(node);
  if (alt !== undefined) snap.alt = alt;
  const parent = node.parent;
  const around = parent && 'absoluteBoundingBox' in parent ? parent.absoluteBoundingBox : null;
  if (snap.rotation !== 0 && box) {
    snap.art = { x: around ? round2(box.x - around.x) : snap.x, y: around ? round2(box.y - around.y) : snap.y, width: round2(box.width), height: round2(box.height) };
  }
  // A straight path has no thickness either, and a picture of nothing would be nothing. Its stroke gives it a size.
  const ink = kind === 'vector' && box && (box.width < 1 || box.height < 1) && 'absoluteRenderBounds' in node ? node.absoluteRenderBounds : null;
  if (ink) snap.art = { x: around ? round2(ink.x - around.x) : snap.x, y: around ? round2(ink.y - around.y) : snap.y, width: round2(ink.width), height: round2(ink.height) };
  if (depth > 0 && (!parentIsAuto || snap.absolute) && 'constraints' in node) {
    const right = node.constraints.horizontal === 'MAX';
    const bottom = node.constraints.vertical === 'MAX';
    if (right || bottom) snap.pin = { right, bottom };
  }
  if (parentIsAuto && !snap.absolute && parent && 'layoutMode' in parent && parent.layoutMode === 'GRID' && 'gridColumnSpan' in node) {
    snap.cell = { column: node.gridColumnAnchorIndex + 1, row: node.gridRowAnchorIndex + 1, columnSpan: node.gridColumnSpan, rowSpan: node.gridRowSpan };
    if (node.gridChildHorizontalAlign === 'CENTER' || node.gridChildHorizontalAlign === 'MAX') snap.cell.alignX = node.gridChildHorizontalAlign === 'MAX' ? 'end' : 'center';
    if (node.gridChildVerticalAlign === 'CENTER' || node.gridChildVerticalAlign === 'MAX') snap.cell.alignY = node.gridChildVerticalAlign === 'MAX' ? 'end' : 'center';
  }

  if ((kind === 'frame' || kind === 'group') && 'children' in node && depth < ctx.maxDepth) {
    const auto = snap.layout.mode !== 'none';
    for (const child of node.children) {
      if (!child.visible || child.type === 'SLICE') continue;
      if (ctx.count >= ctx.max) {
        ctx.truncated = true;
        break;
      }
      snap.children.push(await read(ctx, child, auto, depth + 1));
    }
    if (snap.layout.mode === 'grid') tidyCells(snap.children, snap.layout.columns);
  }
  return snap;
}

/** Read a layer and everything visible inside it. */
export async function snapshotNode(node: SceneNode, options: SnapshotOptions = {}): Promise<Snapshot> {
  const ctx: Ctx = {
    reader: new VariableReader(),
    variables: [],
    components: new Map(),
    names: new Map(),
    styles: new Map(),
    count: 0,
    max: options.maxLayers === undefined ? MAX_LAYERS : options.maxLayers,
    maxDepth: options.maxDepth === undefined ? Infinity : options.maxDepth,
    truncated: false,
  };
  const parent = node.parent;
  const parentIsAuto = !!parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE';
  const root = await read(ctx, node, parentIsAuto, 0);
  const snapshot: Snapshot = { root, count: ctx.count, truncated: ctx.truncated };
  const variables: SnapVariable[] = [];
  for (const id of ctx.variables.slice(0, MAX_VARIABLES)) {
    const known = await ctx.reader.describe(id);
    if (known) variables.push(known);
  }
  if (variables.length > 0) snapshot.variables = variables;
  return snapshot;
}

/** The layer's parent without its children, so CSS can tell how the layer is placed. Null at the top of a page. */
export async function snapshotParent(node: SceneNode): Promise<SnapNode | null> {
  const parent = node.parent;
  if (!parent || parent.type === 'PAGE' || parent.type === 'DOCUMENT') return null;
  return (await snapshotNode(parent as SceneNode, { maxDepth: 0 })).root;
}

/** What the tools that work on one layer get back. */
export interface SelectionSnapshot {
  /** Null when nothing is selected. */
  snapshot: Snapshot | null;
  /** How many layers are selected. Only the first is read. */
  selected: number;
}

export async function snapshotSelection(options: SnapshotOptions = {}): Promise<SelectionSnapshot> {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) return { snapshot: null, selected: 0 };
  return { snapshot: await snapshotNode(selection[0], options), selected: selection.length };
}
