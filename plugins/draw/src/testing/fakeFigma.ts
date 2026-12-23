// A small stand-in for the Figma plugin API, just enough to run this suite's sandbox handlers in tests.
// It models the parts the handlers lean on: the layer tree, transforms, plugin data, groups that vanish when emptied,
// and selection events. It does not draw anything, so what a result looks like still has to be checked in Figma.

type Matrix = [[number, number, number], [number, number, number]];
type Listener = () => void;

let counter = 0;

export class FakeNode {
  id: string;
  name: string;
  type: string;
  parent: FakeNode | null = null;
  children: FakeNode[] = [];
  removed = false;
  fills: unknown = [];
  strokes: unknown = [];
  selection: FakeNode[] = [];
  backgrounds: unknown[] = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
  layoutMode = 'NONE';
  layoutPositioning = 'AUTO';
  hasMissingFont = false;
  fontName: unknown = { family: 'Inter', style: 'Regular' };
  fontSize = 12;
  vectorNetwork: unknown = null;
  private w = 100;
  private h = 100;
  private t: Matrix = [
    [1, 0, 0],
    [0, 1, 0],
  ];
  private text = '';
  private data: Record<string, string> = {};
  // Handlers set many plain properties (strokeWeight, arcData, clipsContent and so on). Accept them all.
  [key: string]: unknown;

  constructor(type: string, name?: string) {
    this.id = `9:${++counter}`;
    this.type = type;
    this.name = name || type;
  }

  /** A group has no box of its own: it is as large as what it holds. */
  private box(): { x: number; y: number; w: number; h: number } {
    if (this.type !== 'GROUP' || this.children.length === 0) return { x: this.t[0][2], y: this.t[1][2], w: this.w, h: this.h };
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const c of this.children) {
      x0 = Math.min(x0, c.x);
      y0 = Math.min(y0, c.y);
      x1 = Math.max(x1, c.x + c.width);
      y1 = Math.max(y1, c.y + c.height);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  get x(): number {
    return this.box().x;
  }
  set x(v: number) {
    if (this.type === 'GROUP') {
      const dx = v - this.x;
      for (const c of this.children) c.x += dx;
    } else {
      this.t = [[this.t[0][0], this.t[0][1], v], this.t[1]];
    }
  }
  get y(): number {
    return this.box().y;
  }
  set y(v: number) {
    if (this.type === 'GROUP') {
      const dy = v - this.y;
      for (const c of this.children) c.y += dy;
    } else {
      this.t = [this.t[0], [this.t[1][0], this.t[1][1], v]];
    }
  }
  get width(): number {
    return this.box().w;
  }
  get height(): number {
    return this.box().h;
  }
  get relativeTransform(): Matrix {
    return [this.t[0].slice() as Matrix[0], this.t[1].slice() as Matrix[1]];
  }
  set relativeTransform(m: Matrix) {
    this.t = [m[0].slice() as Matrix[0], m[1].slice() as Matrix[1]];
  }

  /** Where the layer sits on the page. Groups do not shift their children, as in Figma. */
  private pageOrigin(): { x: number; y: number } {
    let x = this.t[0][2];
    let y = this.t[1][2];
    for (let p = this.parent; p && p.type !== 'PAGE'; p = p.parent) {
      if (p.type === 'GROUP') continue;
      x += p.t[0][2];
      y += p.t[1][2];
    }
    return { x, y };
  }
  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } {
    const o = this.type === 'GROUP' ? { x: this.x, y: this.y } : this.pageOrigin();
    return { x: o.x, y: o.y, width: this.width, height: this.height };
  }
  get absoluteTransform(): Matrix {
    const o = this.pageOrigin();
    return [
      [this.t[0][0], this.t[0][1], o.x],
      [this.t[1][0], this.t[1][1], o.y],
    ];
  }

