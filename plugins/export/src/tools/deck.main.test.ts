import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item, Paragraph, Slide, TextBlock } from '../lib/deck';
import { deckHandlers, type SlideJob } from './deck.main';

/** A stand-in for a Figma layer: it keeps what is set on it and where it hangs. */
class Layer {
  id: string;
  name = '';
  x = 0;
  y = 0;
  width = 100;
  height = 100;
  parent: Layer | null = null;
  children: Layer[] = [];
  removed = false;
  ranges: unknown[][] = [];
  [key: string]: unknown;
  constructor(public type: string, all: Map<string, Layer>) {
    this.id = `9:${all.size + 1}`;
    all.set(this.id, this);
  }
  appendChild(child: Layer) {
    child.leave();
    child.parent = this;
    this.children.push(child);
  }
  leave() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  remove() {
    this.leave();
    this.removed = true;
  }
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  async setVectorNetworkAsync(network: unknown) {
    this.network = network;
  }
}

/** Text is as high as its lines of 20, whatever its size. */
class Words extends Layer {
  get characters(): string {
    return this.words as string;
  }
  set characters(text: string) {
    if (!this.fontName) throw new Error('No font');
    this.words = text;
    this.height = text.split('\n').length * 20;
    this.width = text.length * 10;
  }
}
for (const name of ['FontName', 'FontSize', 'Fills', 'TextDecoration', 'TextCase', 'LetterSpacing', 'Hyperlink', 'LineHeight', 'ParagraphSpacing', 'ListOptions', 'Indentation', 'ListSpacing']) {
  Object.defineProperty(Words.prototype, `setRange${name}`, {
    value(this: Words, from: number, to: number, value: unknown) {
      this.ranges.push([name, from, to, value]);
    },
  });
}

let page: Layer;
let loaded: string[];
let all: Map<string, Layer>;
const done = vi.fn();

beforeEach(() => {
  all = new Map();
  loaded = [];
  page = new Layer('PAGE', all);
  const make = (type: string) => () => (type === 'TEXT' ? new Words(type, all) : new Layer(type, all));
  vi.stubGlobal('figma', {
    currentPage: page,
    viewport: { scrollAndZoomIntoView: done },
    commitUndo: done,
    createFrame: make('FRAME'),
    createRectangle: make('RECTANGLE'),
    createEllipse: make('ELLIPSE'),
    createVector: make('VECTOR'),
    createText: make('TEXT'),
    group: (nodes: Layer[], parent: Layer) => {
      const group = new Layer('GROUP', all);
      for (const node of nodes) group.appendChild(node);
      parent.appendChild(group);
      return group;
    },
    getNodeByIdAsync: async (id: string) => all.get(id) ?? null,
    loadFontAsync: async (font: FontName) => {
      if (font.family === 'Gone') throw new Error('No such font');
      loaded.push(`${font.family} ${font.style}`);
    },
    listAvailableFontsAsync: async () => [{ fontName: { family: 'Inter', style: 'Regular' } }, { fontName: { family: 'Inter', style: 'Bold' } }],
  });
});
afterEach(() => vi.unstubAllGlobals());

const run = { text: 'Hi', size: 24, hex: '#112233', alpha: 1, family: 'Inter', bold: false, italic: false, underline: false, strike: false, caps: 'none' as const, spacing: 0, link: '' };
const line: Paragraph = { runs: [run], align: 'left', level: 0, bullet: 'none', left: 0, first: 0, before: 0, after: 0, line: null };
const block = (more: Partial<TextBlock> = {}): TextBlock => ({ paragraphs: [line], anchor: 'middle', inset: [10, 5, 10, 5], wrap: true, turn: 0, ...more });
const item = (more: Partial<Item> = {}): Item => ({ name: 'Thing', x: 100, y: 50, width: 200, height: 100, turn: 0, flipX: false, flipY: false, shape: { kind: 'box', radius: [0, 0, 0, 0] }, fill: { kind: 'solid', hex: '#FF0000', alpha: 0.5 }, stroke: null, shadow: null, text: null, items: null, ...more });
const slide = (...items: Item[]): Slide => ({ name: 'One', hidden: false, background: { kind: 'solid', hex: '#FFFFFF', alpha: 1 }, items });
const place = async (s: Slide, more: Partial<SlideJob> = {}): Promise<Layer> => {
  const id = await deckHandlers['deck.slide']({ slide: s, name: '01 One', width: 960, height: 540, page: page.id, x: 40, y: 20, fonts: { 'Inter|': { family: 'Inter', style: 'Regular', exact: true } }, images: {}, ...more });
  return all.get(id) as Layer;
};

