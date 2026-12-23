// Shadows, sandbox side: writes a stack of shadows to the selected layers and, when asked, to a local effect style.
import { pause } from '@ofp/sandbox';
import { hexToRgb } from '@ofp/shared';
import { applyToPoint, invert, multiply, translation, type Matrix } from '../lib/geometry';
import { MAX_CORNERS, boundsOf, cleanLong, fadeLine, fall, outlines, sweep, toPath, type LongSettings, type Point } from '../lib/long-shadow';
import type { ShadowEffect } from '../lib/shadows';
import { isInherited, leadersFirst, partners } from '../sandbox/partners';
import { anchorFor, insertAfter, pageTransform, sizeOf, type LayerLists } from '../sandbox/pixels';

export interface ShadowsApplied {
  /** Layers that got the shadows. */
  applied: number;
  /** Of those, layers linked to the saved style. */
  linked: number;
  /** Selected layers that cannot have effects. */
  skipped: number;
  /** Layers that show the shadows without their spread. */
  withoutSpread: number;
  /** Layers without room for all of the shadows: Figma keeps eight on a layer. */
  cut: number;
  /** Name of the effect style that was created or updated. Empty when none was asked for. */
  style: string;
  /** True when the style already existed and was updated. */
  styleUpdated: boolean;
}

/** The outline of a layer, for a preview of its long shadow. */
export interface ShadowShape {
  name: string;
  width: number;
  height: number;
  /** SVG path data in the layer's own space. */
  path: string;
}

export interface LongApplied {
  /** Layers that have a long shadow now. */
  applied: number;
  /** Of those, layers whose earlier long shadow was replaced. */
  replaced: number;
  /** Selected layers without a visible shape. */
  skipped: number;
  /** Selected layers with too many corners for one editable path. */
  heavy: number;
  /** Selected layers inside an instance with a fill. Their shadow could only go under all of it, where nobody sees it. */
  hidden: number;
}

// On a long shadow: the layer it belongs to. Applying again replaces it.
const LONG_KEY = 'pegboard-long-shadow-for';

const painted = (paints: ReadonlyArray<Paint> | symbol | undefined): boolean => paints !== undefined && (typeof paints === 'symbol' || paints.some((p) => p.visible !== false && p.opacity !== 0));

interface Outline {
  rule: 'NONZERO' | 'EVENODD';
  shapes: Point[][];
}

/** Everything a layer draws, as outlines in its own space. Empty when it draws nothing, null when it has too many corners. */
function outlineOf(node: SceneNode): Outline[] | null {
  const base = invert(pageTransform(node));
  if (!base) return [];
  const out: Outline[] = [];
  let corners = 0;
  const add = (from: SceneNode, paths: VectorPaths) => {
    const m = multiply(base, pageTransform(from));
    for (const path of paths) {
      const shapes = outlines(path.data).map((shape) => shape.map((p) => applyToPoint(m, p.x, p.y)));
      for (const shape of shapes) corners += shape.length;
      if (shapes.length > 0) out.push({ rule: path.windingRule === 'EVENODD' ? 'EVENODD' : 'NONZERO', shapes });
    }
  };
  const visit = (n: SceneNode) => {
    if (corners > MAX_CORNERS || (n !== node && !n.visible)) return;
    const filled = 'fillGeometry' in n && painted(n.fills);
    if (filled) add(n, n.fillGeometry);
    if ('strokeGeometry' in n && painted(n.strokes)) add(n, n.strokeGeometry);
    // Whatever a filled frame holds and clips lies inside its own outline.
    if ('children' in n && n.type !== 'BOOLEAN_OPERATION' && !(filled && 'clipsContent' in n && n.clipsContent)) for (const child of n.children) visit(child);
  };
  visit(node);
  return corners > MAX_CORNERS ? null : out;
}

/** A gradient along a line inside a box, for Figma: it maps the box, 1 by 1, onto the gradient. */
function alongLine(from: Point, to: Point, width: number, height: number): Transform {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const long = dx * dx + dy * dy || 1;
  return [
    [(width * dx) / long, (height * dy) / long, -(from.x * dx + from.y * dy) / long],
    [(-width * dy) / long, (height * dx) / long, 0.5 + (from.x * dy - from.y * dx) / long],
  ];
}