  get characters(): string {
    return this.text;
  }
  set characters(v: string) {
    this.text = v;
    this.w = v.length * this.fontSize * 0.55;
    this.h = this.fontSize * 1.2;
  }
  getRangeAllFontNames(): unknown[] {
    return [this.fontName];
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  private detach(): void {
    const old = this.parent;
    if (!old) return;
    old.children = old.children.filter((c) => c !== this);
    this.parent = null;
    // An emptied group removes itself.
    if (old.type === 'GROUP' && old.children.length === 0) old.remove();
  }
  appendChild(child: FakeNode): void {
    this.insertChild(this.children.length, child);
  }
  insertChild(index: number, child: FakeNode): void {
    const before = this.children.indexOf(child);
    child.detach();
    const at = before !== -1 && before < index ? index - 1 : index;
    this.children.splice(Math.min(Math.max(0, at), this.children.length), 0, child);
    child.parent = this;
  }
  remove(): void {
    if (this.removed) return;
    this.removed = true;
    for (const c of this.children.slice()) c.remove();
    this.detach();
  }

  clone(): FakeNode {
    const copy = new FakeNode(this.type, this.name);
    copy.w = this.w;
    copy.h = this.h;
    copy.relativeTransform = this.t;
    copy.fills = this.fills;
    copy.strokes = this.strokes;
    copy.data = { ...this.data };
    for (const c of this.children) {
      const kid = c.clone();
      kid.detach();
      copy.children.push(kid);
      kid.parent = copy;
    }
    page.appendChild(copy);
    return copy;
  }

  getPluginData(key: string): string {
    return this.data[key] || '';
  }
  setPluginData(key: string, value: string): void {
    this.data[key] = value;
  }

  /** Every layer below this one, depth first. */
  descendants(): FakeNode[] {
    const out: FakeNode[] = [];
    for (const c of this.children) {
      out.push(c);
      for (const d of c.descendants()) out.push(d);
    }
    return out;
  }
  findAllWithCriteria(criteria: { types?: string[]; pluginData?: { keys?: string[] } }): FakeNode[] {
    return this.descendants().filter((n) => {
      if (criteria.types && criteria.types.indexOf(n.type) === -1) return false;
      const keys = criteria.pluginData && criteria.pluginData.keys;
      return !keys || keys.some((k) => n.getPluginData(k) !== '');
    });
  }

  async setVectorNetworkAsync(network: unknown): Promise<void> {
    this.vectorNetwork = network;
  }
}

let page = new FakeNode('PAGE', 'Page 1');
const listeners: Record<string, Listener[]> = {};

export interface Fake {
  page: FakeNode;
  /** How many times a handler closed an undo step. */
  undoSteps: number;
  /** A new layer on the page, or inside `parent`. */
  add(type: string, name: string, x: number, y: number, w: number, h: number, parent?: FakeNode): FakeNode;
  /** Change the selection the way a click does: listeners hear about it. */
  select(nodes: FakeNode[]): void;
}

/** Install a fresh fake as the global `figma` and return the handles a test needs. */
export function installFakeFigma(): Fake {
  page = new FakeNode('PAGE', 'Page 1');
  for (const key of Object.keys(listeners)) delete listeners[key];
  const make = (type: string) => () => {
    const node = new FakeNode(type);
    page.appendChild(node);
    return node;
  };
  const fake: Fake = {
    page,
    undoSteps: 0,
    add(type, name, x, y, w, h, parent) {
      const node = new FakeNode(type, name);
      node.resize(w, h);
      (parent || page).appendChild(node);
      node.x = x;
      node.y = y;
      return node;
    },
    select(nodes) {
      page.selection = nodes;
      for (const fn of listeners.selectionchange || []) fn();
    },
  };
  const api = {
    mixed: Symbol('mixed'),
    command: '',
    editorType: 'figma',
    root: { name: 'Test file' },
    currentPage: page,
    viewport: { scrollAndZoomIntoView: () => undefined },
    createFrame: make('FRAME'),
    createRectangle: make('RECTANGLE'),
    createEllipse: make('ELLIPSE'),
    createLine: make('LINE'),
    createVector: make('VECTOR'),
    createText: make('TEXT'),
    /** One vector per drawable element, inside a frame the size of the SVG. */
    createNodeFromSvg(svg: string): FakeNode {
      if (svg.slice(0, 4) !== '<svg') throw new Error('Not an SVG');
      const frame = make('FRAME')();
      const size = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(svg);
      if (size) frame.resize(parseFloat(size[1]), parseFloat(size[2]));
      for (const el of svg.match(/<(path|circle|rect|line|polygon)\b[^>]*>/g) || []) {
        const child = new FakeNode('VECTOR', 'Vector');
        child.source = el;
        frame.appendChild(child);
      }
      return frame;
    },
    group(nodes: FakeNode[], parent: FakeNode, index?: number): FakeNode {
      const g = new FakeNode('GROUP', 'Group');
      parent.insertChild(index === undefined ? parent.children.length : index, g);
      // As in Figma, grouped layers keep the stacking order they had, whatever order they are listed in.
      const order = parent.descendants();
      for (const n of nodes.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b))) g.appendChild(n);
      return g;
    },
    createImage(bytes: Uint8Array): { hash: string } {
      if (bytes.length === 0) throw new Error('Empty image');
      return { hash: `image-${bytes.length}` };
    },
    loadFontAsync: async () => undefined,
    getNodeByIdAsync: async (id: string) => page.descendants().filter((n) => n.id === id)[0] || null,
    on(event: string, fn: Listener): void {
      (listeners[event] = listeners[event] || []).push(fn);
    },
    commitUndo(): void {
      fake.undoSteps++;
    },
    notify: () => undefined,
  };
  (globalThis as unknown as { figma: unknown }).figma = api;
  return fake;
}
