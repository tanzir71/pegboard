// Contrast, sandbox side: reads each text layer's colour and what is painted behind it, and applies suggested colours.
import { firstSolid, loadFonts, nodePath, solidPaint } from '@ofp/sandbox';
import { rgbToHex, type RGB } from '@ofp/shared';
import { BLOCKER_TEXT, flattenPaints, measure, requiredAt, resolveColors, suggestFix, worstRun, type Backdrop, type ContrastResult, type ContrastRow, type FixInput, type LayerPaint, type Level, type Measure, type PaintFix, type UnmeasuredRow } from '../lib/contrast';
import type { ScopeArg } from '../lib/scope';
import { breathe, isGenerated, newPace, resolveScope, walkScope } from './common.main';

// Figma's own default canvas colour, used only if a page reports no solid background.
const CANVAS: RGB = { r: 0.96, g: 0.96, b: 0.96 };

function layerPaint(p: Paint, layerOpacity: number): LayerPaint | null {
  const opacity = (p.opacity === undefined ? 1 : p.opacity) * layerOpacity;
  if (p.visible === false || opacity <= 0) return null;
  if (p.type === 'SOLID') return { kind: 'solid', color: { r: p.color.r, g: p.color.g, b: p.color.b }, opacity };
  if (p.type === 'IMAGE' || p.type === 'VIDEO') return { kind: 'image' };
  if (p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_RADIAL' || p.type === 'GRADIENT_ANGULAR' || p.type === 'GRADIENT_DIAMOND') return { kind: 'gradient' };
  return { kind: 'other' };
}

/** A node's visible fills, topmost first. `layerOpacity` folds a sibling's own opacity into its paints. */
export function paintsOf(paints: ReadonlyArray<Paint> | PluginAPI['mixed'] | undefined, layerOpacity = 1): LayerPaint[] {
  const out: LayerPaint[] = [];
  if (!paints || paints === figma.mixed) return out;
  for (let i = paints.length - 1; i >= 0; i--) {
    const lp = layerPaint(paints[i], layerOpacity);
    if (lp) out.push(lp);
  }
  return out;
}

interface Candidate {
  index: number;
  x: number;
  y: number;
  right: number;
  bottom: number;
  paints: LayerPaint[];
}

interface ParentIndex {
  order: Map<string, number>;
  /** Filled, visible, non-text children that could sit behind a text. */
  candidates: Candidate[];
  /** The parent's own fills and opacity. Every layer inside asks for them. */
  own: LayerPaint[];
  opacity: number;
}

/** Everything one scan remembers, so a parent with thousands of children is read once and not once per text. */
export interface Reader {
  parents: Map<string, ParentIndex>;
  page: RGB;
  /** Looking for a passing colour is slow in Figma's sandbox, and a page asks for the same few again and again. */
  fixes: Map<string, PaintFix | null>;
}

export function newReader(): Reader {
  const solid = firstSolid(figma.currentPage.backgrounds);
  return { parents: new Map(), fixes: new Map(), page: solid ? { r: solid.r, g: solid.g, b: solid.b } : CANVAS };
}

/** The nearest passing colour, worked out once for the same colours in the same place. */
export function fixOnce(input: FixInput, reader: Reader): PaintFix | null {
  const key = JSON.stringify(input);
  let fix = reader.fixes.get(key);
  if (fix === undefined) {
    fix = suggestFix(input);
    reader.fixes.set(key, fix);
  }
  return fix;
}

function indexParent(parent: BaseNode & ChildrenMixin, reader: Reader): ParentIndex {
  const known = reader.parents.get(parent.id);
  if (known) return known;
  const order = new Map<string, number>();
  const candidates: Candidate[] = [];
  const kids = parent.children;
  for (let i = 0; i < kids.length; i++) {
    const kid = kids[i];
    order.set(kid.id, i);
    if (!kid.visible || kid.type === 'TEXT' || !('fills' in kid) || ('isMask' in kid && kid.isMask)) continue;
    const paints = paintsOf(kid.fills, 'opacity' in kid ? kid.opacity : 1);
    const box = kid.absoluteBoundingBox;
    if (paints.length === 0 || !box) continue;
    candidates.push({ index: i, x: box.x, y: box.y, right: box.x + box.width, bottom: box.y + box.height, paints });
  }
  const index = { order, candidates, own: 'fills' in parent ? paintsOf((parent as FrameNode).fills) : [], opacity: 'opacity' in parent ? (parent as FrameNode).opacity : 1 };
  reader.parents.set(parent.id, index);
  return index;
}

/** Fills of the siblings stacked below `child` that cover the whole text box, nearest (topmost) first. */
function behind(parent: BaseNode & ChildrenMixin, child: SceneNode, box: Rect | null, reader: Reader): LayerPaint[] {
  const out: LayerPaint[] = [];
  if (!box) return out;
  const index = indexParent(parent, reader);
  const at = index.order.get(child.id);
  if (at === undefined) return out;
  for (let i = index.candidates.length - 1; i >= 0; i--) {
    const c = index.candidates[i];
    if (c.index >= at) continue;
    // Half a pixel of slack: text boxes often poke a hair past a snug background.
    if (c.x <= box.x + 0.5 && c.y <= box.y + 0.5 && c.right >= box.x + box.width - 0.5 && c.bottom >= box.y + box.height - 0.5) {
      for (const p of c.paints) out.push(p);
    }
  }
  return out;
}

/** The levels around a layer, from its parent out to the page: each ancestor's fills plus covering layers stacked behind. */
export function chainFor(text: SceneNode, reader: Reader): Backdrop[] {
  const chain: Backdrop[] = [];
  const box = text.absoluteBoundingBox;
  let child: SceneNode = text;
  let parent: BaseNode | null = text.parent;
  while (parent && parent.type !== 'DOCUMENT') {
    if (!('children' in parent)) break;
    const paints = behind(parent, child, box, reader);
    if (parent.type === 'PAGE') {
      chain.push({ paints, opacity: 1 });
      break;
    }
    const { own, opacity } = indexParent(parent, reader);
    for (const p of own) paints.push(p);
    chain.push({ paints, opacity });
    child = parent as SceneNode;
    parent = parent.parent;
  }
  return chain;
}

interface Run {
  start: number;
  end: number;
  fontSize: number;
  fontWeight: number;
  color: RGB;
  paintOpacity: number;
  result: Measure;
  fg: RGB;
  bg: RGB;
}

type Reading = { ok: true; runs: Run[]; chain: Backdrop[]; distinct: number } | { ok: false; reason: string };

/** Measure every differently styled run of a text layer against what sits behind the layer. */
function readText(node: TextNode, reader: Reader): Reading {
  const chain = chainFor(node, reader);
  const layerOpacity = node.opacity;
  const runs: Run[] = [];
  const seen: Record<string, Run> = {};
  let distinct = 0;
  for (const seg of node.getStyledTextSegments(['fills', 'fontSize', 'fontWeight'])) {
    if (seg.characters.trim() === '') continue;
    const flat = flattenPaints(paintsOf(seg.fills));
    if (!flat.ok) {
      if (flat.reason === 'none') continue;
      return { ok: false, reason: flat.reason === 'image' ? 'Text has an image fill' : flat.reason === 'gradient' ? 'Text has a gradient fill' : 'Text has a pattern or shader fill' };
    }
    const key = `${rgbToHex(flat.color)}|${flat.alpha}|${seg.fontSize}|${seg.fontWeight}`;
    const same = seen[key];
    if (same) {
      // Same look as an earlier run: reuse its reading, keep the range for a later fix.
      runs.push({ ...same, start: seg.start, end: seg.end });
      continue;
    }
    const resolved = resolveColors({ color: flat.color, alpha: flat.alpha * layerOpacity }, chain, reader.page);
    if (!resolved.ok) return { ok: false, reason: BLOCKER_TEXT[resolved.reason] };
    const run: Run = {
      start: seg.start,
      end: seg.end,
      fontSize: seg.fontSize,
      fontWeight: seg.fontWeight,
      color: flat.color,
      paintOpacity: flat.alpha,
      result: measure(resolved.fg, resolved.bg, seg.fontSize, seg.fontWeight),
      fg: resolved.fg,
      bg: resolved.bg,
    };
    seen[key] = run;
    distinct++;
    runs.push(run);
  }
  if (runs.length === 0) return { ok: false, reason: 'No visible fill' };
  return { ok: true, runs, chain, distinct };
}

function fixFor(node: TextNode, run: Run, chain: Backdrop[], reader: Reader, target: number): PaintFix | null {
  return fixOnce({ color: run.color, paintOpacity: run.paintOpacity, layerOpacity: node.opacity, chain, page: reader.page, target }, reader);
}

/** Whether the whole layer shares one colour, so one paint on the node fixes it. */
const oneColour = (node: TextNode) => node.fills !== figma.mixed;

/** The strictest ratio among the runs that share a colour: body text sets the bar when sizes are mixed. */
const strictest = (runs: Run[], level: Level) => runs.reduce((max, run) => Math.max(max, requiredAt(level, run.result.large)), 0);

const passesAt = (run: Run, level: Level) => (level === 'aaa' ? run.result.aaa : run.result.aa);

/** The size that sets the bar for a layer: its smallest text, and the lightest weight when sizes are equal. */
function smallest(node: TextNode): { fontSize: number; fontWeight: number } {
  let out = { fontSize: Infinity, fontWeight: 400 };
  for (const seg of node.getStyledTextSegments(['fontSize', 'fontWeight'])) {
    if (seg.characters.trim() === '') continue;
    if (seg.fontSize < out.fontSize || (seg.fontSize === out.fontSize && seg.fontWeight < out.fontWeight)) out = { fontSize: seg.fontSize, fontWeight: seg.fontWeight };
  }
  return out.fontSize === Infinity ? { fontSize: 16, fontWeight: 400 } : out;
}

const brief = (fix: PaintFix | null) => (fix ? { hex: fix.hex, ratio: fix.ratio, opacityRaised: fix.opacityRaised } : null);

export const contrastHandlers = {
  /** Measure every visible text layer in scope. */
  'contrast.scan': async (p: { scope: ScopeArg }): Promise<ContrastResult> => {
    const { roots, info } = await resolveScope(p.scope);
    const reader = newReader();
    const rows: ContrastRow[] = [];
    const unmeasured: UnmeasuredRow[] = [];
    let hidden = 0;
    const pace = newPace();
    for (const node of walkScope(roots, pace)) {
      await breathe(pace);
      if (isGenerated(node)) {
        pace.skip = true;
        continue;
      }
      // An invisible layer hides everything inside it. Text at 0% opacity is as good as hidden.
      if (!node.visible || ('opacity' in node && node.opacity <= 0)) {
        if (node.type === 'TEXT') hidden++;
        pace.skip = true;
        continue;
      }
      if (node.type !== 'TEXT') continue;
      if (node.characters.trim() === '') {
        hidden++;
        continue;
      }
      const reading = readText(node, reader);
      const base = { id: node.id, name: node.name, path: nodePath(node) };
      if (!reading.ok) {
        unmeasured.push({ ...base, reason: reading.reason, ...smallest(node) });
        continue;
      }
      const worst = worstRun(reading.runs);
      // One fix per level, so the panel can switch between AA and AAA without scanning again.
      const fixAt = (level: Level): PaintFix | null => {
        if (passesAt(worst, level)) return null;
        const target = oneColour(node) ? strictest(reading.runs, level) : requiredAt(level, worst.result.large);
        return fixFor(node, worst, reading.chain, reader, target);
      };
      rows.push({
        ...base,
        fontSize: worst.fontSize,
        fontWeight: worst.fontWeight,
        fg: rgbToHex(worst.fg),
        bg: rgbToHex(worst.bg),
        ratio: worst.result.ratio,
        lc: worst.result.lc,
        large: worst.result.large,
        aa: worst.result.aa,
        aaa: worst.result.aaa,
        required: worst.result.required,
        runs: reading.distinct,
        fix: brief(fixAt('aa')),
        fixAaa: brief(fixAt('aaa')),
      });
    }
    return { scope: info, rows, unmeasured, hidden };
  },

  /**
   * Put the suggested colour on the given text layers, for AA unless `level` says AAA.
   * Each layer is measured again first, so stale rows cannot apply a wrong colour.
   */
  'contrast.apply': async (p: { ids: string[]; level?: Level }): Promise<{ applied: number; skipped: number; reason: string }> => {
    const level: Level = p.level === 'aaa' ? 'aaa' : 'aa';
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
      if (!node || node.removed || node.type !== 'TEXT') {
        skip('The layer is gone.');
        continue;
      }
      const reading = readText(node, reader);
      if (!reading.ok) {
        skip(`${reading.reason}.`);
        continue;
      }
      const failing = reading.runs.filter((run) => !passesAt(run, level));
      if (failing.length === 0) continue;
      try {
        if (oneColour(node)) {
          const fix = fixFor(node, worstRun(failing), reading.chain, reader, strictest(reading.runs, level));
          if (!fix) {
            skip('No shade of the colour passes there.');
            continue;
          }
          node.fills = [solidPaint(fix.color, fix.opacity)];
        } else {
          // Several colours in one layer: recolour only the runs that fail. Range edits need the fonts.
          if (!(await loadFonts(node))) {
            skip('A font is missing.');
            continue;
          }
          let changed = 0;
          for (const run of failing) {
            const fix = fixFor(node, run, reading.chain, reader, requiredAt(level, run.result.large));
            if (!fix) continue;
            node.setRangeFills(run.start, run.end, [solidPaint(fix.color, fix.opacity)]);
            changed++;
          }
          if (changed === 0) {
            skip('No shade of the colour passes there.');
            continue;
          }
        }
        applied++;
      } catch (_e) {
        skip('Figma would not change the layer.');
      }
    }
    if (applied > 0) figma.commitUndo();
    return { applied, skipped, reason };
  },
};
