// A small stand-in for the Figma document, for tests only. Nothing in the plugin imports it.
// It models what the handlers rely on: the layer tree, selection, plugin data, cloning, and text that keeps a
// style per character and refuses edits until its font is loaded, as Figma does.
// Sizes are crude on purpose: a character is 7 px wide and a line is 20 px tall.

const CHAR = 7;
const LINE = 20;

interface World {
  seq: number;
  byId: Map<string, FakeNode>;
  loaded: Set<string>;
  page: FakeParent | null;
}

const fontKey = (font: { family: string; style: string }) => `${font.family}/${font.style}`;

export class FakeNode {
  readonly id: string;
  name: string;
  type: string;
  visible = true;
  removed = false;
  parent: FakeParent | null = null;
  x = 0;
  y = 0;
  width = 100;
  height = 100;
  readonly world: World;
  private data: Record<string, string> = {};

  constructor(world: World, type: string, name: string) {
    this.world = world;
    this.type = type;
    this.name = name;
    this.id = `${world.seq++}:1`;
    world.byId.set(this.id, this);
  }

  getPluginData(key: string): string {
    return this.data[key] || '';
  }
  setPluginData(key: string, value: string): void {
    this.data[key] = value;
  }
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
    this.removed = true;
  }

  private absolute(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    let n: FakeNode | null = this;
    while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
      x += n.x;
      y += n.y;
      n = n.parent;
    }
    return { x, y };
  }
  get absoluteTransform(): number[][] {
    const at = this.absolute();
    return [
      [1, 0, at.x],
      [0, 1, at.y],
    ];
  }
  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } {
    const at = this.absolute();
    return { x: at.x, y: at.y, width: this.width, height: this.height };
  }
  get absoluteRenderBounds(): { x: number; y: number; width: number; height: number } {
    return this.absoluteBoundingBox;
  }

  /** Copy everything a handler may have set on the node, such as layout settings and plugin data. */
  protected copyInto(target: FakeNode): void {
    const skip = ['id', 'world', 'parent', 'children', 'removed'];
    const from = this as unknown as Record<string, unknown>;
    const to = target as unknown as Record<string, unknown>;
    for (const key of Object.keys(from)) if (skip.indexOf(key) === -1) to[key] = key === 'data' ? { ...(from[key] as object) } : from[key];
  }
  protected blank(): FakeNode {
    return new FakeNode(this.world, this.type, this.name);
  }
  protected deepCopy(): FakeNode {
    const copy = this.blank();
    this.copyInto(copy);
    return copy;
  }
  /** Like Figma, the copy lands on the current page. */
  clone(): FakeNode {
    const copy = this.deepCopy();
    if (this.world.page) this.world.page.appendChild(copy);
    return copy;
  }
}

export class FakeParent extends FakeNode {
  children: FakeNode[] = [];
  selection: FakeNode[] = [];
  layoutMode = 'NONE';

  appendChild(child: FakeNode): void {
    this.insertChild(this.children.length, child);
  }
  insertChild(index: number, child: FakeNode): void {
    if (child.parent) child.parent.children = child.parent.children.filter((c) => c !== child);
    const at = Math.min(index, this.children.length);
    this.children = this.children.slice(0, at).concat([child], this.children.slice(at));
    child.parent = this;
  }
  protected override blank(): FakeNode {
    return new FakeParent(this.world, this.type, this.name);
  }
  protected override deepCopy(): FakeNode {
    const copy = this.blank() as FakeParent;
    this.copyInto(copy);
    copy.selection = [];
    for (const child of this.children) copy.appendChild((child as unknown as { deepCopy(): FakeNode }).deepCopy());
    return copy;
  }
}

export class FakeText extends FakeNode {
  hasMissingFont = false;
  autoRename = false;
  fontSize = 14;
  textTruncation = 'DISABLED';
  maxLines: number | null = null;
  fontName: { family: string; style: string } = { family: 'Inter', style: 'Regular' };
  /** One style tag per character. Tests read it to see which characters kept their styling. */
  styles: string[] = [];
  private chars = '';
  private resizeMode = 'WIDTH_AND_HEIGHT';

  constructor(world: World, name: string, text = '', style = 'regular') {
    super(world, 'TEXT', name);
    this.chars = text;
    this.styles = text.split('').map(() => style);
    this.layout();
  }

  private needFont(): void {
    if (this.hasMissingFont || !this.world.loaded.has(fontKey(this.fontName))) throw new Error(`Cannot change "${this.name}": its font is not loaded.`);
  }
  private layout(): void {
    const lines = this.chars.split('\n');
    if (this.resizeMode === 'WIDTH_AND_HEIGHT') {
      this.width = lines.reduce((max, l) => Math.max(max, l.length * CHAR), 0);
      this.height = lines.length * LINE;
    } else if (this.resizeMode === 'HEIGHT') {
      this.height = lines.reduce((sum, l) => sum + Math.max(1, Math.ceil((l.length * CHAR) / Math.max(1, this.width))), 0) * LINE;
    }
  }

