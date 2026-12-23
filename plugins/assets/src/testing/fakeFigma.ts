// A small stand-in for the Figma plugin API, just enough to run this suite's fill and frame handlers in tests: the layer
// tree with transforms, plugin data, groups, instances that refuse new children, image fills and exports. It draws nothing,
// so what a result looks like still has to be checked in Figma.

type Matrix = [[number, number, number], [number, number, number]];
type Paint = { type: string; imageHash?: string; [key: string]: unknown };

let counter = 0;
let page: FakeNode;

const mul = (a: Matrix, b: Matrix): Matrix => {
  const row = (r: Matrix[0]): Matrix[0] => [r[0] * b[0][0] + r[1] * b[1][0], r[0] * b[0][1] + r[1] * b[1][1], r[0] * b[0][2] + r[1] * b[1][2] + r[2]];
  return [row(a[0]), row(a[1])];
};
const same: Matrix = [
  [1, 0, 0],
  [0, 1, 0],
];

const LEAVES = ['RECTANGLE', 'ELLIPSE', 'TEXT', 'VECTOR'];

export class FakeNode {
  id = `9:${++counter}`;
  name: string;
  type: string;
  parent: FakeNode | null = null;
  removed = false;
  locked = false;
  visible = true;
  opacity = 1;
  blendMode = 'PASS_THROUGH';
  layoutMode = 'NONE';
  layoutPositioning = 'AUTO';
  selection: FakeNode[] = [];
  fontSize = 12;
  fontName: unknown = { family: 'Inter', style: 'Regular' };
  hasMissingFont = false;
  /** How the layer looks. A test changes this to say the design was edited. */
  look = 'first';
  exports: unknown[] = [];
  kids: FakeNode[] = [];
  private w = 100;
  private h = 100;
  private t: Matrix = same;
  private text = '';
  private paints: ReadonlyArray<Paint> = [];
  private data: Record<string, string> = {};
  /** Handlers set many plain properties (constraints, clipsContent and so on). Accept them all. */
  [key: string]: unknown;

  constructor(type: string, name?: string) {
    this.type = type;
    this.name = name || type;
    // Only layers that can hold others have a list of children, as in Figma.
    if (LEAVES.indexOf(type) === -1) Object.defineProperty(this, 'children', { get: () => this.kids.slice(), enumerable: true, configurable: true });
    if (type !== 'GROUP') {
      Object.defineProperty(this, 'fills', {
        get: () => this.paints,
        set: (v: ReadonlyArray<Paint>) => {
          if (this.stuck) throw new Error('cannot override');
          this.paints = v;
        },
        enumerable: true,
      });
    }
  }

  get x(): number {
    return this.t[0][2];
  }
  set x(v: number) {
    this.t = [[this.t[0][0], this.t[0][1], v], this.t[1]];
  }
  get y(): number {
    return this.t[1][2];
  }
  set y(v: number) {
    this.t = [this.t[0], [this.t[1][0], this.t[1][1], v]];
  }
  /** A row that hugs its items, as wide and tall as they are with the padding. */
  private hugs(): boolean {
    return this.layoutMode === 'HORIZONTAL' && this.primaryAxisSizingMode === 'AUTO' && this.counterAxisSizingMode === 'AUTO' && this.kids.length > 0;
  }
  private pad(a: string, b: string): number {
    return (Number(this[a]) || 0) + (Number(this[b]) || 0);
  }
  get width(): number {
    return this.hugs() ? this.pad('paddingLeft', 'paddingRight') + this.kids.reduce((sum, k) => sum + k.width, 0) + (Number(this.itemSpacing) || 0) * (this.kids.length - 1) : this.w;
  }
  get height(): number {
    return this.hugs() ? this.pad('paddingTop', 'paddingBottom') + Math.max(...this.kids.map((k) => k.height)) : this.h;
  }
  get relativeTransform(): Matrix {
    return this.t;
  }
  set relativeTransform(m: Matrix) {
    this.t = [m[0].slice() as Matrix[0], m[1].slice() as Matrix[1]];
  }
  /** Groups do not move their children, as in Figma. */
  get absoluteTransform(): Matrix {
    let m = this.t;
    for (let p = this.parent; p && p.type !== 'PAGE'; p = p.parent) if (p.type !== 'GROUP') m = mul(p.t, m);
    return m;
  }
  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } {
    const m = this.absoluteTransform;
    const xs = [0, m[0][0] * this.width, m[0][1] * this.height, m[0][0] * this.width + m[0][1] * this.height];
    const ys = [0, m[1][0] * this.width, m[1][1] * this.height, m[1][0] * this.width + m[1][1] * this.height];
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x: x + m[0][2], y: y + m[1][2], width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  get characters(): string {
    return this.text;
  }
  set characters(v: string) {
    this.text = v;
    this.flow();
  }
  /** Text is one line at its own width, or wrapped at the width it was given. */
  private sizing = 'WIDTH_AND_HEIGHT';
  get textAutoResize(): string {
    return this.sizing;
  }
  set textAutoResize(v: string) {
    this.sizing = v;
    this.flow();
  }
  private flow(): void {
    const long = this.text.length * this.fontSize * 0.55;
    if (this.sizing === 'WIDTH_AND_HEIGHT') this.w = long;
    this.h = this.fontSize * 1.2 * Math.max(1, Math.ceil(long / this.w));
  }
  getRangeAllFontNames(): unknown[] {
    return [this.fontName];
  }

  resize(w: number, h: number): void {
    if (!(w > 0 && h > 0)) throw new Error('Size must be positive');
    this.w = w;
    this.h = h;
    if (this.type === 'TEXT' && this.sizing === 'HEIGHT') this.flow();
  }
  rescale(scale: number): void {
    this.w *= scale;
    this.h *= scale;
  }

  private inInstance(): boolean {
    for (let p: FakeNode | null = this; p && p.type !== 'PAGE'; p = p.parent) if (p.type === 'INSTANCE') return true;
    return false;
  }
  private detach(): void {
    if (this.parent) this.parent.kids = this.parent.kids.filter((c) => c !== this);
    this.parent = null;
  }
  /** Builds a tree in a test, where an instance may be filled. */
  adopt(child: FakeNode): void {
    child.detach();
    this.kids.push(child);
    child.parent = this;
  }
  appendChild(child: FakeNode): void {
    this.insertChild(this.kids.length, child);
  }
  insertChild(index: number, child: FakeNode): void {
    if (this.inInstance()) throw new Error('Cannot move node. New parent is an instance or is inside of an instance');
    child.detach();
    this.kids.splice(Math.min(Math.max(0, index), this.kids.length), 0, child);
    child.parent = this;
  }
  remove(): void {
    if (this.parent && this.parent.inInstance()) throw new Error('Cannot remove a layer of an instance');
    this.removed = true;
    this.detach();
  }
  clone(): FakeNode {
    const copy = new FakeNode(this.type, this.name);
    // Everything but its identity and its place in the file, plugin data included.
    for (const key of Object.keys(this)) if (['id', 'kids', 'parent', 'children', 'fills'].indexOf(key) === -1) copy[key] = this[key];
    copy.data = { ...this.data };
    for (const c of this.kids) copy.adopt(c.clone());
    page.kids.push(copy);
    copy.parent = page;
    return copy;
  }

  getPluginData(key: string): string {
    return this.data[key] || '';
  }
  setPluginData(key: string, value: string): void {
    this.data[key] = value;
  }
  descendants(): FakeNode[] {
    const out: FakeNode[] = [];
    for (const c of this.kids) out.push(c, ...c.descendants());
    return out;
  }
  findOne(test: (n: FakeNode) => boolean): FakeNode | null {
    return this.descendants().filter(test)[0] || null;
  }

  /** Stands in for a picture: its bytes depend on the size, the scale and the look. */
  async exportAsync(settings: { constraint?: { value: number } }): Promise<Uint8Array> {
    this.exports.push(settings);
    if (this.look === 'empty') throw new Error('Failed to export node');
    const text = `${this.w}x${this.h}@${settings.constraint ? settings.constraint.value : 1}/${this.look}`;
    return new Uint8Array(text.split('').map((c) => c.charCodeAt(0)));
  }
}