function longShadow(node: SceneNode, outline: Outline[], settings: LongSettings, lists: LayerLists): VectorNode | null {
  const page = pageTransform(node);
  // The light is fixed to the page. In a turned layer's own space it comes from somewhere else.
  const inverse = invert([
    [page[0][0], page[0][1], 0],
    [page[1][0], page[1][1], 0],
  ]) as Matrix;
  const push = fall(settings);
  const d = applyToPoint(inverse, push.x, push.y);
  const shapes = outline.reduce<Point[][]>((all, o) => all.concat(o.shapes), []);
  const pieces = sweep(shapes, d.x, d.y);
  if (pieces.length === 0) return null;
  const box = boundsOf(shapes.concat(pieces));
  const vector = figma.createVector();
  // The layer's own shape goes in as well, or a hairline would show between a layer's soft edge and its shadow.
  const paths: VectorPath[] = [{ windingRule: 'NONZERO', data: toPath(pieces, box.left, box.top) }];
  for (const o of outline) paths.push({ windingRule: o.rule, data: toPath(o.shapes, box.left, box.top) });
  vector.vectorPaths = paths;
  const { r, g, b } = hexToRgb(settings.color) || { r: 0, g: 0, b: 0 };
  if (settings.fade) {
    const line = fadeLine(shapes, d.x, d.y);
    const at = (p: Point) => ({ x: p.x - box.left, y: p.y - box.top });
    vector.fills = [{ type: 'GRADIENT_LINEAR', gradientTransform: alongLine(at(line.from), at(line.to), box.width, box.height), gradientStops: [{ position: 0, color: { r, g, b, a: 1 } }, { position: 1, color: { r, g, b, a: 0 } }] }];
  } else vector.fills = [{ type: 'SOLID', color: { r, g, b } }];
  vector.strokes = [];
  vector.opacity = settings.opacity / 100;
  vector.name = `${node.name} long shadow`;
  const anchor = anchorFor(node, 'over');
  insertAfter(vector, anchor, multiply(page, translation(box.left, box.top)), true, lists);
  return vector;
}

