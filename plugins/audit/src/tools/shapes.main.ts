// Contrast of icons and control edges, sandbox side, and the two pictures that measuring off pixels needs.
import { nodePath, solidPaint } from '@ofp/sandbox';
import { contrastRatio, rgbToHex, type RGB } from '@ofp/shared';
import { flattenPaints, resolveColors, type Backdrop, type PaintFix } from '../lib/contrast';
import { DRAWING_PIECES, NONTEXT_RATIO, edgedTerm, isDisabledName, isIconSize, isSmallControl, type ShapeResult, type ShapeRow } from '../lib/nontext';
import { cutsThrough, type Clipper, type Place } from '../lib/measured';
import type { ScopeArg } from '../lib/scope';
import { breathe, isGenerated, newPace, pageBox, resolveScope, walkScope } from './common.main';
import { chainFor, fixOnce, newReader, paintsOf, type Reader } from './contrast.main';

const PIECES: Partial<Record<SceneNode['type'], true>> = { VECTOR: true, BOOLEAN_OPERATION: true, STAR: true, POLYGON: true, ELLIPSE: true, RECTANGLE: true, LINE: true };
const DRAWN: Partial<Record<SceneNode['type'], true>> = { VECTOR: true, BOOLEAN_OPERATION: true, STAR: true, POLYGON: true };
const HOLDS: Partial<Record<SceneNode['type'], true>> = { FRAME: true, GROUP: true, INSTANCE: true, COMPONENT: true };

type Part = 'fill' | 'stroke';

/** One coloured part of an icon or control against what is around it. */
interface Look {
  node: SceneNode;
  part: Part;
  color: RGB;
  alpha: number;
  fg: RGB;
  bg: RGB;
  ratio: number;
  chain: Backdrop[];
}

const opacityOf = (node: SceneNode) => ('opacity' in node ? node.opacity : 1);
const hasStroke = (node: SceneNode) => 'strokes' in node && node.strokes.length > 0 && 'strokeWeight' in node && node.strokeWeight !== 0;

/** Fill and stroke of one layer, each with its ratio. A string is the reason it cannot be worked out. */
function looks(node: SceneNode, reader: Reader): Look[] | string {
  const out: Look[] = [];
  let blocked = '';
  const chain = chainFor(node, reader);
  for (const part of ['stroke', 'fill'] as Part[]) {
    if (part === 'stroke' ? !hasStroke(node) : !('fills' in node)) continue;
    const flat = flattenPaints(paintsOf(part === 'stroke' ? (node as GeometryMixin).strokes : (node as GeometryMixin).fills));
    if (!flat.ok) {
      if (flat.reason !== 'none') blocked = `Has ${flat.reason === 'image' ? 'an image' : flat.reason === 'gradient' ? 'a gradient' : 'a pattern'} ${part}`;
      continue;
    }
    const seen = resolveColors({ color: flat.color, alpha: flat.alpha * opacityOf(node) }, chain, reader.page);
    if (!seen.ok) return `${seen.reason === 'image' ? 'Image' : seen.reason === 'gradient' ? 'Gradient' : 'Pattern or shader'} behind it`;
    out.push({ node, part, color: flat.color, alpha: flat.alpha, fg: seen.fg, bg: seen.bg, ratio: contrastRatio(seen.fg, seen.bg), chain });
  }
  return out.length === 0 && blocked ? blocked : out;
}

/** The drawn pieces when a layer holds nothing but shapes, at least one of them a vector. Null when it is not an icon. */
function iconPieces(node: SceneNode): SceneNode[] | null {
  const box = node.absoluteBoundingBox;
  if (!box || !isIconSize(box.width, box.height)) return null;
  if (DRAWN[node.type]) return [node];
  if (!HOLDS[node.type]) return null;
  const pieces: SceneNode[] = [];
  let drawn = false;
  let steps = 0;
  const stack: SceneNode[] = [node];
  while (stack.length > 0) {
    if (++steps > 80) return null;
    const at = stack.pop() as SceneNode;
    if (!at.visible) continue;
    if (PIECES[at.type]) {
      if ('isMask' in at && at.isMask) continue;
      pieces.push(at);
      if (DRAWN[at.type]) drawn = true;
    } else if (HOLDS[at.type] && 'children' in at) for (const kid of at.children) stack.push(kid);
    else return null;
  }
  return drawn ? pieces : null;
}

