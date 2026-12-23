// Portfolio shots, sandbox side: pictures of the screens for the panel, and the same shots as editable layers on the canvas.
import { placeOnPage, solidPaint } from '@ofp/sandbox';
import { hexToRgb } from '@ofp/shared';
import { chromeOf, type FrameStyle, type Placed, type ScreenKind } from '../lib/shots';
import { PLACED, findLayer } from './common.main';

export interface PlacedScreen extends Placed {
  id: string;
  /** 'flat' is the bare layer: no corners, no frame, no shadow. */
  kind: ScreenKind | 'flat';
}

/** A plain area of colour behind the screens. */
export interface Band {
  x: number;
  y: number;
  width: number;
  height: number;
  hex: string;
}

export interface PlacedShot {
  name: string;
  width: number;
  height: number;
  /** A colour, or a picture that fills the shot. */
  behind: { hex: string } | { bytes: Uint8Array };
  bands?: Band[];
  items: PlacedScreen[];
}

const GAP = 200;
const WHITE = '#FFFFFF';
const CHROME = {
  light: { rim: WHITE, bar: '#F4F4F5', field: '#E5E5E7' },
  dark: { rim: '#1B1C1E', bar: '#26272A', field: '#3A3B3F' },
};

const paint = (hex: string): SolidPaint => solidPaint(hexToRgb(hex) || { r: 1, g: 1, b: 1 });

function shadows(unit: number): Effect[] {
  const one = (y: number, radius: number, a: number): DropShadowEffect => ({
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a },
    offset: { x: 0, y: y * unit },
    radius: radius * unit,
    spread: 0,
    visible: true,
    blendMode: 'NORMAL',
  });
  return [one(0.004, 0.01, 0.12), one(0.018, 0.048, 0.2)];
}

function box(parent: FrameNode, name: string, x: number, y: number, width: number, height: number, hex: string, radius = 0): void {
  const rect = figma.createRectangle();
  parent.appendChild(rect);
  rect.name = name;
  rect.x = x;
  rect.y = y;
  rect.resize(Math.max(0.01, width), Math.max(0.01, height));
  rect.fills = [paint(hex)];
  rect.cornerRadius = radius;
}

/** The main components inside a layer. A set counts as one, without its variants. */
function mainsIn(node: SceneNode): SceneNode[] {
  if (!('findAllWithCriteria' in node)) return [];
  return node.findAllWithCriteria({ types: ['COMPONENT', 'COMPONENT_SET'] }).filter((n) => !n.parent || n.parent.type !== 'COMPONENT_SET');
}

/** A copy to draw. A clone of a main component would be a second main component, so every one of them gets an instance. */
function copyOf(source: SceneNode): SceneNode {
  if (source.type === 'COMPONENT') return source.createInstance();
  if (source.type !== 'COMPONENT_SET') {
    const copy = source.clone() as SceneNode;
    try {
      // The two are alike, so the main components in them are in the same order.
      const mains = mainsIn(source);
      mainsIn(copy).forEach((double, i) => standIn(double, copyOf(mains[i])));
    } catch (err) {
      copy.remove();
      throw err;
    }
    return copy;
  }
  // The board of a set, with an instance of each variant where the variant is.
  const board = figma.createFrame();
  board.name = source.name;
  board.resize(source.width, source.height);
  board.clipsContent = source.clipsContent;
  board.fills = source.fills === figma.mixed ? [] : source.fills;
  for (const variant of source.children) {
    if (variant.type !== 'COMPONENT') continue;
    const one = variant.createInstance();
    board.appendChild(one);
    one.x = variant.x;
    one.y = variant.y;
  }
  return board;
}

/** Puts a layer where another one is, and takes that one away. */
function standIn(old: SceneNode, next: SceneNode): void {
  const parent = old.parent as FrameNode;
  parent.insertChild(parent.children.indexOf(old), next);
  if ('layoutMode' in parent && parent.layoutMode !== 'NONE' && 'layoutPositioning' in old && 'layoutPositioning' in next) {
    next.layoutPositioning = old.layoutPositioning;
    if (old.layoutSizingHorizontal === 'FILL') next.layoutSizingHorizontal = 'FILL';
    if (old.layoutSizingVertical === 'FILL') next.layoutSizingVertical = 'FILL';
  }
  next.relativeTransform = old.relativeTransform;
  next.visible = old.visible;
  old.remove();
}