/** Figma grows or shrinks a shadow only on these. On anything else it ignores the spread. */
const showsSpread = (node: SceneNode): boolean => node.type === 'RECTANGLE' || node.type === 'ELLIPSE' || ((node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE') && node.clipsContent && painted(node.fills));

/** Whether a shadow for this layer would end up under the background of the instance that holds it. */
function wouldHide(node: SceneNode): boolean {
  if (!isInherited(node)) return false;
  const top = anchorFor(node, 'over');
  for (let n = node.parent as SceneNode; ; n = n.parent as SceneNode) {
    if ('fills' in n && n.type !== 'BOOLEAN_OPERATION' && painted(n.fills)) return true;
    if (n === top) return false;
  }
}

const isShadow = (effect: Effect) => effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW';

/** Rebuild the effects from plain numbers, so nothing odd from the UI reaches the file. */
function toFigmaEffects(effects: ShadowEffect[], spread: boolean): Effect[] {
  const clamp01 = (n: number) => Math.min(1, Math.max(0, Number(n) || 0));
  return effects.slice(0, 8).map((e): Effect => ({
    type: e.type === 'INNER_SHADOW' ? 'INNER_SHADOW' : 'DROP_SHADOW',
    color: { r: clamp01(e.color.r), g: clamp01(e.color.g), b: clamp01(e.color.b), a: clamp01(e.color.a) },
    offset: { x: Number(e.offset.x) || 0, y: Number(e.offset.y) || 0 },
    radius: Math.max(0, Number(e.radius) || 0),
    spread: spread ? Number(e.spread) || 0 : 0,
    visible: true,
    blendMode: 'NORMAL',
  }));
}

export const shadowsHandlers = {
  /**
   * Put the shadows on every selected layer. 'replace' swaps the layer's existing drop and inner shadows and keeps
   * its blurs; 'add' keeps everything and appends. With a `styleName`, a local effect style of that name is created
   * or updated; layers that end up with nothing but these shadows are linked to it.
   * Works with nothing selected when a style name is given: then only the style is saved.
   */
  'shadows.apply': async (p: { effects: ShadowEffect[]; mode: 'replace' | 'add'; styleName: string }): Promise<ShadowsApplied> => {
    const selection = figma.currentPage.selection.slice();
    const styleName = (p.styleName || '').trim();
    if (selection.length === 0 && !styleName) throw new Error('Select a layer first, or name a style to save the shadow as.');
    if (!p.effects || p.effects.length === 0) throw new Error('There is no shadow to apply.');

    const shadows = toFigmaEffects(p.effects, true);
    const flat = toFigmaEffects(p.effects, false);
    const result: ShadowsApplied = { applied: 0, linked: 0, skipped: 0, withoutSpread: 0, cut: 0, style: '', styleUpdated: false };

    let style: EffectStyle | null = null;
    if (styleName) {
      const styles = await figma.getLocalEffectStylesAsync();
      for (const s of styles) if (s.name === styleName) style = s;
      result.styleUpdated = style !== null;
      if (!style) {
        style = figma.createEffectStyle();
        style.name = styleName;
      }
      style.effects = shadows;
      result.style = styleName;
    }

    const spreads = shadows.some((e) => (e as DropShadowEffect).spread !== 0);
    let since = 0;
    for (const { node, leaders } of await leadersFirst(selection)) {
      if (++since % 100 === 0) await pause();
      if (!('effects' in node)) {
        result.skipped++;
        continue;
      }
      if (leaders.some((leader) => 'effects' in leader && leader.effectStyleId === node.effectStyleId && JSON.stringify(leader.effects) === JSON.stringify(node.effects))) {
        // An instance whose main component just got the shadows shows them too.
        result.applied++;
        if (style && node.effectStyleId === style.id) result.linked++;
        if (spreads && !showsSpread(node)) result.withoutSpread++;
        continue;
      }
      const kept = p.mode === 'add' ? node.effects.slice() : node.effects.filter((e) => !isShadow(e));
      let flattened = spreads && !showsSpread(node);
      try {
        node.effects = kept.concat(shadows);
      } catch (_e) {
        try {
          node.effects = kept.concat(flat);
          flattened = spreads;
        } catch (_e2) {
          result.skipped++;
          continue;
        }
      }
      result.applied++;
      if (flattened) result.withoutSpread++;
      if (node.effects.length < kept.length + shadows.length) result.cut++;
      if (style && kept.length === 0 && 'setEffectStyleIdAsync' in node) {
        try {
          await node.setEffectStyleIdAsync(style.id);
          result.linked++;
        } catch (_e) {
          // The layer keeps the same shadows, just not linked to the style.
        }
      }
    }

    figma.commitUndo();
    return result;
  },

  /** The outline of the first selected layer. Null when nothing is selected or it has no shape of its own. */
  'shadows.shape': (): ShadowShape | null => {
    const node = figma.currentPage.selection[0];
    if (!node) return null;
    const outline = outlineOf(node);
    if (!outline || outline.length === 0) return null;
    const size = sizeOf(node);
    return { name: node.name, width: size.width, height: size.height, path: outline.map((o) => toPath(o.shapes)).join(' ') };
  },

  /** Put a long shadow under every selected layer: a vector of its own, which takes the place of an earlier one. */
  'shadows.long': async (p: { settings: LongSettings }): Promise<LongApplied> => {
    const selection = figma.currentPage.selection.slice();
    if (selection.length === 0) throw new Error('Select a layer first.');
    const settings = cleanLong(p.settings);
    const longs = partners(LONG_KEY);
    // A shadow of an earlier run that is selected stands for its layer.
    const { nodes, lost } = await longs.owners(selection);
    const result: LongApplied = { applied: 0, replaced: 0, skipped: lost, heavy: 0, hidden: 0 };
    let since = 0;
    for (const { node } of await leadersFirst(nodes)) {
      if (++since % 20 === 0) await pause();
      const outline = outlineOf(node);
      if (!outline) {
        result.heavy++;
        continue;
      }
      const old = await longs.find(node, false);
      if (longs.arrived(old.inherited)) {
        longs.clear(old.own);
        result.applied++;
        continue;
      }
      if (outline.length > 0 && wouldHide(node)) {
        result.hidden++;
        continue;
      }
      const shadow = longShadow(node, outline, settings, longs.lists);
      if (!shadow) {
        result.skipped++;
        continue;
      }
      longs.clear(old.own.concat(old.inherited));
      longs.join(node, shadow);
      if (old.own.length + old.inherited.length > 0) result.replaced++;
      result.applied++;
    }
    if (result.applied > 0) figma.commitUndo();
    return result;
  },
};
