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
  /** Scale and rotation. A mirrored layer has -1 first. */
  turn: [number, number, number, number] = [1, 0, 0, 1];
  readonly world: World;
  private data: Record<string, string> = {};

  constructor(world: World, type: string, name: string) {
    this.world = world;
    this.type = type;
    this.name = name;
    this.id = `${world.seq++}:1`;
    world.byId.set(this.id, this);
  }

  /** True inside an instance that was sealed: Figma refuses to move, flip or reorder there. */
  isSealed(): boolean {
    for (let n: FakeParent | null = this.parent; n; n = n.parent) if (n instanceof FakeInstance && n.sealed) return true;
    return false;
  }
  get relativeTransform(): number[][] {
    return [
      [this.turn[0], this.turn[1], this.x],
      [this.turn[2], this.turn[3], this.y],
    ];
  }
  set relativeTransform(m: number[][]) {
    if (this.isSealed()) throw new Error('in set_relativeTransform: This property cannot be overridden in an instance');
    this.turn = [m[0][0], m[0][1], m[1][0], m[1][1]];
    this.x = m[0][2];
    this.y = m[1][2];
  }
  exportAsync(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array([this.x & 255]));
  }

  getPluginDataKeys(): string[] {
    return Object.keys(this.data);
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
    const skip = ['id', 'world', 'parent', 'children', 'removed', 'sealed', 'followers'];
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

  private under(): FakeNode[] {
    const out: FakeNode[] = [];
    for (const child of this.children) {
      out.push(child);
      if (child instanceof FakeParent) out.push(...child.under());
    }
    return out;
  }
  findOne(test: (node: FakeNode) => boolean): FakeNode | null {
    return this.under().filter(test)[0] || null;
  }
  findAll(test: (node: FakeNode) => boolean = () => true): FakeNode[] {
    return this.under().filter(test);
  }
  findAllWithCriteria(by: { types?: string[]; pluginData?: { keys?: string[] } }): FakeNode[] {
    const keys = by.pluginData && by.pluginData.keys;
    return this.under().filter((n) => (!by.types || by.types.indexOf(n.type) !== -1) && (!keys || n.getPluginDataKeys().some((k) => keys.indexOf(k) !== -1)));
  }

  appendChild(child: FakeNode): void {
    this.insertChild(this.children.length, child);
  }
  insertChild(index: number, child: FakeNode): void {
    if (this.isSealed() || (this instanceof FakeInstance && this.sealed)) throw new Error('in insertChild: Cannot move node. New parent is an instance or is inside of an instance');
    if (child.parent) child.parent.children = child.parent.children.filter((c) => c !== child);
    const at = Math.min(index, this.children.length);
    this.children = this.children.slice(0, at).concat([child], this.children.slice(at));
    child.parent = this;
  }
  protected override blank(): FakeNode {
    return this instanceof FakeInstance ? new FakeInstance(this.world, this.name) : new FakeParent(this.world, this.type, this.name);
  }
  protected override deepCopy(): FakeNode {
    const copy = this.blank() as FakeParent;
    this.copyInto(copy);
    copy.selection = [];
    for (const child of this.children) copy.appendChild((child as unknown as { deepCopy(): FakeNode }).deepCopy());
    if (this instanceof FakeInstance) (copy as FakeInstance).sealed = this.sealed;
    return copy;
  }
}

export interface FakeProperty {
  type: 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP';
  value: string | boolean;
  boundVariables?: { value: unknown };
}

/** An instance with component properties. Setting one that is not there, or a variant value that does not exist, throws. */
export class FakeInstance extends FakeParent {
  componentProperties: Record<string, FakeProperty> = {};
  /** The options of each variant property, as its component set would list them. */
  variants: Record<string, string[]> = {};
  main: unknown = null;
  /** Set once the test has built its content. */
  sealed = false;

  constructor(world: World, name: string) {
    super(world, 'INSTANCE', name);
  }
  getMainComponentAsync(): Promise<unknown> {
    if (this.main) return Promise.resolve(this.main);
    const defs: Record<string, { type: string; variantOptions: string[] }> = {};
    for (const key of Object.keys(this.variants)) defs[key] = { type: 'VARIANT', variantOptions: this.variants[key] };
    return Promise.resolve({ id: `${this.id}-main`, type: 'COMPONENT', name: this.name, remote: false, parent: { id: `${this.id}-set`, type: 'COMPONENT_SET', name: this.name, componentPropertyDefinitions: defs } });
  }
  setProperties(next: Record<string, string | boolean>): void {
    for (const key of Object.keys(next)) {
      const property = this.componentProperties[key];
      if (!property) throw new Error(`Could not find a component property with name: '${key}'`);
      if (property.type === 'VARIANT' && this.variants[key].indexOf(String(next[key])) === -1) throw new Error('Unable to find a variant with those property values');
      this.componentProperties = { ...this.componentProperties, [key]: { type: property.type, value: next[key] } };
      if (property.type === 'VARIANT') this.swapLayers();
    }
  }
  /** Another variant brings layers of its own: they look the same here, but they have new ids and the old ones are gone. */
  private swapLayers(): void {
    const { sealed } = this;
    this.sealed = false;
    for (const child of this.children.slice()) {
      const inside = child instanceof FakeParent ? child.findAll(() => true) : [];
      this.appendChild(child.clone());
      child.remove();
      for (const node of inside) node.removed = true;
    }
    this.sealed = sealed;
  }
}

