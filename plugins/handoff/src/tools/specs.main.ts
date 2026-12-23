// Specs, sandbox side: draws the plan from lib/specs.ts onto the canvas as one group named "Specs".
// The group and its frame point at each other through plugin data, so a second run replaces the first.
import { pause, solidPaint } from '@ofp/sandbox';
import { hexToRgb, type RGB } from '@ofp/shared';
import { collectColours, collectTextStyles, normalizeHex, planSpecs, readableOn, type ColourUse, type SpecLabel, type SpecStatus, type TextStyleUse } from '../lib/specs';
import { snapshotNode } from './snapshot.main';

/** On a frame: the id of its Specs group. */
const GROUP_KEY = 'specs';
/** On a Specs group: the id of the frame it annotates. */
const OWNER_KEY = 'specsFor';
const TARGETS = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'];
const CALLOUT_GAP = 40;
const MAX_CALLOUT_ROWS = 24;

type Target = FrameNode | ComponentNode | ComponentSetNode | InstanceNode;

export interface SpecsDrawParams {
  /** Width and height lines outside the frame. */
  size: boolean;
  /** Padding and gap bands inside auto-layout frames. */
  spacing: boolean;
  /** 1 to 3: how many levels of nested frames get bands. */
  depth: number;
  /** A column to the right listing each text style and colour used. */
  callouts: boolean;
  /** Annotation colour, "#RRGGBB". */
  colour: string;
}

export interface SpecsDrawResult {
  name: string;
  /** Padding and gap bands drawn. */
  bands: number;
  /** Auto-layout frames that got bands. */
  frames: number;
  textStyles: number;
  colours: number;
  /** Nested frames skipped because they are rotated. */
  rotated: number;
  /** True when the frame had more spacing than the band limit and the rest was left out. */
  truncated: boolean;
  /** True when an earlier Specs group for this frame was replaced. */
  replaced: boolean;
}

const BLANK: SpecStatus = { kind: 'none', reason: '', name: '', width: 0, height: 0, autoLayout: false, hasSpecs: false };

/** True when the layer and everything above it is unrotated and unflipped, so page axes are its axes. */
function isSquare(node: SceneNode): boolean {
  const t = node.absoluteTransform;
  return Math.abs(t[0][0] - 1) < 0.001 && Math.abs(t[1][1] - 1) < 0.001 && Math.abs(t[0][1]) < 0.001 && Math.abs(t[1][0]) < 0.001;
}

async function sceneNode(id: string): Promise<SceneNode | null> {
  if (!id) return null;
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') return null;
  return node as SceneNode;
}

/** The Specs group drawn earlier for this frame, if it still exists. A copied frame does not inherit the original's group. */
async function linkedGroup(frame: SceneNode): Promise<SceneNode | null> {
  const group = await sceneNode(frame.getPluginData(GROUP_KEY));
  return group && group.getPluginData(OWNER_KEY) === frame.id ? group : null;
}

/** The frame to annotate: the selected frame, or the frame a selected Specs group belongs to. */
async function target(): Promise<{ frame: Target | null; status: SpecStatus }> {
  const node = figma.currentPage.selection[0];
  if (!node) return { frame: null, status: BLANK };
  const owner = node.getPluginData(OWNER_KEY);
  let frame: SceneNode | null = node;
  let kind: SpecStatus['kind'] = 'frame';
  if (owner) {
    frame = await sceneNode(owner);
    kind = 'specs';
    if (!frame) return { frame: null, status: { ...BLANK, kind: 'specs', name: node.name, hasSpecs: true, reason: 'The frame these specs were drawn for is gone. Remove them, or select another frame.' } };
  }
  if (TARGETS.indexOf(frame.type) === -1) {
    return { frame: null, status: { ...BLANK, kind: 'unsupported', name: frame.name, reason: 'Select a frame, component or instance. Other layers have no layout to redline.' } };
  }
  if (!isSquare(frame)) {
    return { frame: null, status: { ...BLANK, kind: 'unsupported', name: frame.name, reason: 'This frame is rotated or flipped. Specs are drawn square to the page, so straighten it first.' } };
  }
  const t = frame as Target;
  const hasSpecs = kind === 'specs' || (await linkedGroup(t)) !== null;
  return { frame: t, status: { kind, reason: '', name: t.name, width: t.width, height: t.height, autoLayout: t.layoutMode !== 'NONE', hasSpecs } };
}

