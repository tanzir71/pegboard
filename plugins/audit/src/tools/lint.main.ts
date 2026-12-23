// Lint, sandbox side: walks the scope, checks each layer against the rules and rounds fractional values on request.
import { insideInstance, loadFonts, nodePath } from '@ofp/sandbox';
import { num, rgbToHex } from '@ofp/shared';
import { ROW_CAP, emptyCounts, fractionalDetail, fractionalKeys, isDefaultName, roundBox, type Box, type BoxChecks, type Finding, type LintResult, type RuleId } from '../lib/lint';
import type { ScopeArg } from '../lib/scope';
import { breathe, countInside, isGenerated, newPace, resolveScope, walkScope } from './common.main';

type Slot = 'bound' | 'unbound' | 'none';

const isColour = (p: Paint) => p.type === 'SOLID' || p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_RADIAL' || p.type === 'GRADIENT_ANGULAR' || p.type === 'GRADIENT_DIAMOND';
const shows = (p: Paint) => p.visible !== false && (p.opacity === undefined || p.opacity > 0);

function paintBound(p: Paint): boolean {
  if (p.type === 'SOLID') return !!(p.boundVariables && p.boundVariables.color);
  if ('gradientStops' in p) return p.gradientStops.length > 0 && p.gradientStops.every((s) => !!(s.boundVariables && s.boundVariables.color));
  return true;
}

function paintLabel(p: Paint): string {
  return p.type === 'SOLID' ? rgbToHex(p.color) : 'gradient';
}

/** Whether a fill or stroke slot takes its colour from the system. Images and videos are not colours and do not count. */
function slotState(paints: ReadonlyArray<Paint>, styleId: string): { state: Slot; label: string } {
  const colours = paints.filter((p) => shows(p) && isColour(p));
  if (colours.length === 0) return { state: 'none', label: '' };
  if (styleId !== '') return { state: 'bound', label: '' };
  const loose = colours.filter((p) => !paintBound(p));
  return loose.length === 0 ? { state: 'bound', label: '' } : { state: 'unbound', label: paintLabel(loose[0]) };
}

function fillState(node: SceneNode): { state: Slot; label: string } {
  if (!('fills' in node)) return { state: 'none', label: '' };
  const fills = node.fills;
  const styleId = node.fillStyleId;
  if (fills !== figma.mixed && styleId !== figma.mixed) return slotState(fills, styleId);
  if (node.type !== 'TEXT') return { state: 'none', label: '' };
  // Text with several colours: every run has to be bound.
  let seen: Slot = 'none';
  for (const run of node.getStyledTextSegments(['fills', 'fillStyleId'])) {
    const s = slotState(run.fills, run.fillStyleId);
    if (s.state === 'unbound') return s;
    if (s.state === 'bound') seen = 'bound';
  }
  return { state: seen, label: '' };
}

function strokeState(node: SceneNode): { state: Slot; label: string } {
  if (!('strokes' in node)) return { state: 'none', label: '' };
  if ('strokeWeight' in node && node.strokeWeight !== figma.mixed && node.strokeWeight === 0) return { state: 'none', label: '' };
  return slotState(node.strokes, node.strokeStyleId);
}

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

/** Layers the rules do not look into, with the reason they are left alone. */
function leftAlone(root: SceneNode): boolean {
  return insideInstance(root);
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

export const lintHandlers = {
  /** Check every layer in scope against all rules. The panel decides which rules to show. */
  'lint.scan': async (p: { scope: ScopeArg }): Promise<LintResult> => {
    const { roots, info } = await resolveScope(p.scope);
    const counts = emptyCounts();
    const findings: Finding[] = [];
    const paints = { bound: 0, unbound: 0 };
    const skipped = { instances: 0, layers: 0 };
    let layers = 0;

    const add = (rule: RuleId, node: SceneNode, detail: string) => {
      counts[rule]++;
      if (counts[rule] <= ROW_CAP) findings.push({ rule, id: node.id, name: node.name, path: nodePath(node), detail });
    };

    const checkable = roots.filter((root) => {
      if (!leftAlone(root)) return true;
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
        add('hidden', node, '');
        pace.skip = true;
        continue;
      }
      if (isDefaultName(node.name)) add('defaultName', node, '');
      if ('opacity' in node && node.opacity < 0.1) add('lowOpacity', node, `Opacity ${num(node.opacity * 100, 1)}%`);
      if ((node.type === 'FRAME' || node.type === 'GROUP') && node.children.length === 0 && !paintsSomething(node)) {
        add('emptyContainer', node, `${num(node.width, 1)} × ${num(node.height, 1)}`);
      }

      const checks = boxChecks(node);
      if (checks) {
        const box = boxOf(node);
        const keys = fractionalKeys(box, checks);
        if (keys.length > 0) add('fractional', node, fractionalDetail(box, keys));
      }

      // Sections are canvas furniture, not part of the design, so their colour is not judged.
      if (node.type !== 'SECTION') {
        const fill = fillState(node);
        const stroke = strokeState(node);
        for (const slot of [fill, stroke]) {
          if (slot.state === 'bound') paints.bound++;
          else if (slot.state === 'unbound') paints.unbound++;
        }
        const parts: string[] = [];
        if (fill.state === 'unbound') parts.push(`Fill ${fill.label}`);
        if (stroke.state === 'unbound') parts.push(`${parts.length > 0 ? 'stroke' : 'Stroke'} ${stroke.label}`);
        if (parts.length > 0) add('unboundPaint', node, parts.join(' · '));
      }

      if (node.type === 'TEXT') {
        if (node.hasMissingFont) add('missingFont', node, node.fontName === figma.mixed ? 'Mixed fonts' : `${node.fontName.family} ${node.fontName.style}`);
        const styleId = node.textStyleId;
        if (styleId === '') add('noTextStyle', node, fontLabel(node));
        else if (styleId === figma.mixed && node.getStyledTextSegments(['textStyleId']).some((run) => run.textStyleId === '')) add('noTextStyle', node, 'Part of the text');
      }

      if (node.type === 'INSTANCE') {
        skipped.instances++;
        skipped.layers += countInside(node);
        pace.skip = true;
      }
    }

    return { scope: info, layers, findings, counts, paints, skipped };
  },

  /**
   * The one safe fix: round fractional positions and sizes on the layers that set them directly.
   * `shallow` rounds only the listed layers and leaves what is inside them alone, for a fix on one row.
   * A listed layer that is gone is left out there: the scope's fallback to the selection or page would round something else.
   */
  'lint.round': async (p: { scope: ScopeArg; shallow?: boolean }): Promise<{ rounded: number; skipped: number }> => {
    const { roots } = await resolveScope(p.scope, true);
    const pace = newPace();
    let rounded = 0;
    let skipped = 0;
    const asked = p.scope;
    const open = roots.filter((root) => !leftAlone(root) && (!p.shallow || (Array.isArray(asked) && asked.indexOf(root.id) !== -1)));
    for (const node of p.shallow ? open : walkScope(open, pace)) {
      await breathe(pace);
      if (isGenerated(node) || !node.visible) {
        pace.skip = true;
        continue;
      }
      const checks = boxChecks(node);
      if (checks && fractionalKeys(boxOf(node), checks).length > 0) {
        try {
          if (await roundNode(node, checks)) rounded++;
          else skipped++;
        } catch (_e) {
          skipped++;
        }
      }
      if (node.type === 'INSTANCE') pace.skip = true;
    }
    if (rounded > 0) figma.commitUndo();
    return { rounded, skipped };
  },
};