  get textAutoResize(): string {
    return this.resizeMode;
  }
  set textAutoResize(mode: string) {
    this.needFont();
    this.resizeMode = mode;
    this.layout();
  }
  /** Set a fixed box without the font check, as a designer would have done before the plugin ran. */
  fix(width: number, height: number): this {
    this.resizeMode = 'NONE';
    this.width = width;
    this.height = height;
    return this;
  }

  get characters(): string {
    return this.chars;
  }
  /** Setting all characters at once loses every style but the first, as in Figma. */
  set characters(next: string) {
    this.needFont();
    const first = this.styles[0] || 'regular';
    this.chars = next;
    this.styles = next.split('').map(() => first);
    this.layout();
  }
  insertCharacters(start: number, text: string, useStyle: 'BEFORE' | 'AFTER' = 'BEFORE'): void {
    this.needFont();
    if (start < 0 || start > this.chars.length) throw new Error('insertCharacters: start is out of range.');
    const before = this.styles[start - 1];
    const after = this.styles[start];
    const style = (useStyle === 'AFTER' ? after || before : before || after) || 'regular';
    this.chars = this.chars.slice(0, start) + text + this.chars.slice(start);
    this.styles = this.styles.slice(0, start).concat(text.split('').map(() => style), this.styles.slice(start));
    this.layout();
  }
  deleteCharacters(start: number, end: number): void {
    this.needFont();
    if (start < 0 || end > this.chars.length || start > end) throw new Error('deleteCharacters: range is out of bounds.');
    this.chars = this.chars.slice(0, start) + this.chars.slice(end);
    this.styles = this.styles.slice(0, start).concat(this.styles.slice(end));
    this.layout();
  }
  getRangeAllFontNames(): Array<{ family: string; style: string }> {
    return [this.fontName];
  }
  /** Mark a run of characters with a style, without the font check. For setting up a test. */
  paint(start: number, end: number, style: string): this {
    for (let i = start; i < end; i++) this.styles[i] = style;
    return this;
  }
  protected override blank(): FakeNode {
    return new FakeText(this.world, this.name);
  }
  protected override deepCopy(): FakeNode {
    const copy = this.blank() as FakeText;
    this.copyInto(copy);
    copy.styles = this.styles.slice();
    return copy;
  }
}

export interface FakeFigma {
  /** The object to install as the global `figma`. */
  api: unknown;
  page: FakeParent;
  /** How many undo steps the handlers closed. */
  undoSteps: () => number;
  frame: (name: string, parent?: FakeParent, box?: { x?: number; y?: number; width?: number; height?: number }) => FakeParent;
  instance: (name: string, parent?: FakeParent) => FakeParent;
  text: (name: string, characters: string, parent?: FakeParent, style?: string) => FakeText;
  select: (...nodes: FakeNode[]) => void;
  addPage: (name: string) => FakeParent;
}

/** A fresh document with one page, installed as the global `figma`. */
export function installFakeFigma(): FakeFigma {
  const world: World = { seq: 1, byId: new Map(), loaded: new Set(), page: null };
  const root = new FakeParent(world, 'DOCUMENT', 'Test file');
  const addPage = (name: string): FakeParent => {
    const page = new FakeParent(world, 'PAGE', name);
    root.appendChild(page);
    return page;
  };
  const page = addPage('Page 1');
  world.page = page;
  let undo = 0;

  const make = (type: string, name: string, parent: FakeParent | undefined, box?: { x?: number; y?: number; width?: number; height?: number }): FakeParent => {
    const node = new FakeParent(world, type, name);
    if (box) Object.assign(node, box);
    (parent || page).appendChild(node);
    return node;
  };

  const api = {
    root,
    mixed: Symbol('mixed'),
    get currentPage() {
      return world.page;
    },
    getNodeByIdAsync: async (id: string) => {
      const node = world.byId.get(id);
      return node && !node.removed ? node : null;
    },
    loadAllPagesAsync: async () => undefined,
    setCurrentPageAsync: async (next: FakeParent) => {
      world.page = next;
    },
    loadFontAsync: async (font: { family: string; style: string }) => {
      world.loaded.add(fontKey(font));
    },
    commitUndo: () => {
      undo++;
    },
    createFrame: () => make('FRAME', 'Frame', undefined),
    createRectangle: () => {
      const node = new FakeNode(world, 'RECTANGLE', 'Rectangle');
      page.appendChild(node);
      return node;
    },
    createText: () => {
      const node = new FakeText(world, 'Text');
      page.appendChild(node);
      return node;
    },
    viewport: { scrollAndZoomIntoView: () => undefined },
    ui: { postMessage: () => undefined },
    notify: () => undefined,
  };
  (globalThis as unknown as { figma: unknown }).figma = api;

  return {
    api,
    page,
    undoSteps: () => undo,
    frame: (name, parent, box) => make('FRAME', name, parent, box),
    instance: (name, parent) => make('INSTANCE', name, parent),
    text: (name, characters, parent, style) => {
      const node = new FakeText(world, name, characters, style);
      (parent || page).appendChild(node);
      return node;
    },
    select: (...nodes) => {
      page.selection = nodes;
    },
    addPage,
  };
}
