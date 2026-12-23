// A small stand-in for the Figma plugin API, just enough to run this suite's sandbox handlers in tests: the layer
// tree, plugin data, components with their instances, variables with modes, annotations and groups that vanish when
// emptied. It lays nothing out and draws nothing, so how a result looks still has to be checked in Figma.

type Rgb = { r: number; g: number; b: number };
type Definition = { type: string; defaultValue: unknown; variantOptions?: string[]; preferredValues?: unknown[] };

let counter = 0;
const MIXED = Symbol('mixed');
const GEOMETRY = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'RECTANGLE', 'ELLIPSE', 'TEXT', 'VECTOR', 'LINE'];
const FRAMES = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'];

export class FakeNode {
  id: string;
  name: string;
  type: string;
  parent: FakeNode | null = null;
  children: FakeNode[] = [];
  removed = false;
  visible = true;
  opacity = 1;
  rotation = 0;
  blendMode = 'NORMAL';
  selection: FakeNode[] = [];
  /** Layers the plugin cannot write to throw, as Figma does. */
  locked = false;
  private px = 0;
  private py = 0;
  private w = 100;
  private h = 100;
  private words = '';
  private data: Record<string, string> = {};
  /** Component this instance was made from. */
  main: FakeNode | null = null;
  /** The layer of the main component that this layer of an instance shows. */
  private source: FakeNode | null = null;
  values: Record<string, { type: string; value: unknown }> = {};
  modes: Record<string, string> = {};
  // Handlers set many plain properties. Accept them all.
  [key: string]: unknown;

