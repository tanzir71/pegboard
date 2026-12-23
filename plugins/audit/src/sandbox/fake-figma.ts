// A small stand-in for the Figma document, for tests only. Nothing in the plugin imports it.
// It models what the audits rely on: the layer tree with positions, plugin data, paints, text with styled runs,
// variables with modes and links, and one counter for undo steps. It does no layout: a stack keeps the size it was given.

type Bag = Record<string, unknown>;
const MIXED = Symbol('mixed');

export interface Run {
  characters: string;
  fills?: unknown[];
  fontSize?: number;
  fontWeight?: number;
  textStyleId?: string;
}

export class FakeNode {
  [key: string]: unknown;
  id: string;
  type: string;
  name: string;
  parent: FakeNode | null = null;
  children?: FakeNode[];
  visible = true;
  removed = false;
  x = 0;
  y = 0;
  width = 100;
  height = 100;
  data: Record<string, string> = {};
  /** Refuses plugin data and annotations, like some layers inside instances. */
  sealed = false;
  readonly doc: FakeDoc;

  constructor(doc: FakeDoc, type: string, name: string, props: Bag = {}, kids: FakeNode[] | null = null) {
    this.doc = doc;
    this.id = `${++doc.seq}:1`;
    this.type = type;
    this.name = name;
    if (kids) {
      this.children = [];
      for (const kid of kids) this.appendChild(kid);
    }
    Object.assign(this, props);
    doc.nodes.set(this.id, this);
  }
  appendChild(kid: FakeNode): void {
    if (kid.parent && kid.parent.children) kid.parent.children = kid.parent.children.filter((c) => c !== kid);
    kid.parent = this;
    (this.children as FakeNode[]).push(kid);
  }
  remove(): void {
    if (this.parent && this.parent.children) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
    this.removed = true;
  }
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }
  resizeWithoutConstraints(width: number, height: number): void {
    this.resize(width, height);
  }
  getPluginData(key: string): string {
    return this.data[key] || '';
  }
  setPluginData(key: string, value: string): void {
    if (this.sealed) throw new Error('in setPluginData: cannot override in an instance');
    if (value === '') delete this.data[key];
    else this.data[key] = value;
  }
  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } {
    let x = 0;
    let y = 0;
    for (let n: FakeNode | null = this; n && n.type !== 'PAGE'; n = n.parent) {
      x += n.x;
      y += n.y;
    }
    return { x, y, width: this.width, height: this.height };
  }
  get absoluteTransform(): number[][] {
    const box = this.absoluteBoundingBox;
    return [[1, 0, box.x], [0, 1, box.y]];
  }
  setBoundVariable(field: string, variable: { id: string }): void {
    this.boundVariables = { ...((this.boundVariables as Bag) || {}), [field]: { type: 'VARIABLE_ALIAS', id: variable.id } };
    const value = this.doc.resolve(variable.id);
    if (typeof value === 'number') this[field] = value;
  }
  setTextStyleIdAsync(id: string): Promise<void> {
    this.textStyleId = id;
    return Promise.resolve();
  }
  getMainComponentAsync(): Promise<FakeNode | null> {
    return Promise.resolve((this.main as FakeNode | undefined) || null);
  }
  exportAsync(): Promise<Uint8Array> {
    this.doc.exports++;
    return Promise.resolve(new Uint8Array([1, 2, 3]));
  }
  /** The runs given when the layer was made, or the whole text as one run. */
  getStyledTextSegments(): Bag[] {
    const runs = (this.runs as Run[] | undefined) || [{ characters: this.characters as string }];
    let at = 0;
    return runs.map((run) => {
      const start = at;
      at += run.characters.length;
      return { fills: this.fills, fontSize: this.fontSize, fontWeight: this.fontWeight, fontName: this.fontName, lineHeight: this.lineHeight, textStyleId: this.textStyleId, fillStyleId: '', ...run, start, end: at };
    });
  }
  getRangeAllFontNames(): unknown[] {
    return [this.fontName];
  }
  setRangeFills(start: number, end: number, fills: unknown[]): void {
    let at = 0;
    for (const run of this.runs as Run[]) {
      if (at >= start && at + run.characters.length <= end) run.fills = fills;
      at += run.characters.length;
    }
  }
}

export interface FakeVariable {
  id: string;
  name: string;
  resolvedType: string;
  variableCollectionId: string;
  scopes: string[];
  remote: boolean;
  valuesByMode: Bag;
  setValueForMode: (mode: string, value: unknown) => void;
}

export const solid = (hex: string, opacity = 1): Bag => ({ type: 'SOLID', visible: true, opacity, color: { r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 } });
export const link = (variable: FakeVariable): Bag => ({ type: 'VARIABLE_ALIAS', id: variable.id });

export class FakeDoc {
  seq = 0;
  undos = 0;
  exports = 0;
  nodes = new Map<string, FakeNode>();
  variables: FakeVariable[] = [];
  collections: Array<{ id: string; name: string; modes: Array<{ modeId: string; name: string }>; defaultModeId: string }> = [];
  paintStyles: Bag[] = [];
  textStyles: Bag[] = [];
  page: FakeNode;

