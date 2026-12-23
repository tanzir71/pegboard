// Slides, sandbox side: export one frame per call as a PNG. In editable-text mode the frame's text layers are
// read into text boxes and made invisible for the export, then put back, so the picture holds everything else.
import { firstSolid } from '@ofp/sandbox';
import { rgbToHex } from '@ofp/shared';
import { applyTextCase, boxFromTransform, letterSpacingPx, lineHeightPx, overlaps } from '../lib/slidetext';
import type { ExportedFile, LayerInfo, LayerList, SlideExport, TextBox, TextRun } from '../lib/types';
import { exportNode, findLayer, rectOf, selectedLayers, type Exportable } from './common.main';

const ALIGN: Record<string, TextBox['align']> = { LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFIED: 'justify' };
const VALIGN: Record<string, TextBox['valign']> = { TOP: 'top', CENTER: 'middle', BOTTOM: 'bottom' };

/** Visible text layers inside a frame, bottom layer first, so later boxes stack on top as they do in Figma. */
function visibleTexts(root: SceneNode): TextNode[] {
  const out: TextNode[] = [];
  if (!('children' in root)) return out;
  const stack: SceneNode[] = [];
  for (let i = root.children.length - 1; i >= 0; i--) stack.push(root.children[i]);
  while (stack.length > 0) {
    const node = stack.pop() as SceneNode;
    if (!node.visible) continue;
    if ('opacity' in node && node.opacity === 0) continue;
    if (node.type === 'TEXT') {
      out.push(node);
      continue;
    }
    if ('children' in node) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return out;
}

/** A text layer as a text box, or null when a text box cannot show it faithfully and it should stay in the picture. */
function toTextBox(node: TextNode, frame: Rect): TextBox | null {
  const placed = boxFromTransform(node.absoluteTransform, node.width, node.height, { x: frame.x, y: frame.y });
  if (placed.flipped) return null;
  const segments = node.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'letterSpacing', 'lineHeight', 'textDecoration', 'textCase', 'listOptions', 'indentation']);
  const runs: TextRun[] = [];
  for (const s of segments) {
    // Gradient, image or stroke-only text has no single colour a slide run can carry.
    const fill = firstSolid(s.fills);
    if (!fill) return null;
    runs.push({
      text: applyTextCase(s.characters, s.textCase),
      family: s.fontName.family,
      style: s.fontName.style,
      size: s.fontSize,
      color: rgbToHex({ r: fill.r, g: fill.g, b: fill.b }).slice(1),
      alpha: Math.max(0, Math.min(1, fill.a * node.opacity)),
      letterSpacing: letterSpacingPx(s.letterSpacing, s.fontSize),
      lineHeight: lineHeightPx(s.lineHeight, s.fontSize),
      underline: s.textDecoration === 'UNDERLINE',
      strike: s.textDecoration === 'STRIKETHROUGH',
      list: s.listOptions.type === 'UNORDERED' ? 'bullet' : s.listOptions.type === 'ORDERED' ? 'number' : 'none',
      indent: s.indentation,
    });
  }
  return {
    name: node.name,
    x: placed.x,
    y: placed.y,
    width: placed.width,
    height: placed.height,
    rotation: placed.rotation,
    align: ALIGN[node.textAlignHorizontal] || 'left',
    valign: VALIGN[node.textAlignVertical] || 'top',
    wrap: node.textAutoResize !== 'WIDTH_AND_HEIGHT',
    paragraphSpacing: typeof node.paragraphSpacing === 'number' ? node.paragraphSpacing : 0,
    runs,
  };
}

// Layers this plugin has made invisible and not yet put back. If the plugin is closed in the middle of an export,
// the close handler restores them, so a file is never left with missing text.
const pendingRestores = new Set<() => void>();
let closeHooked = false;

interface Hidden {
  node: TextNode;
  opacity: number;
  variableId: string | null;
}

/**
 * Export a frame with some text layers invisible. Opacity is used instead of the visibility switch because a hidden
 * layer drops out of auto layout and the frame would reflow; a transparent one keeps its place.
 */
async function exportWithout(frame: Exportable, texts: ReadonlyArray<TextNode>, scale: number): Promise<ExportedFile> {
  const hidden: Hidden[] = [];
  const restore = () => {
    for (const h of hidden) {
      try {
        if (!h.node.removed) h.node.opacity = h.opacity;
      } catch (_err) {
        // Keep going: one layer that cannot be restored must not stop the others.
      }
    }
  };
  if (!closeHooked) {
    closeHooked = true;
    figma.on('close', () => pendingRestores.forEach((fn) => fn()));
  }
  pendingRestores.add(restore);
  try {
    for (const node of texts) {
      const bound = node.boundVariables && node.boundVariables.opacity;
      hidden.push({ node, opacity: node.opacity, variableId: bound ? bound.id : null });
      node.opacity = 0;
    }
    return await exportNode(frame, { format: 'PNG', scale, bounds: 'box' });
  } finally {
    restore();
    pendingRestores.delete(restore);
    // Setting a value by hand detaches a variable. Attach it again.
    for (const h of hidden) {
      if (!h.variableId) continue;
      try {
        const variable = await figma.variables.getVariableByIdAsync(h.variableId);
        if (variable && !h.node.removed) h.node.setBoundVariable('opacity', variable);
      } catch (_err) {
        // The variable is gone or belongs to a library that is no longer reachable. The value itself is restored.
      }
    }
  }
}

/** A frame in the slide list, with how many visible text layers it holds. */
export interface SlideLayer extends LayerInfo {
  texts: number;
}

export interface SlideList extends LayerList {
  layers: SlideLayer[];
}

export const slidesHandlers = {
  'slides.list': (): SlideList => {
    const list = selectedLayers('box');
    const byId = new Map<string, SceneNode>();
    for (const node of figma.currentPage.selection) byId.set(node.id, node);
    const layers = list.layers.map((layer) => {
      const node = byId.get(layer.id);
      return Object.assign({}, layer, { texts: node ? visibleTexts(node).filter((t) => t.characters.length > 0).length : 0 });
    });
    return { layers, skipped: list.skipped, p3: list.p3 };
  },

  /** One frame as a slide: its picture, and in text mode the text boxes that go on top of it. */
  'slides.export': async (p: { id: string; mode: 'image' | 'text'; scale: number }): Promise<SlideExport> => {
    const frame = await findLayer(p.id);
    const rect = rectOf(frame, 'box');
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) throw new Error(`"${frame.name}" has no area to export.`);
    const texts: TextBox[] = [];
    const toHide: TextNode[] = [];
    let keptAsPixels = 0;
    if (p.mode === 'text') {
      for (const node of visibleTexts(frame)) {
        if (node.characters.length === 0) continue;
        const bounds = node.absoluteBoundingBox;
        // Text that sits wholly outside the frame is not on the slide at all.
        if (bounds && !overlaps(bounds, rect)) continue;
        const box = toTextBox(node, rect);
        if (box) {
          texts.push(box);
          toHide.push(node);
        } else {
          keptAsPixels++;
        }
      }
    }
    const file = toHide.length > 0 ? await exportWithout(frame, toHide, p.scale) : await exportNode(frame, { format: 'PNG', scale: p.scale, bounds: 'box' });
    return Object.assign({}, file, { frameWidth: rect.width, frameHeight: rect.height, texts, keptAsPixels });
  },
};
