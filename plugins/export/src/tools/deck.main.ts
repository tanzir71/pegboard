// PowerPoint import, sandbox side: slides as frames, with text, shapes and pictures as layers that can be edited.
import { solidPaint } from '@ofp/sandbox';
import { hexToRgb } from '@ofp/shared';
import { mediaKey, type Fill, type Item, type Slide, type Stroke, type TextBlock, type Tone } from '../lib/deck';
import { fontKey, fontsByFamily, matchFont, type FoundFont, type WantedFont } from '../lib/fonts';
import type { LineEnd, Shape } from '../lib/geometry';

export interface SlideJob {
  slide: Slide;
  name: string;
  width: number;
  height: number;
  /** The page that was open when the import began. */
  page: string;
  x: number;
  y: number;
  /** Fonts by what the file calls them, see fontKey. */
  fonts: Record<string, FoundFont>;
  /** Pictures already in Figma, by mediaKey. */
  images: Record<string, string>;
}

type Placed = Pick<SlideJob, 'fonts' | 'images'>;

const GAP = 200;

const rgb = (hex: string): RGB => {
  const c = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
  return { r: c.r, g: c.g, b: c.b };
};
const solid = (tone: Tone): SolidPaint => solidPaint(rgb(tone.hex), tone.alpha);

/** Figma wants to know where a point of the layer lies on the gradient, both counted from 0 to 1. */
function gradient(fill: Extract<Fill, { kind: 'gradient' }>, w: number, h: number): GradientPaint {
  const gradientStops = fill.stops.map((s) => ({ position: s.at, color: { ...rgb(s.hex), a: s.alpha } }));
  if (fill.center) {
    const [cx, cy] = [fill.center[0] * w, fill.center[1] * h];
    const across = 2 * Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    return { type: 'GRADIENT_RADIAL', gradientStops, gradientTransform: [[w / across, 0, 0.5 - cx / across], [0, h / across, 0.5 - cy / across]] };
  }
  const a = (fill.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const long = Math.max(0.01, Math.abs(w * cos) + Math.abs(h * sin));
  return {
    type: 'GRADIENT_LINEAR',
    gradientStops,
    gradientTransform: [
      [(w * cos) / long, (h * sin) / long, 0.5 - (w * cos + h * sin) / 2 / long],
      [(-w * sin) / long, (h * cos) / long, 0.5 - (h * cos - w * sin) / 2 / long],
    ],
  };
}

function paints(fill: Fill | null, w: number, h: number, images: Record<string, string>): Paint[] {
  if (!fill) return [];
  if (fill.kind === 'solid') return [solid(fill)];
  if (fill.kind === 'gradient') return [gradient(fill, w, h)];
  const imageHash = images[mediaKey(fill)];
  if (!imageHash) return [];
  const { left, top, right, bottom } = fill.crop;
  return [{ type: 'IMAGE', imageHash, scaleMode: 'CROP', imageTransform: [[1 - left - right, 0, left], [0, 1 - top - bottom, top]], opacity: fill.alpha }];
}

/** The place of a box that is flipped and turned about its middle. */
function placeOf(item: Pick<Item, 'x' | 'y' | 'width' | 'height' | 'turn' | 'flipX' | 'flipY'>, flips = true): Transform {
  const a = (item.turn * Math.PI) / 180;
  const sx = flips && item.flipX ? -1 : 1;
  const sy = flips && item.flipY ? -1 : 1;
  const [m00, m01, m10, m11] = [Math.cos(a) * sx, -Math.sin(a) * sy, Math.sin(a) * sx, Math.cos(a) * sy];
  const [hw, hh] = [item.width / 2, item.height / 2];
  return [
    [m00, m01, item.x + hw - m00 * hw - m01 * hh],
    [m10, m11, item.y + hh - m10 * hw - m11 * hh],
  ];
}

const move = (t: Transform, x: number, y: number): Transform => [
  [t[0][0], t[0][1], t[0][2] + t[0][0] * x + t[0][1] * y],
  [t[1][0], t[1][1], t[1][2] + t[1][0] * x + t[1][1] * y],
];

function dress(node: GeometryMixin & BlendMixin & MinimalFillsMixin, item: Item, images: Record<string, string>): void {
  node.fills = paints(item.fill, item.width, item.height, images);
  if (item.stroke) lineLook(node, item.stroke);
  if (item.shadow) {
    const { x, y, blur, hex, alpha } = item.shadow;
    node.effects = [{ type: 'DROP_SHADOW', color: { ...rgb(hex), a: alpha }, offset: { x, y }, radius: blur, spread: 0, visible: true, blendMode: 'NORMAL' }];
  }
}

function lineLook(node: MinimalStrokesMixin, stroke: Stroke): void {
  node.strokes = [solid(stroke)];
  node.strokeWeight = stroke.width;
  node.strokeAlign = 'CENTER';
  if (stroke.dash.length > 0) node.dashPattern = stroke.dash;
}

const size = (n: number): number => Math.max(0.01, n);
const CAPS: Record<LineEnd, StrokeCap> = { none: 'NONE', arrow: 'ARROW_EQUILATERAL', open: 'ARROW_LINES', dot: 'CIRCLE_FILLED', diamond: 'DIAMOND_FILLED' };
/** Figma's lists go this deep. PowerPoint's go to nine. */
const DEEPEST = 5;

async function drawShape(parent: FrameNode, item: Item, images: Record<string, string>): Promise<SceneNode> {
  const { shape } = item;
  const at = placeOf(item);
  if (shape.kind === 'ellipse') {
    const node = figma.createEllipse();
    parent.appendChild(node);
    node.resize(size(item.width), size(item.height));
    dress(node, item, images);
    node.relativeTransform = at;
    return node;
  }
  if (shape.kind === 'box') {
    const node = figma.createRectangle();
    parent.appendChild(node);
    node.resize(size(item.width), size(item.height));
    corners(node, shape);
    dress(node, item, images);
    node.relativeTransform = at;
    return node;
  }
  const node = figma.createVector();
  parent.appendChild(node);
  if (shape.kind === 'line') {
    const { points, curves } = shape;
    const last = points.length - 1;
    // A handle is measured from its own end of the piece.
    const handles = (i: number) => {
      if (!curves) return {};
      const [ax, ay, bx, by] = curves[i];
      return { tangentStart: { x: ax - points[i][0], y: ay - points[i][1] }, tangentEnd: { x: bx - points[i + 1][0], y: by - points[i + 1][1] } };
    };
    await node.setVectorNetworkAsync({
      vertices: points.map(([x, y], i) => ({ x, y, strokeCap: CAPS[i === 0 ? shape.start : i === last ? shape.end : 'none'] })),
      segments: points.slice(1).map((_, i) => ({ start: i, end: i + 1, ...handles(i) })),
      regions: [],
    });
  } else {
    node.vectorPaths = [{ windingRule: 'EVENODD', data: shape.d }];
  }
  // An outline that does not start in its corner moves the layer. The place is worked out from there.
  const { x, y } = node;
  dress(node, item, images);
  if (shape.kind === 'line') node.fills = [];
  node.relativeTransform = move(at, x, y);
  return node;
}

function corners(node: RectangleCornerMixin, shape: Extract<Shape, { kind: 'box' }>): void {
  const [tl, tr, br, bl] = shape.radius;
  node.topLeftRadius = tl;
  node.topRightRadius = tr;
  node.bottomRightRadius = br;
  node.bottomLeftRadius = bl;
}

const ALIGN = { left: 'LEFT', center: 'CENTER', right: 'RIGHT', justify: 'JUSTIFIED' } as const;

/** The words with every style they have. The layer is as tall as its lines. */
function writeText(parent: FrameNode, block: TextBlock, room: number, fonts: Record<string, FoundFont>): TextNode {
  const node = figma.createText();
  parent.appendChild(node);
  const fontOf = (run: WantedFont): FontName => {
    const found = fonts[fontKey(run)];
    return { family: found.family, style: found.style };
  };
  const first = block.paragraphs[0].runs[0];
  node.fontName = fontOf(first);
  node.characters = block.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
  node.textAlignHorizontal = ALIGN[block.paragraphs[0].align];
  let at = 0;
  block.paragraphs.forEach((p, i) => {
    const from = at;
    p.runs.forEach((run, r) => {
      // The break at the end belongs to the last piece, so an empty line keeps its height.
      const isLast = r === p.runs.length - 1;
      const end = Math.min(node.characters.length, at + run.text.length + (isLast ? 1 : 0));
      if (end > at) {
        node.setRangeFontName(at, end, fontOf(run));
        node.setRangeFontSize(at, end, Math.max(1, run.size));
        node.setRangeFills(at, end, [solid(run)]);
        if (run.underline || run.strike) node.setRangeTextDecoration(at, end, run.strike ? 'STRIKETHROUGH' : 'UNDERLINE');
        if (run.caps !== 'none') node.setRangeTextCase(at, end, run.caps === 'all' ? 'UPPER' : 'SMALL_CAPS');
        if (run.spacing !== 0) node.setRangeLetterSpacing(at, end, { unit: 'PIXELS', value: run.spacing });
        if (/^(https?|mailto):/i.test(run.link) && run.text.trim() !== '') node.setRangeHyperlink(at, at + run.text.length, { type: 'URL', value: run.link });
      }
      at += run.text.length;
    });
    const end = Math.min(node.characters.length, at + 1);
    if (end > from) {
      if (p.line) node.setRangeLineHeight(from, end, 'px' in p.line ? { unit: 'PIXELS', value: p.line.px } : { unit: 'PERCENT', value: p.line.share * 120 });
      const next = block.paragraphs[i + 1];
      const between = p.after + (next ? next.before : 0);
      if (between > 0) node.setRangeParagraphSpacing(from, end, between);
      if (p.bullet !== 'none') {
        node.setRangeListOptions(from, end, { type: p.bullet === 'number' ? 'ORDERED' : 'UNORDERED' });
        node.setRangeIndentation(from, end, Math.min(DEEPEST, p.level + 1));
        if (between > 0) node.setRangeListSpacing(from, end, between);
      }
    }
    at = end;
  });
  if (block.wrap) {
    node.textAutoResize = 'HEIGHT';
    node.resize(Math.max(1, room), node.height);
  } else {
    node.textAutoResize = 'WIDTH_AND_HEIGHT';
  }
  return node;
}

const between = (anchor: 'top' | 'middle' | 'bottom', room: number, need: number): number => (anchor === 'top' ? 0 : anchor === 'middle' ? (room - need) / 2 : room - need);

async function drawItem(parent: FrameNode, item: Item, job: Placed): Promise<SceneNode | null> {
  if (item.items) {
    const nodes: SceneNode[] = [];
    for (const inner of item.items) {
      const node = await drawItem(parent, inner, job);
      if (node) nodes.push(node);
    }
    if (nodes.length === 0) return null;
    const group = figma.group(nodes, parent);
    group.name = item.name;
    return group;
  }
  const { text } = item;
  if (!text) {
    const node = await drawShape(parent, item, job.images);
    node.name = item.name;
    return node;
  }

  const [left, top, right, bottom] = text.inset;
  const lying = text.turn !== 0;
  const wide = (lying ? item.height : item.width) - left - right;
  const high = (lying ? item.width : item.height) - top - bottom;
  const words = writeText(parent, text, wide, job.fonts);
  words.name = item.name;
  const shaped = item.fill !== null || item.stroke !== null;

  // A box with words that fit becomes one frame that keeps them in place, the way a button is built.
  if (shaped && item.shape.kind === 'box' && !lying && !item.flipY && text.wrap && words.height <= high + 0.5 && wide >= 1 && Math.min(...text.inset) >= 0) {
    const frame = figma.createFrame();
    parent.appendChild(frame);
    frame.name = item.name;
    frame.resize(size(item.width), size(item.height));
    frame.clipsContent = false;
    corners(frame, item.shape);
    dress(frame, item, job.images);
    frame.layoutMode = 'VERTICAL';
    frame.primaryAxisSizingMode = 'FIXED';
    frame.counterAxisSizingMode = 'FIXED';
    frame.primaryAxisAlignItems = text.anchor === 'top' ? 'MIN' : text.anchor === 'middle' ? 'CENTER' : 'MAX';
    frame.paddingLeft = left;
    frame.paddingTop = top;
    frame.paddingRight = right;
    frame.paddingBottom = bottom;
    frame.appendChild(words);
    words.layoutSizingHorizontal = 'FILL';
    frame.relativeTransform = placeOf(item, false);
    return frame;
  }

  const shape = shaped ? await drawShape(parent, item, job.images) : null;
  // Back on top of its shape.
  parent.appendChild(words);
  const align = text.paragraphs[0].align;
  const x = left + (text.wrap ? 0 : align === 'center' ? (wide - words.width) / 2 : align === 'right' ? wide - words.width : 0);
  const y = top + between(text.anchor, high, words.height);
  // Words are never mirrored. PowerPoint turns them over when the shape is upside down.
  const turn = item.turn + (item.flipY ? 180 : 0) + text.turn;
  const middle = { cx: item.x + item.width / 2, cy: item.y + item.height / 2 };
  const w = lying ? item.height : item.width;
  const h = lying ? item.width : item.height;
  words.relativeTransform = move(placeOf({ x: middle.cx - w / 2, y: middle.cy - h / 2, width: w, height: h, turn, flipX: false, flipY: false }), x, y);
  if (!shape) return words;
  shape.name = 'Shape';
  words.name = 'Text';
  const group = figma.group([shape, words], parent);
  group.name = item.name;
  return group;
}

let known: ReturnType<typeof fontsByFamily> | null = null;

export const deckHandlers = {
  /** The fonts to use here for the ones in the file. */
  'deck.fonts': async (p: { wanted: WantedFont[] }): Promise<Record<string, FoundFont>> => {
    if (!known) known = fontsByFamily((await figma.listAvailableFontsAsync()).map((f) => f.fontName));
    const out: Record<string, FoundFont> = {};
    for (const font of p.wanted) out[fontKey(font)] = matchFont(font, known);
    return out;
  },

  'deck.image': async (p: { bytes: Uint8Array }): Promise<string> => figma.createImage(p.bytes).hash,

  /** Where the first slide goes: to the right of everything on the page. */
  'deck.start': async (): Promise<{ page: string; x: number; y: number }> => {
    const page = figma.currentPage.id;
    let x = -Infinity;
    let y = Infinity;
    for (const layer of figma.currentPage.children) {
      x = Math.max(x, layer.x + layer.width);
      y = Math.min(y, layer.y);
    }
    return x === -Infinity ? { page, x: 0, y: 0 } : { page, x: x + GAP, y };
  },

  'deck.slide': async (p: SlideJob): Promise<string> => {
    const used = new Map<string, FontName>();
    for (const font of Object.values(p.fonts)) used.set(`${font.family}|${font.style}`, { family: font.family, style: font.style });
    await Promise.all(Array.from(used.values(), (font) => figma.loadFontAsync(font)));
    const page = await figma.getNodeByIdAsync(p.page);
    if (!page || page.type !== 'PAGE') throw new Error('The page the slides were going to is gone.');
    const frame = figma.createFrame();
    try {
      page.appendChild(frame);
      frame.name = p.name;
      frame.resize(p.width, p.height);
      frame.x = p.x;
      frame.y = p.y;
      frame.clipsContent = true;
      frame.fills = paints(p.slide.background, p.width, p.height, p.images);
      for (const item of p.slide.items) await drawItem(frame, item, p);
    } catch (err) {
      frame.remove();
      throw err;
    }
    return frame.id;
  },

  'deck.done': async (p: { ids: string[] }): Promise<void> => {
    const frames: SceneNode[] = [];
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      if (node && node.type === 'FRAME') frames.push(node);
    }
    const here = frames.filter((f) => f.parent === figma.currentPage);
    if (here.length > 0) {
      figma.currentPage.selection = here;
      figma.viewport.scrollAndZoomIntoView(here);
    }
    figma.commitUndo();
  },
};