  constructor() {
    this.page = new FakeNode(this, 'PAGE', 'Page 1', { selection: [], backgrounds: [solid('#FFFFFF')] }, []);
  }
  add(...nodes: FakeNode[]): void {
    for (const n of nodes) this.page.appendChild(n);
  }
  select(...nodes: FakeNode[]): void {
    this.page.selection = nodes;
  }

  private shape: Bag = { opacity: 1, rotation: 0, strokes: [], strokeWeight: 1, strokeAlign: 'INSIDE', fillStyleId: '', strokeStyleId: '', effects: [], effectStyleId: '', topLeftRadius: 0, topRightRadius: 0, bottomLeftRadius: 0, bottomRightRadius: 0 };
  frame(name: string, props: Bag = {}, kids: FakeNode[] = [], type = 'FRAME'): FakeNode {
    return new FakeNode(this, type, name, { ...this.shape, fills: [], layoutMode: 'NONE', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0, itemSpacing: 0, counterAxisSpacing: null, layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'MIN', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', annotations: [], componentProperties: {}, overrides: [], clipsContent: false, detachedInfo: null, ...props }, kids);
  }
  box(name: string, props: Bag = {}, type = 'RECTANGLE'): FakeNode {
    return new FakeNode(this, type, name, { ...this.shape, fills: [], ...props });
  }
  text(characters: string, props: Bag = {}): FakeNode {
    return new FakeNode(this, 'TEXT', (props.name as string) || characters, {
      ...this.shape, characters, fills: [solid('#111111')], fontSize: 16, fontWeight: 400, fontName: { family: 'Inter', style: 'Regular' }, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PERCENT', value: 0 },
      textStyleId: '', textAutoResize: 'WIDTH_AND_HEIGHT', hasMissingFont: false, annotations: [], height: 20, ...props,
    });
  }
  collection(name: string, modes: string[] = ['Default']): string {
    const id = `C${this.collections.length + 1}`;
    this.collections.push({ id, name, modes: modes.map((m) => ({ modeId: `${id}/${m}`, name: m })), defaultModeId: `${id}/${modes[0]}` });
    return id;
  }
  /** `values` are in the order of the collection's modes. */
  variable(collection: string, name: string, values: unknown[], props: Partial<FakeVariable> = {}): FakeVariable {
    const home = this.collections.find((c) => c.id === collection) as FakeDoc['collections'][number];
    const v: FakeVariable = {
      id: `V${this.variables.length + 1}`, name, resolvedType: typeof values[0] === 'number' ? 'FLOAT' : 'COLOR', variableCollectionId: collection, scopes: ['ALL_SCOPES'], remote: false, valuesByMode: {},
      setValueForMode(mode, value) {
        v.valuesByMode[mode] = value;
      },
      ...props,
    };
    home.modes.forEach((m, i) => (v.valuesByMode[m.modeId] = values[i]));
    this.variables.push(v);
    return v;
  }
  resolve(id: string): unknown {
    const v = this.variables.find((x) => x.id === id);
    return v ? v.valuesByMode[Object.keys(v.valuesByMode)[0]] : undefined;
  }

  /** What goes into the global `figma`. */
  api(): Bag {
    const make = (type: string) => () => {
      const n = type === 'TEXT' ? this.text('') : type === 'FRAME' ? this.frame('Frame') : this.box('Rectangle', {}, type);
      this.page.appendChild(n);
      return n;
    };
    return {
      mixed: MIXED,
      currentPage: this.page,
      ui: { postMessage: () => undefined },
      viewport: { scrollAndZoomIntoView: () => undefined },
      getNodeByIdAsync: async (id: string) => this.nodes.get(id) || null,
      getStyleByIdAsync: async (id: string) => this.textStyles.concat(this.paintStyles).find((s) => s.id === id) || null,
      loadFontAsync: async () => undefined,
      commitUndo: () => void this.undos++,
      createFrame: make('FRAME'),
      createText: make('TEXT'),
      createRectangle: make('RECTANGLE'),
      createImage: () => ({ hash: 'picture' }),
      annotations: { getAnnotationCategoriesAsync: async () => [{ id: 'cat', label: 'Accessibility' }] },
      getLocalPaintStylesAsync: async () => this.paintStyles,
      getLocalTextStylesAsync: async () => this.textStyles,
      getLocalEffectStylesAsync: async () => [],
      teamLibrary: { getAvailableLibraryVariableCollectionsAsync: async () => [], getVariablesInLibraryCollectionAsync: async () => [] },
      variables: {
        getLocalVariablesAsync: async (type?: string) => this.variables.filter((v) => !v.remote && (!type || v.resolvedType === type)),
        getLocalVariableCollectionsAsync: async () => this.collections,
        getVariableByIdAsync: async (id: string) => this.variables.find((v) => v.id === id) || null,
        getVariableCollectionByIdAsync: async (id: string) => this.collections.find((c) => c.id === id) || null,
        setBoundVariableForPaint: (paint: Bag, _field: string, variable: FakeVariable) => ({ ...paint, color: this.resolve(variable.id), boundVariables: { color: link(variable) } }),
      },
    };
  }
}
export const mixed = MIXED;