/** A vector that sits among many others is part of a drawing. */
function inDrawing(node: SceneNode): boolean {
  const parent = node.parent;
  if (!DRAWN[node.type] || !parent || !('children' in parent)) return false;
  let count = 0;
  for (const kid of parent.children) if (DRAWN[kid.type as SceneNode['type']] && ++count > DRAWING_PIECES) return true;
  return false;
}

/** The layer that draws a control's edge: the control itself, or the box inside it. */
function edgeLayer(control: SceneNode, term: string): SceneNode | null {
  const draws = (n: SceneNode) => n.visible && ((hasStroke(n) && paintsOf((n as GeometryMixin).strokes).length > 0) || ('fills' in n && paintsOf(n.fills).length > 0));
  const small = isSmallControl(term);
  let level: SceneNode[] = [control];
  let steps = 0;
  for (let depth = 0; depth < 4 && level.length > 0; depth++) {
    const next: SceneNode[] = [];
    for (const n of level) {
      if (++steps > 150) return null;
      const fits = small ? n.width <= 72 && n.height <= 48 : n.width >= control.width * 0.5;
      if (n.visible && (HOLDS[n.type] || n.type === 'RECTANGLE' || n.type === 'ELLIPSE') && fits && draws(n)) return n;
      if (n.visible && 'children' in n) for (const kid of n.children.slice(0, 20)) next.push(kid);
    }
    level = next;
  }
  return null;
}

const strongest = (list: ReadonlyArray<Look>) => list.reduce((a, b) => (b.ratio > a.ratio ? b : a));

function fixFor(look: Look, reader: Reader): PaintFix | null {
  return fixOnce({ color: look.color, paintOpacity: look.alpha, layerOpacity: opacityOf(look.node), chain: look.chain, page: reader.page, target: NONTEXT_RATIO }, reader);
}

interface Found {
  kind: ShapeRow['kind'];
  look: Look;
  /** Every part that shares the paint, so an icon of several pieces stays one colour. */
  same: Look[];
}

function readIcon(pieces: ReadonlyArray<SceneNode>, reader: Reader): Found | string {
  const all: Look[] = [];
  let blocked = '';
  for (const piece of pieces) {
    const list = looks(piece, reader);
    if (typeof list === 'string') blocked = list;
    else for (const l of list) all.push(l);
  }
  if (blocked) return blocked;
  if (all.length === 0) return '';
  const best = strongest(all);
  return { kind: 'icon', look: best, same: all.filter((l) => rgbToHex(l.color) === rgbToHex(best.color) && l.alpha === best.alpha) };
}

function readEdge(node: SceneNode, term: string, reader: Reader): Found | string {
  const layer = edgeLayer(node, term);
  if (!layer) return '';
  const list = looks(layer, reader);
  if (typeof list === 'string') return list;
  // A fill in the colour of the page is no edge at all, and a control may do without one.
  const seen = list.filter((l) => l.part === 'stroke' || l.ratio > 1.04);
  if (seen.length === 0) return '';
  const best = strongest(seen);
  const stroke = seen.find((l) => l.part === 'stroke');
  // When neither is strong enough the border is what gets changed: a darker fill would make the text inside harder to read.
  const look = best.ratio >= NONTEXT_RATIO || !stroke ? best : stroke;
  return { kind: 'edge', look, same: [look] };
}

const setName = (c: ComponentNode) => (c.parent && c.parent.type === 'COMPONENT_SET' ? c.parent.name : c.name);

/** Largest control looked up by its component, so whole screens and sections cost nothing. */
const CONTROL_MAX = 120;

/** The word that makes a layer a control with an edge. An instance called "Email" is one when its component is an input. */
async function controlTerm(node: SceneNode): Promise<string | null> {
  if (!HOLDS[node.type]) return null;
  const term = edgedTerm(node.type === 'COMPONENT' ? setName(node) : node.name);
  if (term || node.type !== 'INSTANCE' || node.height > CONTROL_MAX) return term;
  const main = await node.getMainComponentAsync().catch(() => null);
  return main ? edgedTerm(setName(main)) : null;
}