  constructor(type: string, name?: string) {
    this.id = `9:${++counter}`;
    this.type = type;
    this.name = name || type;
    if (GEOMETRY.indexOf(type) !== -1) Object.assign(this, { fills: [], strokes: [], strokeWeight: 1, strokeAlign: 'INSIDE', effects: [], annotations: [], exportSettings: [], boundVariables: {}, componentPropertyReferences: null, reactions: [], layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' });
    if (type === 'GROUP') Object.assign(this, { effects: [], exportSettings: [], annotations: [] });
    if (type === 'SECTION') Object.assign(this, { fills: [] });
    if (FRAMES.indexOf(type) !== -1) Object.assign(this, { layoutMode: 'NONE', layoutWrap: 'NO_WRAP', itemSpacing: 0, counterAxisSpacing: 0, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN', clipsContent: true, dashPattern: [], cornerRadius: 0 });
    if (type === 'ELLIPSE') this.arcData = { startingAngle: 0, endingAngle: Math.PI * 2, innerRadius: 0 };
    if (type === 'COMPONENT' || type === 'COMPONENT_SET') Object.assign(this, { componentPropertyDefinitions: {}, description: '', remote: false });
    if (type === 'INSTANCE') this.isExposedInstance = false;
    if (type === 'TEXT')
      Object.assign(this, { fontName: { family: 'Inter', style: 'Regular' }, fontSize: 12, fontWeight: 400, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PERCENT', value: 0 }, textCase: 'ORIGINAL', textDecoration: 'NONE', textStyleId: '', textAutoResize: 'WIDTH_AND_HEIGHT', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', textTruncation: 'DISABLED', maxLines: null, hyperlink: null });
  }

  private holds(): FakeNode[] {
    return this.type === 'GROUP' ? this.children : [];
  }
  get x(): number {
    const kids = this.holds();
    return kids.length > 0 ? Math.min(...kids.map((c) => c.x)) : this.px;
  }
  set x(v: number) {
    const d = v - this.x;
    this.px = v;
    for (const c of this.holds()) c.x += d;
  }
  get y(): number {
    const kids = this.holds();
    return kids.length > 0 ? Math.min(...kids.map((c) => c.y)) : this.py;
  }
  set y(v: number) {
    const d = v - this.y;
    this.py = v;
    for (const c of this.holds()) c.y += d;
  }
  get width(): number {
    const kids = this.holds();
    return kids.length > 0 ? Math.max(...kids.map((c) => c.x + c.width)) - this.x : this.w;
  }
  get height(): number {
    const kids = this.holds();
    return kids.length > 0 ? Math.max(...kids.map((c) => c.y + c.height)) - this.y : this.h;
  }
  resize(w: number, h: number): void {
    if (w < 0.01 || h < 0.01) throw new Error('Width and height must be at least 0.01');
    this.w = w;
    this.h = h;
  }
  resizeWithoutConstraints(w: number, h: number): void {
    this.resize(w, h);
  }

  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } | null {
    let x = this.x;
    let y = this.y;
    for (let p = this.parent; p && p.type !== 'PAGE'; p = p.parent) {
      if (p.type === 'GROUP') continue;
      x += p.x;
      y += p.y;
    }
    return { x, y, width: this.width, height: this.height };
  }
  get absoluteRenderBounds(): { x: number; y: number; width: number; height: number } | null {
    return this.visible ? this.absoluteBoundingBox : null;
  }
  get absoluteTransform(): number[][] {
    const box = this.absoluteBoundingBox as { x: number; y: number };
    return [
      [1, 0, box.x],
      [0, 1, box.y],
    ];
  }

  get characters(): string {
    return this.words;
  }
  set characters(v: string) {
    this.words = v;
    this.w = Math.max(1, v.length * (this.fontSize as number) * 0.55);
    this.h = (this.fontSize as number) * 1.2;
  }
  getRangeAllFontNames(): unknown[] {
    return [this.fontName];
  }
  getStyledTextSegments(): unknown[] {
    return (this.segments as unknown[]) || [];
  }
  getRangeFontName(): unknown {
    return (this.first as Record<string, unknown>).fontName;
  }
  getRangeFontSize(): unknown {
    return (this.first as Record<string, unknown>).fontSize;
  }
  getRangeFills(): unknown {
    return (this.first as Record<string, unknown>).fills;
  }
  getRangeFillStyleId(): string {
    return '';
  }

  private detach(): void {
    const old = this.parent;
    if (!old) return;
    old.children = old.children.filter((c) => c !== this);
    this.parent = null;
    if (old.type === 'GROUP' && old.children.length === 0) old.remove();
  }
  appendChild(child: FakeNode): void {
    this.insertChild(this.children.length, child);
  }
  insertChild(index: number, child: FakeNode): void {
    if (this.type === 'INSTANCE') throw new Error('Cannot move node. New parent is an instance or is inside of an instance');
    const before = this.children.indexOf(child);
    child.detach();
    this.children.splice(Math.max(0, before !== -1 && before < index ? index - 1 : index), 0, child);
    child.parent = this;
  }
  remove(): void {
    if (this.removed) return;
    this.removed = true;
    for (const c of this.children.slice()) c.remove();
    this.detach();
  }

  copyAs(type: string): FakeNode {
    const copy = new FakeNode(type, this.name);
    const { id, parent, children, data, main, source, ...rest } = this as Record<string, unknown>;
    void id, parent, children, data, main, source;
    Object.assign(copy, rest, { type, data: { ...this.data }, values: { ...this.values }, modes: { ...this.modes } });
    copy.children = this.children.map((c) => {
      const kid = c.copyAs(c.type);
      kid.main = c.main;
      kid.parent = copy;
      return kid;
    });
    return copy;
  }
  /** In Figma an instance and its layers answer with the plugin data of the main component until they have their own. */
  private shows(source: FakeNode, path = this.id): void {
    this.source = source;
    this.data = {};
    this.children.forEach((kid, i) => {
      const from = source.children[i];
      kid.id = `I${path};${from.id.replace(/^I/, '')}`;
      kid.shows(from, path);
    });
  }
  clone(): FakeNode {
    const copy = this.copyAs(this.type);
    copy.main = this.main;
    if (this.source) copy.shows(this.source);
    // Figma puts a clone beside the original, except when that is in an instance.
    page.appendChild(copy);
    return copy;
  }

  // Components
  get variantProperties(): Record<string, string> | null {
    if (!this.parent || this.parent.type !== 'COMPONENT_SET') return null;
    const out: Record<string, string> = {};
    for (const part of this.name.split(', ')) out[part.split('=')[0]] = part.split('=')[1];
    return out;
  }
  get defaultVariant(): FakeNode {
    return this.children[0];
  }
  createInstance(): FakeNode {
    const copy = this.copyAs('INSTANCE');
    copy.main = this;
    copy.isExposedInstance = false;
    copy.shows(this);
    copy.values = {};
    const owner = this.parent && this.parent.type === 'COMPONENT_SET' ? this.parent : this;
    const defs = (owner.componentPropertyDefinitions || {}) as Record<string, Definition>;
    for (const key of Object.keys(defs)) copy.values[key] = { type: defs[key].type, value: defs[key].type === 'VARIANT' ? (this.variantProperties || {})[key] : defs[key].defaultValue };
    page.appendChild(copy);
    return copy;
  }
  async getMainComponentAsync(): Promise<FakeNode | null> {
    return this.main;
  }
  get componentProperties(): Record<string, { type: string; value: unknown }> {
    return this.values;
  }
  get exposedInstances(): FakeNode[] {
    return this.descendants().filter((n) => n.type === 'INSTANCE' && n.isExposedInstance === true);
  }
  setProperties(next: Record<string, unknown>): void {
    for (const key of Object.keys(next)) {
      if (!this.values[key]) throw new Error(`Could not find a component property with name: '${key}'`);
      this.values[key] = { type: this.values[key].type, value: next[key] };
    }
  }

  // Variables
  get resolvedVariableModes(): Record<string, string> {
    return { ...(this.parent ? this.parent.resolvedVariableModes : {}), ...this.modes };
  }
  setExplicitVariableModeForCollection(collection: { id: string }, mode: string): void {
    this.modes[collection.id] = mode;
  }

  getPluginData(key: string): string {
    if (this.data[key] !== undefined) return this.data[key];
    return this.source ? this.source.getPluginData(key) : '';
  }
  getPluginDataKeys(): string[] {
    return Object.keys(this.data).filter((k) => this.data[k] !== '');
  }
  setPluginData(key: string, value: string): void {
    if (this.locked) throw new Error('Cannot write to this node');
    this.data[key] = value;
  }

  descendants(): FakeNode[] {
    const out: FakeNode[] = [];
    for (const c of this.children) out.push(c, ...c.descendants());
    return out;
  }
  findAll(test: (node: FakeNode) => boolean): FakeNode[] {
    return this.descendants().filter(test);
  }
  findAllWithCriteria(criteria: { types?: string[]; pluginData?: { keys?: string[] } }): FakeNode[] {
    return this.descendants().filter((n) => {
      if (criteria.types && criteria.types.indexOf(n.type) === -1) return false;
      const keys = criteria.pluginData && criteria.pluginData.keys;
      return !keys || keys.some((k) => n.getPluginData(k) !== '');
    });
  }

  /** Stands in for a file: one byte per letter of the name. A hidden layer gives one empty pixel, as a real file did. */
  async exportAsync(settings: { format: string }): Promise<Uint8Array | string> {
    if (!this.visible) return new Uint8Array(1);
    this.exported = settings;
    return settings.format === 'SVG_STRING' ? `<svg width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h8v8z" fill="black"/></svg>` : new Uint8Array(this.name.length);
  }
}

let page = new FakeNode('PAGE', 'Page 1');

export interface Fake {
  page: FakeNode;
  /** How many times a handler closed an undo step. */
  undoSteps: number;
  /** Events the sandbox pushed to the panel, by name. */
  events: string[];
  /** Fonts that cannot be loaded, by "Family Style". */
  missingFonts: string[];
  categories: Array<{ id: string; label: string; color: string }>;
  /** A new layer on the page, or inside `parent`. */
  add(type: string, name: string, x: number, y: number, w: number, h: number, parent?: FakeNode): FakeNode;
  text(characters: string, x: number, y: number, parent?: FakeNode): FakeNode;
  /** A colour variable, one value per mode. */
  variable(name: string, collection: string, modes: Record<string, Rgb>): string;
}

export const solid = (r: number, g: number, b: number, variable?: string) => ({ type: 'SOLID', color: { r, g, b }, ...(variable ? { boundVariables: { color: { type: 'VARIABLE_ALIAS', id: variable } } } : {}) });

/** Install a fresh fake as the global `figma` and return the handles a test needs. */
export function installFakeFigma(): Fake {
  page = new FakeNode('PAGE', 'Page 1');
  page.loadAsync = async () => undefined;
  const variables: Record<string, unknown> = {};
  const collections: Record<string, { id: string; name: string; defaultModeId: string; modes: Array<{ modeId: string; name: string }> }> = {};
  const make = (type: string) => () => {
    const node = new FakeNode(type);
    page.appendChild(node);
    return node;
  };
  const fake: Fake = {
    page,
    undoSteps: 0,
    events: [],
    missingFonts: [],
    categories: [{ id: 'cat-dev', label: 'Development', color: 'blue' }],
    add(type, name, x, y, w, h, parent) {
      const node = new FakeNode(type, name);
      node.resize(w, h);
      (parent || page).appendChild(node);
      node.x = x;
      node.y = y;
      return node;
    },
    text(characters, x, y, parent) {
      const node = new FakeNode('TEXT', characters);
      node.characters = characters;
      (parent || page).appendChild(node);
      node.x = x;
      node.y = y;
      return node;
    },
    variable(name, collection, modes) {
      const id = `v:${name}`;
      const collectionId = `c:${collection}`;
      if (!collections[collectionId]) collections[collectionId] = { id: collectionId, name: collection, defaultModeId: `${collectionId}:0`, modes: Object.keys(modes).map((mode, i) => ({ modeId: `${collectionId}:${i}`, name: mode })) };
      const valuesByMode: Record<string, unknown> = {};
      Object.keys(modes).forEach((mode, i) => (valuesByMode[`${collectionId}:${i}`] = modes[mode]));
      variables[id] = { id, name, resolvedType: 'COLOR', variableCollectionId: collectionId, valuesByMode };
      return id;
    },
  };
  const api = {
    mixed: MIXED,
    command: '',
    editorType: 'figma',
    root: { name: 'Test file' },
    currentPage: page,
    viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView: () => undefined },
    createFrame: make('FRAME'),
    createRectangle: make('RECTANGLE'),
    createEllipse: make('ELLIPSE'),
    createText: make('TEXT'),
    group(nodes: FakeNode[], parent: FakeNode): FakeNode {
      if (nodes.length === 0) throw new Error('First argument must be an array of at least one node');
      // Figma keeps grouped layers where they are on the page when they change parents.
      const origin = parent.type === 'PAGE' ? { x: 0, y: 0 } : (parent.absoluteBoundingBox as { x: number; y: number });
      const places = nodes.map((n) => n.absoluteBoundingBox as { x: number; y: number });
      const g = new FakeNode('GROUP', 'Group');
      parent.appendChild(g);
      nodes.forEach((n, i) => {
        g.appendChild(n);
        n.x = places[i].x - origin.x;
        n.y = places[i].y - origin.y;
      });
      return g;
    },
    loadFontAsync: async (font: { family: string; style: string }) => {
      if (fake.missingFonts.indexOf(`${font.family} ${font.style}`) !== -1) throw new Error('The font could not be loaded');
    },
    getNodeByIdAsync: async (id: string) => page.descendants().filter((n) => n.id === id)[0] || null,
    getStyleByIdAsync: async () => null,
    getImageByHash: (hash: string) => (hash === 'gone' ? null : { hash, getBytesAsync: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), getSizeAsync: async () => ({ width: 64, height: 48 }) }),
    variables: {
      getVariableByIdAsync: async (id: string) => variables[id] || null,
      getVariableCollectionByIdAsync: async (id: string) => collections[id] || null,
    },
    annotations: {
      // Figma hands out lists that cannot be added to.
      getAnnotationCategoriesAsync: async () => Object.freeze(fake.categories.slice()),
      addAnnotationCategoryAsync: async (input: { label: string; color: string }) => {
        const category = { id: `cat-${fake.categories.length}`, ...input };
        fake.categories.push(category);
        return category;
      },
    },
    on: () => undefined,
    commitUndo(): void {
      fake.undoSteps++;
    },
    notify: () => undefined,
    ui: { postMessage: (msg: { event?: string }) => void fake.events.push(String(msg.event)), resize: () => undefined },
  };
  (globalThis as unknown as { figma: unknown }).figma = api;
  return fake;
}