export class FakeText extends FakeNode {
  hasMissingFont = false;
  autoRename = false;
  componentPropertyReferences: Record<string, string> | null = null;
  boundVariables: Record<string, unknown> = {};
  fontSize = 14;
  /** The same layer in instances of this layer's component. They read what this one reads until they get words of their own. */
  followers: FakeText[] = [];
  private ownText = false;
  private ownAlign = false;
  private align = 'LEFT';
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

  get textAlignHorizontal(): string {
    return this.align;
  }
  set textAlignHorizontal(align: string) {
    this.align = align;
    this.ownAlign = true;
    for (const f of this.followers) if (!f.ownAlign) f.align = align;
  }
  /** Show a string variable, without the font check. For setting up a test. */
  bind(id = 'V:1'): this {
    this.boundVariables = { characters: { type: 'VARIABLE_ALIAS', id } };
    return this;
  }
  /** After text was written by hand. As in Figma, that ends the tie to a variable without an error. */
  private passOn(): void {
    this.boundVariables = {};
    this.ownText = true;
    for (const f of this.followers) {
      if (f.ownText) continue;
      f.chars = this.chars;
      f.styles = this.styles.slice();
      f.layout();
    }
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
    this.passOn();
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
    this.passOn();
  }
  deleteCharacters(start: number, end: number): void {
    this.needFont();
    if (start < 0 || end > this.chars.length || start > end) throw new Error('deleteCharacters: range is out of bounds.');
    this.chars = this.chars.slice(0, start) + this.chars.slice(end);
    this.styles = this.styles.slice(0, start).concat(this.styles.slice(end));
    this.layout();
    this.passOn();
  }
  getRangeAllFontNames(): Array<{ family: string; style: string }> {
    return [this.fontName];
  }
  /**
   * A style tag stands for a font style here: 'bold' reads as the font Inter bold, and setting a font style sets the tag.
   * It can go on with a text style and a decoration: 'regular|Body|UNDERLINE'.
   */
  getStyledTextSegments(_fields?: unknown, from = 0, to = this.chars.length): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    for (let start = from; start < to; ) {
      let end = start;
      while (end < to && this.styles[end] === this.styles[start]) end++;
      const [style, textStyleId = '', textDecoration = 'NONE'] = this.styles[start].split('|');
      out.push({ characters: this.chars.slice(start, end), start, end, fontName: { family: 'Inter', style }, fontSize: this.fontSize, fills: [], textStyleId, fillStyleId: '', hyperlink: null, textDecoration, textCase: 'ORIGINAL', letterSpacing: { unit: 'PERCENT', value: 0 }, lineHeight: { unit: 'AUTO' }, boundVariables: {} });
      start = end;
    }
    return out;
  }
  setRangeTextStyleIdAsync(start: number, end: number, id: string): Promise<void> {
    this.needFont();
    this.paint(start, end, `${this.styles[start].split('|')[0]}|${id}`);
    return Promise.resolve();
  }
  setRangeTextDecoration(start: number, end: number, decoration: string): void {
    this.needFont();
    const [style, id = ''] = this.styles[start].split('|');
    this.paint(start, end, decoration === 'NONE' ? [style, id].filter((part) => part !== '').join('|') : `${style}|${id}|${decoration}`);
  }
  setRangeFontName(start: number, end: number, font: { style: string }): void {
    this.needFont();
    this.paint(start, end, font.style);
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
  instance: (name: string, parent?: FakeParent) => FakeInstance;
  shape: (name: string, parent?: FakeParent, fills?: unknown[]) => FakeNode & { fills: unknown[] };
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
    createImage: (bytes: Uint8Array) => {
      if (bytes.length === 0) throw new Error('Image is not a supported type');
      return { hash: `hash-${bytes[0]}` };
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
    on: () => undefined,
    variables: {
      getVariableByIdAsync: async (id: string) => ({ id }),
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
    instance: (name, parent) => {
      const node = new FakeInstance(world, name);
      (parent || page).appendChild(node);
      return node;
    },
    shape: (name, parent, fills = [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8 } }]) => {
      const node = Object.assign(new FakeNode(world, 'RECTANGLE', name), { fills });
      (parent || page).appendChild(node);
      return node;
    },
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
