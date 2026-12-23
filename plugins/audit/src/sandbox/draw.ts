// Drawing on the canvas for this suite's reports and notes: text, auto layout stacks, chips, and finding a drawing again.
// What it draws is the person's own document, so its colours are fixed and read on light and dark pages alike.
import { solidPaint } from '@ofp/sandbox';
import type { RGB } from '@ofp/shared';
import { GENERATED_KEY, pageBox } from '../tools/common.main';
import { freeSpotRight } from '../lib/vision';

const hex = (r: number, g: number, b: number): RGB => ({ r: r / 255, g: g / 255, b: b / 255 });

export const INK = {
  paper: hex(255, 255, 255),
  text: hex(23, 25, 29),
  quiet: hex(95, 101, 112),
  line: hex(226, 229, 233),
  soft: hex(245, 246, 248),
  blue: hex(20, 92, 184),
  plum: hex(122, 53, 118),
  green: hex(17, 110, 72),
  amber: hex(140, 84, 0),
  red: hex(180, 35, 24),
};
/** Pale grounds for a word in the same colour. */
export const TINT = { green: hex(225, 244, 234), amber: hex(253, 240, 213), red: hex(253, 231, 229), blue: hex(228, 239, 253), quiet: hex(238, 240, 243) };

export type InterStyle = 'Regular' | 'Medium' | 'Semi Bold' | 'Bold';

/** Load once before drawing. Inter comes with Figma, so it is always there. */
export async function loadInter(): Promise<void> {
  await Promise.all((['Regular', 'Medium', 'Semi Bold', 'Bold'] as InterStyle[]).map((style) => figma.loadFontAsync({ family: 'Inter', style })));
}

export function text(value: string, size: number, color: RGB = INK.text, style: InterStyle = 'Regular'): TextNode {
  const node = figma.createText();
  node.fontName = { family: 'Inter', style };
  node.fontSize = size;
  node.lineHeight = { unit: 'PIXELS', value: Math.round(size * 1.45) };
  node.characters = value;
  node.fills = [solidPaint(color)];
  node.name = value.slice(0, 40) || 'Text';
  return node;
}

export interface StackOptions {
  gap?: number;
  /** One number for all sides, or [vertical, horizontal]. */
  pad?: number | [number, number];
  fill?: RGB;
  radius?: number;
  /** Fixed width. Without it the stack hugs what is inside. */
  width?: number;
  centre?: boolean;
}

export function stack(name: string, direction: 'VERTICAL' | 'HORIZONTAL', options: StackOptions = {}): FrameNode {
  const node = figma.createFrame();
  node.name = name;
  node.fills = options.fill ? [solidPaint(options.fill)] : [];
  node.clipsContent = false;
  node.layoutMode = direction;
  const [v, h] = Array.isArray(options.pad) ? options.pad : [options.pad || 0, options.pad || 0];
  node.paddingTop = v;
  node.paddingBottom = v;
  node.paddingLeft = h;
  node.paddingRight = h;
  node.itemSpacing = options.gap || 0;
  if (options.radius) node.cornerRadius = options.radius;
  if (options.centre) node.counterAxisAlignItems = 'CENTER';
  node.layoutSizingVertical = 'HUG';
  if (options.width) {
    node.resize(options.width, Math.max(1, node.height));
    node.layoutSizingHorizontal = 'FIXED';
    node.layoutSizingVertical = 'HUG';
  } else node.layoutSizingHorizontal = 'HUG';
  return node;
}

/** Add a layer to a stack and let it take the full width. Text wraps instead of running on. */
export function addFill(parent: FrameNode, child: TextNode | FrameNode): void {
  parent.appendChild(child);
  if (child.type === 'TEXT') child.textAutoResize = 'HEIGHT';
  child.layoutSizingHorizontal = 'FILL';
}

/** A word on a coloured ground. */
export function chip(value: string, size: number, ink: RGB, ground: RGB, style: InterStyle = 'Medium'): FrameNode {
  const node = stack(value.slice(0, 40), 'HORIZONTAL', { pad: [Math.round(size * 0.2), Math.round(size * 0.55)], fill: ground, radius: Math.round(size * 0.35) });
  node.appendChild(text(value, size, ink, style));
  return node;
}

/** The drawing a tool made earlier for the same layer, so running it again updates it instead of adding another. */
export function findDrawing(key: string, owner: string): FrameNode | null {
  for (const kid of figma.currentPage.children) if (kid.type === 'FRAME' && kid.getPluginData(key) === owner) return kid;
  return null;
}

/** An empty frame for a drawing: the earlier one with its old content cleared, or a new one that the audits know to leave alone. */
export function drawingFor(key: string, owner: string, name: string, kind: string): { frame: FrameNode; isNew: boolean } {
  const old = findDrawing(key, owner);
  if (old) {
    old.locked = false;
    for (const kid of old.children.slice()) kid.remove();
    old.name = name;
    return { frame: old, isNew: false };
  }
  const frame = figma.createFrame();
  frame.name = name;
  frame.fills = [];
  frame.clipsContent = false;
  frame.setPluginData(key, owner);
  frame.setPluginData(GENERATED_KEY, kind);
  return { frame, isNew: true };
}

/** Put a new drawing in the first free place to the right of a layer, or of everything when there is none. */
export function placeBeside(drawing: SceneNode, beside: SceneNode | null, gap = 80): void {
  const others = figma.currentPage.children.filter((kid) => kid !== drawing);
  const boxes = others.map((kid) => pageBox(kid));
  const size = { width: drawing.width, height: drawing.height };
  if (beside) {
    const box = pageBox(beside);
    const spot = freeSpotRight({ x: box.x, y: box.y, width: box.width, height: size.height }, size, boxes, gap);
    drawing.x = spot.x;
    drawing.y = box.y;
    return;
  }
  drawing.x = boxes.length > 0 ? Math.max(...boxes.map((b) => b.x + b.width)) + gap : 0;
  drawing.y = boxes.length > 0 ? Math.min(...boxes.map((b) => b.y)) : 0;
}