describe('a slide on the canvas', () => {
  it('is a frame of the asked size, at the asked place, that hides what hangs over', async () => {
    const frame = await place(slide());
    expect(frame).toMatchObject({ type: 'FRAME', name: '01 One', x: 40, y: 20, width: 960, height: 540, clipsContent: true, parent: page });
    expect(frame.fills).toMatchObject([{ type: 'SOLID', opacity: 1 }]);
  });

  it('keeps shapes in order with fill, line, shadow and turn', async () => {
    const frame = await place(
      slide(
        item({ turn: 90, stroke: { hex: '#0000FF', alpha: 1, width: 3, dash: [6, 3] }, shadow: { hex: '#000000', alpha: 0.4, x: 1, y: 2, blur: 5 }, shape: { kind: 'box', radius: [4, 4, 4, 4] } }),
        item({ name: 'Round', shape: { kind: 'ellipse' }, flipX: true }),
      ),
    );
    const [box, round] = frame.children;
    expect(box).toMatchObject({ type: 'RECTANGLE', name: 'Thing', topLeftRadius: 4, strokeWeight: 3, dashPattern: [6, 3] });
    expect(box.fills).toMatchObject([{ opacity: 0.5 }]);
    expect(box.effects).toMatchObject([{ type: 'DROP_SHADOW', radius: 5, offset: { x: 1, y: 2 } }]);
    // Turned about its middle at 200, 100: the first corner ends up at the top right.
    const [[a, b, x], [c, d, y]] = box.relativeTransform as number[][];
    expect([a, b, x, c, d, y].map((n) => Math.round(n) + 0)).toEqual([0, -1, 250, 1, 0, 0]);
    expect(round).toMatchObject({ type: 'ELLIPSE', relativeTransform: [[-1, -0, 300], [-0, 1, 50]] });
  });

  it('puts words that fit a box inside it, as one frame', async () => {
    const frame = await place(slide(item({ text: block() })));
    expect(frame.children).toHaveLength(1);
    const [button] = frame.children;
    expect(button).toMatchObject({ type: 'FRAME', name: 'Thing', layoutMode: 'VERTICAL', primaryAxisAlignItems: 'CENTER', paddingLeft: 10, paddingTop: 5 });
    expect(button.children).toMatchObject([{ type: 'TEXT', characters: 'Hi', layoutSizingHorizontal: 'FILL' }]);
  });

  it('groups words with any other shape, the words on top and never mirrored', async () => {
    const frame = await place(slide(item({ shape: { kind: 'ellipse' }, flipX: true, text: block() })));
    expect(frame.children).toMatchObject([{ type: 'GROUP', name: 'Thing' }]);
    const [shape, words] = frame.children[0].children;
    expect([shape.name, words.name]).toEqual(['Shape', 'Text']);
    // 100 high less two insets of 5 leaves 90: a line of 20 in the middle starts at 5 + 35.
    expect(words.relativeTransform).toEqual([[1, -0, 110], [0, 1, 90]]);
  });

  it('writes plain words without a shape, at the anchor they have', async () => {
    const frame = await place(slide(item({ fill: null, text: block({ anchor: 'bottom', wrap: false, paragraphs: [{ ...line, align: 'right' }] }) })));
    expect(frame.children).toMatchObject([{ type: 'TEXT', name: 'Thing', textAutoResize: 'WIDTH_AND_HEIGHT', relativeTransform: [[1, -0, 270], [0, 1, 125]] }]);
  });

  it('gives each piece of text its own style', async () => {
    const text = block({
      paragraphs: [
        { ...line, after: 4, line: { share: 0.9 }, runs: [run, { ...run, text: ' you', underline: true, caps: 'small', spacing: 2, link: 'https://example.com' }] },
        { ...line, runs: [{ ...run, text: '' }] },
        { ...line, bullet: 'number', level: 1, before: 8, line: { px: 30 }, runs: [{ ...run, link: 'javascript:alert(1)' }] },
      ],
    });
    const frame = await place(slide(item({ fill: null, text })));
    const words = frame.children[0];
    expect(words.characters).toBe('Hi you\n\nHi');
    const said = (name: string) => words.ranges.filter((r) => r[0] === name).map((r) => r.slice(1));
    expect(said('FontSize')).toEqual([[0, 2, 24], [2, 7, 24], [7, 8, 24], [8, 10, 24]]);
    expect(said('TextDecoration')).toEqual([[2, 7, 'UNDERLINE']]);
    expect(said('TextCase')).toEqual([[2, 7, 'SMALL_CAPS']]);
    expect(said('Hyperlink')).toEqual([[2, 6, { type: 'URL', value: 'https://example.com' }]]);
    expect(said('LineHeight')).toEqual([[0, 7, { unit: 'PERCENT', value: 108 }], [8, 10, { unit: 'PIXELS', value: 30 }]]);
    expect(said('ParagraphSpacing')).toEqual([[0, 7, 4], [7, 8, 8]]);
    expect(said('ListOptions')).toEqual([[8, 10, { type: 'ORDERED' }]]);
    expect(said('Indentation')).toEqual([[8, 10, 2]]);
  });

  it('draws lines with heads, and outlines where they start', async () => {
    const frame = await place(slide(item({ fill: null, stroke: { hex: '#000000', alpha: 1, width: 1, dash: [] }, shape: { kind: 'line', points: [[0, 0], [200, 100]], start: 'dot', end: 'arrow' } }), item({ shape: { kind: 'path', d: 'M 0 0 L 10 0 Z' } })));
    const [arrow, outline] = frame.children;
    expect(arrow).toMatchObject({ type: 'VECTOR', fills: [], network: { vertices: [{ strokeCap: 'CIRCLE_FILLED' }, { x: 200, y: 100, strokeCap: 'ARROW_EQUILATERAL' }], segments: [{ start: 0, end: 1 }] } });
    expect(outline.vectorPaths).toEqual([{ windingRule: 'EVENODD', data: 'M 0 0 L 10 0 Z' }]);
  });

  it('draws a curved connector with handles measured from its ends', async () => {
    const shape = { kind: 'line' as const, points: [[0, 0], [200, 100]] as Array<[number, number]>, curves: [[100, 0, 200, 50]] as Array<[number, number, number, number]>, start: 'none' as const, end: 'arrow' as const };
    const frame = await place(slide(item({ fill: null, stroke: { hex: '#000000', alpha: 1, width: 1, dash: [] }, shape })));
    expect(frame.children[0]).toMatchObject({ network: { vertices: [{}, { strokeCap: 'ARROW_EQUILATERAL' }], segments: [{ start: 0, end: 1, tangentStart: { x: 100, y: 0 }, tangentEnd: { x: 0, y: -50 } }] } });
  });

  it('keeps within what Figma takes: five list levels, and no padding below zero', async () => {
    const deep = await place(slide(item({ fill: null, text: block({ paragraphs: [{ ...line, bullet: 'bullet', level: 8 }] }) })));
    expect(deep.children[0].ranges.filter((r) => r[0] === 'Indentation')).toEqual([['Indentation', 0, 2, 5]]);
    const pulled = await place(slide(item({ text: block({ inset: [-4, 0, 0, 0] }) })));
    expect(pulled.children).toMatchObject([{ type: 'GROUP' }]);
  });

  it('crops pictures the way the file does, and leaves the place empty when one is missing', async () => {
    const picture = item({ fill: { kind: 'picture', media: 'a.png', crop: { left: 0.2, top: 0.1, right: 0, bottom: 0.1 }, alpha: 1, tint: null } });
    const frame = await place(slide(picture), { images: { 'a.png': 'hash' } });
    expect(frame.children[0].fills).toMatchObject([{ type: 'IMAGE', imageHash: 'hash', scaleMode: 'CROP', imageTransform: [[0.8, 0, 0.2], [0, 0.8, 0.1]] }]);
    expect((await place(slide(picture))).children[0].fills).toEqual([]);
  });

  it('keeps groups, and drops the ones with nothing in them', async () => {
    const frame = await place(slide(item({ name: 'Set', items: [item(), item({ name: 'Two' })] }), item({ name: 'None', items: [] })));
    expect(frame.children).toMatchObject([{ type: 'GROUP', name: 'Set', children: [{ name: 'Thing' }, { name: 'Two' }] }]);
  });

  it('starts and ends a gradient at the edges', async () => {
    const stops = [{ at: 0, hex: '#000000', alpha: 1 }, { at: 1, hex: '#FFFFFF', alpha: 1 }];
    const frame = await place(slide(item({ fill: { kind: 'gradient', stops, angle: 90, center: null } }), item({ fill: { kind: 'gradient', stops, angle: 0, center: [0.5, 0.5] } })));
    const at = (n: number, x: number, y: number) => {
      const [[a, b, c]] = (frame.children[n].fills as GradientPaint[])[0].gradientTransform;
      return a * x + b * y + c;
    };
    expect([at(0, 0.3, 0), at(0, 0.3, 1)].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 1]);
    expect(at(1, 0.5, 0.5)).toBeCloseTo(0.5);
  });

  it('takes its own frame away when something fails, and nothing else', async () => {
    const other = new Layer('RECTANGLE', all);
    page.appendChild(other);
    const broken = item({ text: block({ paragraphs: [{ ...line, runs: [{ ...run, family: 'Unknown' }] }] }) });
    await expect(place(slide(broken))).rejects.toThrow();
    expect(page.children).toEqual([other]);
    await expect(place(slide(), { fonts: { x: { family: 'Gone', style: 'Regular', exact: false } } })).rejects.toThrow('No such font');
    await expect(place(slide(), { page: '0:0' })).rejects.toThrow('page');
    expect(page.children).toEqual([other]);
  });
});

describe('around the slides', () => {
  it('starts to the right of everything, level with the top', async () => {
    expect(await deckHandlers['deck.start']()).toEqual({ page: page.id, x: 0, y: 0 });
    page.appendChild(Object.assign(new Layer('FRAME', all), { x: -50, y: 30, width: 100 }));
    page.appendChild(Object.assign(new Layer('FRAME', all), { x: 200, y: -80, width: 300 }));
    expect(await deckHandlers['deck.start']()).toEqual({ page: page.id, x: 700, y: -80 });
  });

  it('finds a font for each one asked for', async () => {
    const wanted = [{ family: 'Inter', bold: true, italic: false }, { family: 'Calibri', bold: false, italic: false }];
    expect(await deckHandlers['deck.fonts']({ wanted })).toEqual({ 'Inter|b': { family: 'Inter', style: 'Bold', exact: true }, 'Calibri|': { family: 'Inter', style: 'Regular', exact: false } });
  });

  it('selects the frames that are still there and makes one step to undo', async () => {
    const frame = await place(slide());
    done.mockClear();
    await deckHandlers['deck.done']({ ids: [frame.id, '0:0'] });
    expect(page.selection).toEqual([frame]);
    expect(done).toHaveBeenCalledTimes(2);
  });
});