export interface Fake {
  page: FakeNode;
  /** How many times a handler closed an undo step. */
  undoSteps: number;
  /** A new layer on the page, or inside `parent`. */
  add(type: string, name: string, x: number, y: number, w: number, h: number, parent?: FakeNode): FakeNode;
  select(...nodes: FakeNode[]): void;
  /** Events the sandbox pushed to the panel, by name. */
  events: string[];
}

export const imageFill = (hash = 'image-8') => ({ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' });

/** Install a fresh fake as the global `figma` and return the handles a test needs. */
export function installFakeFigma(): Fake {
  page = new FakeNode('PAGE', 'Page 1');
  const own = page;
  const images: Record<string, Uint8Array> = {};
  let made = 0;
  const make = (type: string) => () => {
    const node = new FakeNode(type);
    own.appendChild(node);
    return node;
  };
  const fake: Fake = {
    page: own,
    undoSteps: 0,
    events: [],
    add(type, name, x, y, w, h, parent) {
      const node = new FakeNode(type, name);
      node.resize(w, h);
      (parent || own).adopt(node);
      node.x = x;
      node.y = y;
      return node;
    },
    select(...nodes) {
      own.selection = nodes;
    },
  };
  (globalThis as unknown as { figma: unknown }).figma = {
    mixed: Symbol('mixed'),
    editorType: 'figma',
    currentPage: own,
    viewport: { center: { x: 500, y: 400 }, bounds: { x: 0, y: 0, width: 1000, height: 800 }, scrollAndZoomIntoView: () => undefined },
    createFrame: make('FRAME'),
    createRectangle: make('RECTANGLE'),
    createEllipse: make('ELLIPSE'),
    createVector: make('VECTOR'),
    createText: make('TEXT'),
    group(nodes: FakeNode[], parent: FakeNode, index: number): FakeNode {
      const g = new FakeNode('GROUP');
      const first = nodes[0];
      g.resize(first.width, first.height);
      g.x = first.x;
      g.y = first.y;
      parent.insertChild(index, g);
      for (const n of nodes) g.appendChild(n);
      return g;
    },
    createImage(bytes: Uint8Array): { hash: string } {
      if (bytes.length === 0) throw new Error('Image is empty');
      const hash = `made-${++made}`;
      images[hash] = bytes;
      return { hash };
    },
    getImageByHash: (hash: string) => ({ hash, getBytesAsync: async () => images[hash] || new Uint8Array([7, 7]), getSizeAsync: async () => ({ width: 3000, height: 2000 }) }),
    loadFontAsync: async () => undefined,
    getNodeByIdAsync: async (id: string) => own.descendants().filter((n) => n.id === id)[0] || null,
    commitUndo: () => void fake.undoSteps++,
    ui: { postMessage: (msg: { event?: string }) => void fake.events.push(String(msg.event)) },
  };
  return fake;
}