async function labelFont(): Promise<FontName> {
  const tries: FontName[] = [
    { family: 'Inter', style: 'Medium' },
    { family: 'Inter', style: 'Regular' },
    { family: 'Roboto', style: 'Regular' },
  ];
  for (const font of tries) {
    try {
      await figma.loadFontAsync(font);
      return font;
    } catch (_e) {
      // Try the next one.
    }
  }
  throw new Error('Could not load Inter to write the labels. Check that the font is available, then try again.');
}

export const specsHandlers = {
  /** What the selection is, and whether it can be specced. Called on open and on every selection change. */
  'specs.status': async (): Promise<SpecStatus> => (await target()).status,

  'specs.draw': async (params: SpecsDrawParams): Promise<SpecsDrawResult> => {
    const { frame, status } = await target();
    if (!frame) throw new Error(status.reason || 'Select a frame to spec.');
    const hex = normalizeHex(params.colour);
    const rgb = hex ? hexToRgb(hex) : null;
    if (!hex || !rgb) throw new Error('The annotation colour is not a valid hex colour.');
    const colour: RGB = { r: rgb.r, g: rgb.g, b: rgb.b };
    const onColour = hexToRgb(readableOn(hex)) as RGB;
    const depth = Math.min(3, Math.max(1, Math.round(params.depth)));

    // Callouts need every layer; spacing only needs the levels it marks.
    const snapshot = await snapshotNode(frame, params.callouts ? {} : { maxDepth: depth });
    const plan = planSpecs(snapshot.root, { size: params.size, spacing: params.spacing, depth });
    const textStyles = params.callouts ? collectTextStyles(snapshot.root) : [];
    const colours = params.callouts ? collectColours(snapshot.root) : [];
    if (plan.lines.length === 0 && plan.bands.length === 0 && textStyles.length === 0 && colours.length === 0) {
      if (!params.size && !params.spacing && !params.callouts) throw new Error('Nothing to draw. Turn on size, spacing or callouts.');
      throw new Error(params.spacing && !status.autoLayout ? 'This frame has no auto-layout, so there is no padding or gap to mark. Turn on size or callouts.' : 'There is nothing to mark on this frame with these options.');
    }
    const font = await labelFont();

    // Draw beside the frame when it sits on the page or in a section, so the specs move with it.
    const parent = frame.parent;
    const inPlace = !!parent && (parent.type === 'PAGE' || parent.type === 'SECTION');
    const container = inPlace ? (parent as PageNode | SectionNode) : figma.currentPage;
    const ox = inPlace ? frame.x : frame.absoluteTransform[0][2];
    const oy = inPlace ? frame.y : frame.absoluteTransform[1][2];

    const made: SceneNode[] = [];
    const put = (node: SceneNode, x: number, y: number) => {
      container.appendChild(node);
      node.x = ox + x;
      node.y = oy + y;
      made.push(node);
    };
    const box = (name: string, x: number, y: number, width: number, height: number, opacity: number) => {
      const r = figma.createRectangle();
      r.name = name;
      r.resize(Math.max(0.01, width), Math.max(0.01, height));
      r.fills = [solidPaint(colour, opacity)];
      put(r, x, y);
    };
    const text = (characters: string, size: number, fill: RGB): TextNode => {
      const t = figma.createText();
      t.fontName = font;
      t.fontSize = size;
      t.lineHeight = { unit: 'PIXELS', value: Math.round(size * 1.4) };
      t.characters = characters;
      t.fills = [solidPaint(fill)];
      return t;
    };
    const row = (name: string, direction: 'HORIZONTAL' | 'VERTICAL', gap: number): FrameNode => {
      const f = figma.createFrame();
      f.name = name;
      f.layoutMode = direction;
      f.primaryAxisSizingMode = 'AUTO';
      f.counterAxisSizingMode = 'AUTO';
      f.itemSpacing = gap;
      f.fills = [];
      f.clipsContent = false;
      return f;
    };
    const pill = (spec: SpecLabel) => {
      const f = row(spec.text, 'HORIZONTAL', 0);
      f.paddingLeft = 4;
      f.paddingRight = 4;
      f.paddingTop = 1;
      f.paddingBottom = 1;
      f.fills = [solidPaint(colour)];
      f.appendChild(text(spec.text, 10, onColour));
      const x = spec.x - (spec.anchorX === 'center' ? f.width / 2 : spec.anchorX === 'right' ? f.width : 0);
      const y = spec.y - (spec.anchorY === 'middle' ? f.height / 2 : spec.anchorY === 'bottom' ? f.height : 0);
      put(f, Math.round(x), Math.round(y));
    };
    const calloutColumn = (styles: TextStyleUse[], used: ColourUse[]) => {
      const column = row('Callouts', 'VERTICAL', 6);
      const more = (hidden: number) => {
        if (hidden > 0) column.appendChild(text(`and ${hidden} more`, 11, colour));
      };
      if (styles.length > 0) {
        column.appendChild(text('Text styles', 12, colour));
        for (const s of styles.slice(0, MAX_CALLOUT_ROWS)) column.appendChild(text(`${s.name || 'No style'} · ${s.spec}${s.count > 1 ? ` · ${s.count} layers` : ''}`, 11, colour));
        more(styles.length - MAX_CALLOUT_ROWS);
      }
      if (used.length > 0) {
        const heading = text('Colours', 12, colour);
        column.appendChild(heading);
        for (const c of used.slice(0, MAX_CALLOUT_ROWS)) {
          const line = row(c.hex, 'HORIZONTAL', 6);
          line.counterAxisAlignItems = 'CENTER';
          const swatch = figma.createRectangle();
          swatch.name = 'Swatch';
          swatch.resize(12, 12);
          swatch.fills = [solidPaint(hexToRgb(c.hex) as RGB)];
          swatch.strokes = [solidPaint(colour)];
          swatch.strokeWeight = 1;
          swatch.strokeAlign = 'INSIDE';
          line.appendChild(swatch);
          line.appendChild(text(`${c.hex}${c.name ? ` · ${c.name}` : ''}${c.count > 1 ? ` · ${c.count} uses` : ''}`, 11, colour));
          column.appendChild(line);
        }
        more(used.length - MAX_CALLOUT_ROWS);
      }
      put(column, Math.round(frame.width + CALLOUT_GAP), 0);
    };

    const old = await linkedGroup(frame);
    try {
      let n = 0;
      const breathe = async () => {
        if (++n % 100 === 0) await pause();
      };
      for (const band of plan.bands) {
        box(`${band.kind === 'padding' ? 'Padding' : 'Gap'} ${band.value}`, band.x, band.y, band.width, band.height, band.kind === 'padding' ? 0.18 : 0.34);
        await breathe();
      }
      for (const line of plan.lines) box('Line', line.x, line.y, line.width, line.height, 1);
      for (const label of plan.labels) {
        pill(label);
        await breathe();
      }
      if (textStyles.length > 0 || colours.length > 0) calloutColumn(textStyles, colours);
      const group = figma.group(made, container);
      group.name = 'Specs';
      group.expanded = false;
      group.setPluginData(OWNER_KEY, frame.id);
      if (old) old.remove();
      frame.setPluginData(GROUP_KEY, group.id);
    } catch (err) {
      for (const node of made) if (!node.removed) node.remove();
      throw err;
    }
    figma.commitUndo();
    return { name: frame.name, bands: plan.bands.length, frames: plan.frames, textStyles: textStyles.length, colours: colours.length, rotated: plan.rotated, truncated: plan.truncated || snapshot.truncated, replaced: old !== null };
  },

  /** Delete the Specs group of each selected frame (or each selected Specs group). With `all`, every Specs group on the page. */
  'specs.remove': async (params: { all: boolean }): Promise<{ removed: number }> => {
    let removed = 0;
    const drop = async (group: SceneNode) => {
      const frame = await sceneNode(group.getPluginData(OWNER_KEY));
      if (frame && frame.getPluginData(GROUP_KEY) === group.id) frame.setPluginData(GROUP_KEY, '');
      group.remove();
      removed++;
    };
    if (params.all) {
      for (const group of figma.currentPage.findAll((n) => n.getPluginData(OWNER_KEY) !== '')) if (!group.removed) await drop(group);
    } else {
      for (const node of figma.currentPage.selection.slice()) {
        if (node.removed) continue;
        const group = node.getPluginData(OWNER_KEY) ? node : await linkedGroup(node);
        if (group) await drop(group);
      }
    }
    if (removed > 0) figma.commitUndo();
    return { removed };
  },
};