/** One screen: a frame with the corners, shadow and bar, and a copy of the layer in it that can still be edited. */
async function drawScreen(parent: FrameNode, item: PlacedScreen, frame: FrameStyle, shadow: boolean, unit: number): Promise<void> {
  const source = await findLayer(item.id);
  const flat = item.kind === 'flat';
  const { rim, bar, radius } = item.kind === 'flat' ? { rim: 0, bar: 0, radius: 0 } : chromeOf(item.kind, frame);
  const { width: w, height: h } = item;
  const inset = rim * w;
  const top = inset + bar * w;
  const look = frame === 'dark' ? CHROME.dark : CHROME.light;

  const holder = figma.createFrame();
  parent.appendChild(holder);
  holder.name = source.name;
  holder.resize(w, h);
  holder.cornerRadius = radius * w;
  holder.clipsContent = !flat;
  holder.fills = flat ? [] : [paint(look.rim)];
  if (shadow && !flat) holder.effects = shadows(unit);

  if (bar > 0) {
    box(holder, 'Bar', 0, 0, w, top, look.bar);
    box(holder, 'Address', w * 0.32, top * 0.26, w * 0.36, top * 0.48, look.field, top * 0.24);
  }
  let screen = holder;
  if (inset > 0) {
    screen = figma.createFrame();
    holder.appendChild(screen);
    screen.name = 'Screen';
    screen.x = inset;
    screen.y = inset;
    screen.resize(w - 2 * inset, h - 2 * inset);
    screen.cornerRadius = Math.max(0, radius * w - inset);
    screen.clipsContent = true;
    screen.fills = [];
  }

  const copy = copyOf(source);
  screen.appendChild(copy);
  copy.locked = false;
  const scale = (w - 2 * inset) / copy.width;
  if ('rescale' in copy && Math.abs(scale - 1) > 0.0001) copy.rescale(Math.max(0.01, scale));
  copy.relativeTransform = [[1, 0, 0], [0, 1, screen === holder ? top : 0]];

  const angle = (item.turn * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Turned around its centre: the top-left corner moves to where the turn takes it.
  holder.relativeTransform = [
    [cos, -sin, item.cx - (w / 2) * cos + (h / 2) * sin],
    [sin, cos, item.cy - (w / 2) * sin - (h / 2) * cos],
  ];
}

export const shotsHandlers = {
  /** Puts shots on the open page as frames of their real size, beside everything else. Returns how many. */
  'shots.place': async (p: { shots: PlacedShot[]; frame: FrameStyle; shadow: boolean }): Promise<number> => {
    const made: FrameNode[] = [];
    try {
      for (const shot of p.shots) {
        const frame = figma.createFrame();
        made.push(frame);
        frame.name = shot.name;
        frame.setPluginData(PLACED, '1');
        frame.resize(shot.width, shot.height);
        frame.clipsContent = true;
        frame.fills = 'hex' in shot.behind ? [paint(shot.behind.hex)] : [{ type: 'IMAGE', imageHash: figma.createImage(shot.behind.bytes).hash, scaleMode: 'FILL' }];
        const unit = Math.min(shot.width, (shot.height * 4) / 3);
        for (const band of shot.bands || []) box(frame, 'Edge', band.x, band.y, band.width, band.height, band.hex);
        for (const item of shot.items) await drawScreen(frame, item, p.frame, p.shadow, unit);
        const before = made[made.length - 2];
        if (before) {
          frame.x = before.x + before.width + GAP;
          frame.y = before.y;
        } else {
          placeOnPage(frame, GAP);
        }
      }
    } catch (err) {
      for (const frame of made) if (!frame.removed) frame.remove();
      throw err;
    }
    // They are shown but not selected: the panel works on what is selected, and would go on with its own shots.
    figma.viewport.scrollAndZoomIntoView(made);
    figma.commitUndo();
    return made.length;
  },
};
