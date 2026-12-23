// What a slide of a PowerPoint file is made of, after its styles have been worked out. The reader makes it, the panel
// draws it small, and the sandbox turns it into layers.
import { scaleLine, type Shape } from './geometry';

export interface Tone {
  hex: string;
  /** 0 to 1. */
  alpha: number;
}

/** Shares of the picture cut off on each side. */
export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Fill =
  | ({ kind: 'solid' } & Tone)
  /** Angle in degrees, clockwise from left to right. A round one has its middle, in shares of the shape, instead. */
  | { kind: 'gradient'; stops: Array<Tone & { at: number }>; angle: number; center: [number, number] | null }
  /** `media` is the path of the picture inside the file. `tint` holds what its black and its white become. */
  | { kind: 'picture'; media: string; crop: Crop; alpha: number; tint: [string, string] | null };

export interface Stroke extends Tone {
  width: number;
  dash: number[];
}

export interface Run {
  text: string;
  /** In px, like all sizes here. */
  size: number;
  hex: string;
  alpha: number;
  family: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** 'small' shows lower case letters as small capitals. */
  caps: 'none' | 'all' | 'small';
  spacing: number;
  link: string;
}

export interface Paragraph {
  runs: Run[];
  align: 'left' | 'center' | 'right' | 'justify';
  level: number;
  bullet: 'none' | 'bullet' | 'number';
  /** Where the lines start, and how much further the first one does. Negative when a bullet hangs in front. */
  left: number;
  first: number;
  before: number;
  after: number;
  /** A share of the usual line height, or px. null for the font's own. */
  line: { share: number } | { px: number } | null;
}

export interface TextBlock {
  paragraphs: Paragraph[];
  anchor: 'top' | 'middle' | 'bottom';
  /** Left, top, right, bottom. */
  inset: [number, number, number, number];
  wrap: boolean;
  /** Quarter turns of the text inside its shape, in degrees. */
  turn: 0 | 90 | 270;
}

export interface Item {
  name: string;
  /** The box before it is turned about its middle. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, clockwise. */
  turn: number;
  flipX: boolean;
  flipY: boolean;
  shape: Shape;
  fill: Fill | null;
  stroke: Stroke | null;
  shadow: (Tone & { x: number; y: number; blur: number }) | null;
  text: TextBlock | null;
  /** Set on a group. Its items lie on the slide, not in the group. */
  items: Item[] | null;
}

export interface Slide {
  name: string;
  hidden: boolean;
  background: Fill;
  items: Item[];
}

export interface Deck {
  width: number;
  height: number;
  slides: Slide[];
  /** Things that could not be brought over, in words. */
  notes: string[];
}

export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

type Picture = Extract<Fill, { kind: 'picture' }>;

/** One picture in two tints is two pictures. */
export const mediaKey = (fill: Pick<Picture, 'media' | 'tint'>): string => (fill.tint ? `${fill.media}|${fill.tint.join('|')}` : fill.media);

/** Every item at any depth, groups included. */
export function everyItem(items: ReadonlyArray<Item>): Item[] {
  return items.flatMap((item) => [item, ...(item.items ? everyItem(item.items) : [])]);
}

/** The pictures a slide needs. */
export function mediaOf(slide: Slide): Picture[] {
  const out = new Map<string, Picture>();
  for (const fill of [slide.background, ...everyItem(slide.items).map((i) => i.fill)]) if (fill && fill.kind === 'picture') out.set(mediaKey(fill), fill);
  return Array.from(out.values());
}

/** The fonts of slides, each once. */
export function fontsOf(slides: ReadonlyArray<Slide>): Array<{ family: string; bold: boolean; italic: boolean }> {
  const out = new Map<string, { family: string; bold: boolean; italic: boolean }>();
  for (const slide of slides) {
    for (const item of everyItem(slide.items)) {
      for (const p of item.text ? item.text.paragraphs : []) for (const { family, bold, italic } of p.runs) out.set(`${family}|${bold}|${italic}`, { family, bold, italic });
    }
  }
  return Array.from(out.values());
}

export const textOf = (block: TextBlock): string => block.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');

/** The first line of the largest text, which is the title on nearly every slide. */
export function titleOf(items: ReadonlyArray<Item>): string {
  let best = '';
  let size = 0;
  for (const item of everyItem(items)) {
    if (!item.text) continue;
    const text = textOf(item.text).replace(/\s+/g, ' ').trim();
    const largest = Math.max(0, ...item.text.paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim() !== '').map((r) => r.size)));
    if (text !== '' && largest > size) {
      best = text;
      size = largest;
    }
  }
  return best.slice(0, 80);
}

/** The same slide at another scale. */
export function scaleSlide(slide: Slide, k: number): Slide {
  if (k === 1) return slide;
  const scaleShape = (shape: Shape): Shape => {
    if (shape.kind === 'box') return { kind: 'box', radius: shape.radius.map((r) => r * k) as [number, number, number, number] };
    if (shape.kind === 'line') return scaleLine(shape, k, k);
    if (shape.kind === 'path') return { kind: 'path', d: shape.d.replace(/-?\d*\.?\d+(?:e-?\d+)?/g, (n) => String(Math.round(Number(n) * k * 1000) / 1000)) };
    return shape;
  };
  const scaleText = (text: TextBlock): TextBlock => ({
    ...text,
    inset: text.inset.map((n) => n * k) as [number, number, number, number],
    paragraphs: text.paragraphs.map((p) => ({
      ...p,
      left: p.left * k,
      first: p.first * k,
      before: p.before * k,
      after: p.after * k,
      line: p.line && 'px' in p.line ? { px: p.line.px * k } : p.line,
      runs: p.runs.map((r) => ({ ...r, size: r.size * k, spacing: r.spacing * k })),
    })),
  });
  const scaleItem = (item: Item): Item => ({
    ...item,
    x: item.x * k,
    y: item.y * k,
    width: item.width * k,
    height: item.height * k,
    shape: scaleShape(item.shape),
    stroke: item.stroke && { ...item.stroke, width: item.stroke.width * k, dash: item.stroke.dash.map((n) => n * k) },
    shadow: item.shadow && { ...item.shadow, x: item.shadow.x * k, y: item.shadow.y * k, blur: item.shadow.blur * k },
    text: item.text && scaleText(item.text),
    items: item.items && item.items.map(scaleItem),
  });
  return { ...slide, items: slide.items.map(scaleItem) };
}