/** What a layer is, if it is an icon or a control with an edge. */
async function readShape(node: SceneNode, reader: Reader, pieces: SceneNode[] | null, only?: ShapeRow['kind']): Promise<Found | string> {
  const term = only === 'icon' ? null : await controlTerm(node);
  if (term) return readEdge(node, term, reader);
  if (only === 'edge') return '';
  return pieces ? readIcon(pieces, reader) : '';
}

function isDisabled(node: SceneNode): boolean {
  if (isDisabledName(node.name)) return true;
  if (node.type !== 'INSTANCE') return false;
  const props = node.componentProperties;
  return Object.keys(props).some((key) => {
    const p = props[key];
    return (p.type === 'VARIANT' && isDisabledName(String(p.value))) || (p.value === true && isDisabledName(key.split('#')[0])) || (p.type === 'VARIANT' && isDisabledName(key) && /^(true|yes|on)$/i.test(String(p.value)));
  });
}

/** Largest picture asked for, in pixels, so a full-width heading does not take seconds. */
const MOST_PIXELS = 900000;

export interface SamplePictures {
  id: string;
  /** Why there are no pictures. */
  why?: string;
  scale: number;
  place: Place;
  alone: { bytes: Uint8Array } | null;
  seen: { bytes: Uint8Array } | null;
}

/** What the frames around a layer do to it: where they cut it off and how much they fade it. */
function placeOf(node: SceneNode, box: Rect, scale: number): Place {
  const clippers: Clipper[] = [];
  let fade: number | null = 1;
  const plain = (n: SceneNode) => (!('blendMode' in n) || n.blendMode === 'PASS_THROUGH' || n.blendMode === 'NORMAL') && (!('effects' in n) || n.effects.every((e) => !e.visible || e.type === 'DROP_SHADOW' || e.type === 'BACKGROUND_BLUR'));
  if (!plain(node)) fade = null;
  for (let up: BaseNode | null = node.parent; up && up.type !== 'PAGE' && up.type !== 'DOCUMENT'; up = up.parent) {
    const at = up as SceneNode;
    if ('clipsContent' in at && at.clipsContent) clippers.push({ transform: at.absoluteTransform, width: at.width, height: at.height });
    if (!plain(at)) fade = null;
    else if (fade !== null) fade *= opacityOf(at);
  }
  return { cuts: cutsThrough(box, clippers, scale), fade };
}

export const shapeHandlers = {
  /** Every icon and every control edge in scope, against 3 to 1. */
  'contrast.shapes': async (p: { scope: ScopeArg }): Promise<ShapeResult> => {
    const { roots, info } = await resolveScope(p.scope);
    const reader = newReader();
    const rows: ShapeRow[] = [];
    const unmeasured: ShapeResult['unmeasured'] = [];
    const controls = new Set<string>();
    let disabled = 0;
    const pace = newPace();
    const inside = new Map<string, boolean>();
    /** Parents come before their children in the walk, so one step up is enough. */
    const insideControl = (node: SceneNode) => {
      const up = node.parent;
      const is = !!up && (controls.has(up.id) || inside.get(up.id) === true);
      inside.set(node.id, is);
      return is;
    };
    for (const node of walkScope(roots, pace)) {
      await breathe(pace);
      if (isGenerated(node) || !node.visible || ('opacity' in node && node.opacity <= 0)) {
        pace.skip = true;
        continue;
      }
      const isHolder = HOLDS[node.type] === true;
      if (!isHolder && !DRAWN[node.type]) continue;
      if (isHolder && isDisabled(node)) {
        disabled++;
        pace.skip = true;
        continue;
      }
      const pieces = iconPieces(node);
      let found = await readShape(node, reader, pieces, insideControl(node) ? 'icon' : undefined);
      const isIcon = (typeof found === 'string' || found.kind === 'icon') && pieces !== null;
      if (isIcon) {
        pace.skip = true;
        if (inDrawing(node)) found = '';
      }
      const base = { id: node.id, name: node.name, path: nodePath(node) };
      if (typeof found === 'string') {
        if (found && isIcon) unmeasured.push({ ...base, reason: found });
        continue;
      }
      const { look } = found;
      if (found.kind === 'edge') controls.add(node.id);
      const ok = look.ratio >= NONTEXT_RATIO;
      const fix = ok ? null : fixFor(look, reader);
      rows.push({
        ...base,
        kind: found.kind,
        part: look.part,
        fg: rgbToHex(look.fg),
        bg: rgbToHex(look.bg),
        ratio: look.ratio,
        ok,
        fix: fix ? { hex: fix.hex, ratio: fix.ratio, adds: found.kind === 'edge' && look.part === 'fill' } : null,
      });
    }
    return { scope: info, rows, unmeasured, disabled };
  },

  /** Recolour icons and borders so they reach 3 to 1. A control with only a pale fill gets a border. Each is measured again first. */
  'contrast.fixShapes': async (p: { ids: string[] }): Promise<{ applied: number; skipped: number; reason: string }> => {
    const reader = newReader();
    let applied = 0;
    let skipped = 0;
    let reason = '';
    const skip = (why: string) => {
      skipped++;
      if (!reason) reason = why;
    };
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') {
        skip('The layer is gone.');
        continue;
      }
      const found = await readShape(node as SceneNode, reader, iconPieces(node as SceneNode));
      if (typeof found === 'string') {
        skip(found ? `${found}.` : 'It is no longer an icon or a control.');
        continue;
      }
      if (found.look.ratio >= NONTEXT_RATIO) continue;
      const fix = fixFor(found.look, reader);
      if (!fix) {
        skip('No shade of the colour passes there.');
        continue;
      }
      try {
        const paint = solidPaint(fix.color, fix.opacity);
        for (const look of found.same) {
          const at = look.node as SceneNode & GeometryMixin;
          if (look.part === 'stroke') at.strokes = [paint];
          else if (found.kind === 'edge') {
            // Auto layout can make room for a border. A new one goes over the padding, so nothing moves.
            if ('strokesIncludedInLayout' in at && at.strokesIncludedInLayout) at.strokesIncludedInLayout = false;
            at.strokes = [paint];
            if (at.strokeWeight === 0) at.strokeWeight = 1;
            at.strokeAlign = 'INSIDE';
          } else at.fills = [paint];
        }
        applied++;
      } catch (_e) {
        skip('Figma would not change the layer.');
      }
    }
    if (applied > 0) figma.commitUndo();
    return { applied, skipped, reason };
  },

  /** Two pictures per layer, cut to the same box: the layer alone, and the same place with everything around it. */
  'contrast.sample': async (p: { ids: string[] }): Promise<SamplePictures[]> => {
    const out: SamplePictures[] = [];
    // Notes and focus numbers that lie over a design would be in the picture and spoil the reading.
    const drawings = figma.currentPage.children.filter((n) => n.visible && isGenerated(n)).map(pageBox);
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      const none: SamplePictures = { id, why: 'Figma could not render it', scale: 1, place: { cuts: [], fade: 1 }, alone: null, seen: null };
      if (!node || node.removed || !('exportAsync' in node) || !('absoluteBoundingBox' in node) || !node.absoluteBoundingBox) {
        out.push(none);
        continue;
      }
      const box = node.absoluteBoundingBox;
      if (drawings.some((d) => d.x < box.x + box.width && d.y < box.y + box.height && d.x + d.width > box.x && d.y + d.height > box.y)) {
        out.push({ ...none, why: 'Notes or focus numbers lie over it. Remove them first' });
        continue;
      }
      const scale = Math.min(3, Math.max(0.1, Math.sqrt(MOST_PIXELS / Math.max(1, box.width * box.height))));
      const settings = (contentsOnly: boolean): ExportSettingsImage => ({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, contentsOnly, useAbsoluteBounds: true });
      try {
        const alone = await node.exportAsync(settings(true));
        const seen = await node.exportAsync(settings(false));
        out.push({ id, scale, place: placeOf(node as SceneNode, box, scale), alone: { bytes: alone }, seen: { bytes: seen } });
      } catch (_e) {
        out.push(none);
      }
    }
    return out;
  },
};
