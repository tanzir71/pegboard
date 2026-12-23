// A small stand-in for the Figma plugin API, enough to run this suite's sandbox handlers in tests.
// It models what the handlers lean on: the layer tree over several pages, text styled per character, components with
// instances that inherit until something is overridden, component properties, variants, styles and variables.
// It does not lay anything out or draw, so what a result looks like still has to be checked in Figma.

type Matrix = [[number, number, number], [number, number, number]];
type Data = Record<string, unknown>;

const MIXED = Symbol('mixed');
let counter = 0;

/** What a layer has when nobody set anything. */
const DEFAULTS: Data = {
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: 'PASS_THROUGH',
  isMask: false,
  fills: [],
  strokes: [],
  effects: [],
  strokeWeight: 1,
  strokeAlign: 'INSIDE',
  dashPattern: [],
  cornerRadius: 0,
  cornerSmoothing: 0,
  fillStyleId: '',
  strokeStyleId: '',
  effectStyleId: '',
  exportSettings: [],
  reactions: [],
  guides: [],
  layoutMode: 'NONE',
  layoutPositioning: 'AUTO',
  layoutAlign: 'INHERIT',
  layoutGrow: 0,
  layoutSizingHorizontal: 'FIXED',
  layoutSizingVertical: 'FIXED',
  layoutWrap: 'NO_WRAP',
  primaryAxisAlignItems: 'MIN',
  counterAxisAlignItems: 'MIN',
  minWidth: null,
  maxWidth: null,
  minHeight: null,
  maxHeight: null,
  itemSpacing: 0,
  paddingLeft: 0,
  paddingRight: 0,
  paddingTop: 0,
  paddingBottom: 0,
  clipsContent: true,
  constraints: { horizontal: 'MIN', vertical: 'MIN' },
  detachedInfo: null,
  componentPropertyReferences: null,
  textAutoResize: 'WIDTH_AND_HEIGHT',
  textAlignHorizontal: 'LEFT',
  textAlignVertical: 'TOP',
  textTruncation: 'DISABLED',
  maxLines: null,
  hasMissingFont: false,
  rotation: 0,
};

/** What a layer inside an instance takes from its main component, whatever happens. */
const FIXED_INSIDE = ['constraints', 'layoutPositioning', 'isMask', 'rotation', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight'];

/** What one character of text has. */
const CHAR: Data = {
  fontName: { family: 'Inter', style: 'Regular' },
  fontSize: 12,
  fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }],
  textStyleId: '',
  fillStyleId: '',
  textCase: 'ORIGINAL',
  textDecoration: 'NONE',
  lineHeight: { unit: 'AUTO' },
  letterSpacing: { unit: 'PERCENT', value: 0 },
  hyperlink: null,
  listOptions: { type: 'NONE' },
  indentation: 0,
  boundVariables: {},
};
const RANGE_FIELDS = ['fontName', 'fontSize', 'fills', 'textCase', 'textDecoration', 'lineHeight', 'letterSpacing', 'hyperlink', 'listOptions', 'indentation'];

const key = (value: unknown) => JSON.stringify(value);

/** Fonts that were loaded since the fake was installed. Text edits throw without theirs, as in Figma. */
let loaded = new Set<string>();
let variables: Record<string, unknown>[] = [];
let styles: FakeStyle[] = [];

export class FakeStyle {
  id: string;
  remote = false;
  [key: string]: unknown;
  constructor(
    public type: string,
    public name: string,
    patch: Data,
  ) {
    this.id = `S:${++counter}`;
    Object.assign(this, patch);
  }
}

export class FakeNode {
  id: string;
  name: string;
  readonly type: string;
  parent: FakeNode | null = null;
  children: FakeNode[] | undefined;
  removed = false;
  /** The layer of the main component this one follows. Set on everything inside an instance, and on the instance. */
  origin: FakeNode | null = null;
  main: FakeNode | null = null;
  own: Data = {};
  /** Text only: one style per character. null while it follows the origin. */
  chars: Data[] | null = null;
  text: string | null = null;
  props: Record<string, unknown> = {};
  definitions: Record<string, { type: string; defaultValue: unknown }> = {};
  private picked: FakeNode[] = [];
  get selection(): FakeNode[] {
    return this.picked;
  }
  /** A layer cannot be selected together with one it sits in. Figma keeps the outer one. */
  set selection(nodes: ReadonlyArray<FakeNode>) {
    const all = new Set<FakeNode>(nodes);
    this.picked = nodes.filter((node) => {
      for (let p = node.parent; p; p = p.parent) if (all.has(p)) return false;
      return true;
    });
  }
  flowStartingPoints: unknown[] = [];
  loadedPage = true;
  remote = false;
  t: Matrix = [
    [1, 0, 0],
    [0, 1, 0],
  ];
  w = 100;
  h = 100;
  [key: string]: unknown;

  constructor(type: string, name?: string, id?: string) {
    this.id = id || `9:${++counter}`;
    this.type = type;
    this.name = name || type;
    if (['PAGE', 'FRAME', 'GROUP', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'BOOLEAN_OPERATION'].indexOf(type) !== -1) this.children = [];
    if (type === 'TEXT') {
      this.text = '';
      this.chars = [];
    }
  }

  get kids(): FakeNode[] {
    return this.children || [];
  }
  get sealed(): boolean {
    for (let p = this.parent; p; p = p.parent) if (p.type === 'INSTANCE') return true;
    return false;
  }
  private open(what: string): void {
    if (this.sealed) throw new Error(`in ${what}: this layer sits inside an instance`);
  }
  get(field: string): unknown {
    if (field in this.own) return this.own[field];
    if (field === 'visible' && this.origin) {
      const bound = this.boundProp('visible');
      if (bound !== undefined) return bound;
    }
    if (this.origin) return this.origin.get(field);
    return DEFAULTS[field];
  }
  /** The value a component property gives this layer, when one is attached to it. */
  private boundProp(field: string): unknown {
    const refs = this.origin && (this.origin.get('componentPropertyReferences') as Record<string, string> | null);
    if (!refs || !refs[field]) return undefined;
    for (let p = this.parent; p; p = p.parent) {
      if (p.type === 'INSTANCE' && refs[field] in p.props) return p.props[refs[field]];
    }
    return undefined;
  }

  get x(): number {
    if (this.type !== 'GROUP' || this.kids.length === 0) return this.t[0][2];
    return Math.min(...this.kids.map((c) => c.x));
  }
  set x(v: number) {
    this.open('set_x');
    if (this.type === 'GROUP') {
      const d = v - this.x;
      for (const c of this.kids) c.x += d;
    } else this.t = [[this.t[0][0], this.t[0][1], v], this.t[1]];
  }
  get y(): number {
    if (this.type !== 'GROUP' || this.kids.length === 0) return this.t[1][2];
    return Math.min(...this.kids.map((c) => c.y));
  }
  set y(v: number) {
    this.open('set_y');
    if (this.type === 'GROUP') {
      const d = v - this.y;
      for (const c of this.kids) c.y += d;
    } else this.t = [this.t[0], [this.t[1][0], this.t[1][1], v]];
  }
  get width(): number {
    if (this.type !== 'GROUP' || this.kids.length === 0) return this.w;
    return Math.max(...this.kids.map((c) => c.x + c.width)) - this.x;
  }
  get height(): number {
    if (this.type !== 'GROUP' || this.kids.length === 0) return this.h;
    return Math.max(...this.kids.map((c) => c.y + c.height)) - this.y;
  }
  get relativeTransform(): Matrix {
    return [
      [this.t[0][0], this.t[0][1], this.x],
      [this.t[1][0], this.t[1][1], this.y],
    ];
  }
  set relativeTransform(m: Matrix) {
    this.open('set_relativeTransform');
    this.t = [m[0].slice() as Matrix[0], m[1].slice() as Matrix[1]];
  }
  get absoluteTransform(): Matrix {
    let x = this.x;
    let y = this.y;
    for (let p = this.parent; p && p.type !== 'PAGE'; p = p.parent) {
      if (p.type === 'GROUP') continue;
      x += p.t[0][2];
      y += p.t[1][2];
    }
    return [
      [1, 0, x],
      [0, 1, y],
    ];
  }
  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } {
    const t = this.absoluteTransform;
    return { x: t[0][2], y: t[1][2], width: this.width, height: this.height };
  }
  get absoluteRenderBounds(): { x: number; y: number; width: number; height: number } | null {
    return this.get('visible') ? this.absoluteBoundingBox : null;
  }
  resize(w: number, h: number): void {
    // Figma takes the call and changes nothing.
    if (this.sealed) return;
    this.w = w;
    this.h = h;
    // A size set by hand ends hugging, on both sides.
    if (this.get('layoutMode') !== 'NONE') for (const side of ['layoutSizingHorizontal', 'layoutSizingVertical']) if (this.get(side) === 'HUG') this.own[side] = 'FIXED';
  }
  resizeWithoutConstraints(w: number, h: number): void {
    this.resize(w, h);
  }

  // --- tree -------------------------------------------------------------------------------------
  private leave(): void {
    const old = this.parent;
    if (!old || !old.children) return;
    old.children = old.children.filter((c) => c !== this);
    this.parent = null;
    if (old.type === 'GROUP' && old.children.length === 0) old.remove();
  }
  appendChild(child: FakeNode): void {
    this.insertChild(this.kids.length, child);
  }
  insertChild(index: number, child: FakeNode): void {
    if (!this.children) throw new Error('This layer cannot hold others');
    if (this.type === 'INSTANCE' || this.sealed) throw new Error('Cannot move node. New parent is an instance or is inside of an instance');
    if (child.type === 'COMPONENT') for (let p: FakeNode | null = this; p; p = p.parent) if (p.type === 'COMPONENT') throw new Error('Cannot move node. A component cannot be inside another');
    const before = this.children.indexOf(child);
    const at = before !== -1 && before < index ? index - 1 : index;
    if (before === -1) child.leave();
    else this.children = this.children.filter((c) => c !== child);
    this.children.splice(Math.min(Math.max(0, at), this.children.length), 0, child);
    child.parent = this;
  }
  remove(): void {
    if (this.removed) return;
    this.open('remove');
    this.drop();
  }
  private drop(): void {
    for (const c of this.kids.slice()) {
      c.removed = true;
      c.markGone();
    }
    this.removed = true;
    this.leave();
  }
  private markGone(): void {
    for (const c of this.kids) {
      c.removed = true;
      c.markGone();
    }
  }
  descendants(): FakeNode[] {
    const out: FakeNode[] = [];
    const stack = this.kids.slice().reverse();
    while (stack.length > 0) {
      const n = stack.pop() as FakeNode;
      out.push(n);
      for (let i = n.kids.length - 1; i >= 0; i--) stack.push(n.kids[i]);
    }
    return out;
  }
  findAllWithCriteria(criteria: { types: string[] }): FakeNode[] {
    if (!this.loadedPage) throw new Error('Cannot access children on a page that has not been explicitly loaded');
    return this.descendants().filter((n) => criteria.types.indexOf(n.type) !== -1);
  }
  async loadAsync(): Promise<void> {
    this.loadedPage = true;
  }
  clone(): FakeNode {
    const copy = this.copyInto(() => undefined);
    api.currentPage.appendChild(copy);
    return copy;
  }
  /** A deep copy with new ids. `each` sees every pair. */
  copyInto(each: (from: FakeNode, to: FakeNode) => void, type = this.type): FakeNode {
    const copy = new FakeNode(type, this.name);
    copy.t = this.relativeTransform;
    copy.w = this.width;
    copy.h = this.height;
    copy.own = { ...this.own };
    copy.origin = this.origin;
    copy.main = this.main;
    copy.props = { ...this.props };
    copy.text = this.text;
    copy.chars = this.chars && this.chars.map((c) => ({ ...c }));
    for (const c of this.kids) {
      const kid = c.copyInto(each);
      kid.parent = copy;
      (copy.children as FakeNode[]).push(kid);
    }
    each(this, copy);
    return copy;
  }

  // --- text -------------------------------------------------------------------------------------
  private styleRuns(): Data[] {
    if (this.chars) return this.chars;
    const from = this.origin ? this.origin.styleRuns() : [];
    // Overridden text keeps the first style of what it replaced.
    return Array.from({ length: this.characters.length }, (_v, i) => from[i] || from[from.length - 1] || CHAR);
  }
  get characters(): string {
    if (this.text !== null) return this.text;
    const bound = this.boundProp('characters');
    if (typeof bound === 'string') return bound;
    return this.origin ? this.origin.characters : '';
  }
  set characters(value: string) {
    for (const run of this.styleRuns()) if (!loaded.has(key(run.fontName))) throw new Error('Cannot write to node with unloaded font');
    const runs = this.styleRuns();
    this.chars = Array.from({ length: value.length }, (_v, i) => ({ ...(runs[i] || runs[runs.length - 1] || CHAR) }));
    this.text = value;
    if (this.get('textAutoResize') === 'WIDTH_AND_HEIGHT') this.w = value.length * 6;
  }
  /** Set a layer's text in a test, without the font rules. */
  write(value: string, style: Data = {}): this {
    this.text = value;
    this.chars = Array.from({ length: value.length }, () => ({ ...CHAR, ...style }));
    return this;
  }
  /** Style a range in a test. */
  paint(start: number, end: number, style: Data): this {
    const runs = this.styleRuns().map((c) => ({ ...c }));
    for (let i = start; i < end; i++) Object.assign(runs[i], style);
    this.chars = runs;
    return this;
  }
  whole(field: string): unknown {
    const runs = this.styleRuns();
    if (runs.length === 0) return field in this.own ? this.own[field] : CHAR[field];
    const first = key(runs[0][field]);
    return runs.every((r) => key(r[field]) === first) ? runs[0][field] : MIXED;
  }
  setRange(field: string, start: number, end: number, value: unknown): void {
    if (field === 'fontName' && !loaded.has(key(value))) throw new Error('The font is not loaded');
    const runs = this.styleRuns().map((c) => ({ ...c }));
    for (let i = start; i < end; i++) {
      runs[i][field] = value;
      if (field === 'fontName') {
        runs[i].textStyleId = '';
        const { fontFamily: _gone, ...rest } = runs[i].boundVariables as Data;
        runs[i].boundVariables = rest;
      }
      if (field === 'fills') runs[i].fillStyleId = '';
    }
    this.chars = runs;
    if (this.text === null) this.text = this.characters;
  }
  getStyledTextSegments(fields: string[]): Data[] {
    const text = this.characters;
    const out: Data[] = [];
    let last = '';
    this.styleRuns().forEach((run, i) => {
      const picked: Data = {};
      for (const f of fields) picked[f] = run[f];
      const k = key(picked);
      if (out.length > 0 && k === last) {
        const seg = out[out.length - 1];
        seg.end = i + 1;
        seg.characters = text.slice(seg.start as number, i + 1);
      } else out.push({ ...picked, start: i, end: i + 1, characters: text.charAt(i) });
      last = k;
    });
    return out;
  }
  getRangeAllFontNames(start: number, end: number): unknown[] {
    const seen: Record<string, unknown> = {};
    for (const run of this.styleRuns().slice(start, end)) seen[key(run.fontName)] = run.fontName;
    return Object.keys(seen).map((k) => seen[k]);
  }
  async setRangeTextStyleIdAsync(start: number, end: number, id: string): Promise<void> {
    this.setRange('textStyleId', start, end, id);
  }
  async setRangeFillStyleIdAsync(start: number, end: number, id: string): Promise<void> {
    const style = styles.filter((s) => s.id === id)[0];
    if (style) this.setRange('fills', start, end, style.paints);
    this.setRange('fillStyleId', start, end, id);
  }
  async setTextStyleIdAsync(id: string): Promise<void> {
    this.setRange('textStyleId', 0, this.characters.length, id);
  }
  setRangeBoundVariable(start: number, end: number, field: string, variable: { id: string } | null): void {
    const runs = this.styleRuns().map((c) => ({ ...c }));
    for (let i = start; i < end; i++) runs[i].boundVariables = { ...(runs[i].boundVariables as Data), [field]: variable ? { type: 'VARIABLE_ALIAS', id: variable.id } : undefined };
    this.chars = runs;
  }
  async setFillStyleIdAsync(id: string): Promise<void> {
    if (this.type === 'TEXT') return this.setRangeFillStyleIdAsync(0, this.characters.length, id);
    const style = styles.filter((s) => s.id === id)[0];
    if (style) this.own.fills = style.paints;
    this.own.fillStyleId = id;
  }
  async setStrokeStyleIdAsync(id: string): Promise<void> {
    const style = styles.filter((s) => s.id === id)[0];
    if (style) this.own.strokes = style.paints;
    this.own.strokeStyleId = id;
  }
  async setEffectStyleIdAsync(id: string): Promise<void> {
    this.own.effectStyleId = id;
  }
  async setReactionsAsync(reactions: unknown[]): Promise<void> {
    this.own.reactions = reactions;
  }

  // --- components -------------------------------------------------------------------------------
  /** Build the inside of an instance from its main component. */
  private follow(main: FakeNode, prefix: string): void {
    this.origin = main;
    this.children = main.kids.map((c) => {
      const kid = new FakeNode(c.type, c.name, `${prefix};${c.id}`);
      kid.t = c.relativeTransform;
      kid.w = c.width;
      kid.h = c.height;
      kid.parent = this;
      kid.main = c.main;
      kid.text = null;
      kid.chars = null;
      if (c.children) kid.follow(c, prefix);
      else kid.origin = c;
      return kid;
    });
  }
  createInstance(): FakeNode {
    if (this.type !== 'COMPONENT') throw new Error('Not a component');
    const inst = new FakeNode('INSTANCE', this.name);
    inst.main = this;
    inst.w = this.w;
    inst.h = this.h;
    inst.follow(this, `I${inst.id}`);
    for (const name of Object.keys(this.owner().definitions)) inst.props[name] = this.owner().definitions[name].defaultValue;
    api.currentPage.appendChild(inst);
    return inst;
  }
  async getMainComponentAsync(): Promise<FakeNode | null> {
    return this.main;
  }
  async getInstancesAsync(): Promise<FakeNode[]> {
    const out: FakeNode[] = [];
    for (const page of api.root.children) for (const n of page.descendants()) if (n.type === 'INSTANCE' && n.main === this) out.push(n);
    return out;
  }
  swapComponent(next: FakeNode): void {
    // Figma matches layers by name. Overrides on a layer with a namesake survive.
    const kept: Record<string, FakeNode> = {};
    const paths = (node: FakeNode, at: string, each: (path: string, n: FakeNode) => void) => node.kids.forEach((c) => {
      each(`${at}/${c.name}`, c);
      paths(c, `${at}/${c.name}`, each);
    });
    paths(this, '', (path, n) => {
      kept[path] = n;
    });
    this.main = next;
    this.follow(next, `I${this.id}`);
    paths(this, '', (path, n) => {
      const old = kept[path];
      if (!old) return;
      n.own = old.own;
      n.text = old.text;
      n.chars = old.chars;
    });
  }
  detachInstance(): FakeNode {
    this.open('detachInstance');
    const from = this.main;
    const frame = this.copyInto((source, to) => {
      for (const field of Object.keys(DEFAULTS)) {
        if (field === 'detachedInfo' || field === 'componentPropertyReferences') continue;
        const value = source.get(field);
        if (value !== DEFAULTS[field]) to.own[field] = value;
      }
      if (source.type === 'TEXT') {
        to.text = source.characters;
        to.chars = source.styleRuns().map((c) => ({ ...c }));
      }
      if (source.type !== 'INSTANCE' || source === this) to.origin = null;
    }, 'FRAME');
    frame.main = null;
    if (from) frame.own.detachedInfo = { type: 'local', componentId: from.id };
    const parent = this.parent as FakeNode;
    parent.insertChild(parent.kids.indexOf(this), frame);
    this.drop();
    return frame;
  }
  get overrides(): Array<{ id: string; overriddenFields: string[] }> {
    const out: Array<{ id: string; overriddenFields: string[] }> = [];
    for (const n of [this as FakeNode].concat(this.descendants())) {
      const fields = Object.keys(n.own);
      if (n.chars) fields.push('characters', 'fontName', 'fontSize', 'fills');
      if (fields.length > 0) out.push({ id: n.id, overriddenFields: fields });
    }
    return out;
  }
  removeOverrides(): void {
    // Figma keeps how the instance fills its parent, and whether it is shown and locked. Its name, size and place it takes back.
    const stay = ['visible', 'locked', 'rotation', 'constraints', 'layoutGrow', 'layoutAlign', 'layoutSizingHorizontal', 'layoutSizingVertical'];
    for (const n of [this as FakeNode].concat(this.descendants())) {
      const own = n.own;
      n.own = {};
      if (n === this) for (const field of stay) if (field in own) n.own[field] = own[field];
      if (n.origin) {
        n.name = n.origin.name;
        n.text = null;
        n.chars = null;
      }
    }
    const main = this.main;
    if (main) {
      this.name = main.name;
      this.w = main.w;
      this.h = main.h;
    }
    // The values of component properties stay.
  }
  /** Where a component's properties live: on its set, or on itself. */
  owner(): FakeNode {
    return this.parent && this.parent.type === 'COMPONENT_SET' ? this.parent : this;
  }
  get componentPropertyDefinitions(): Data {
    if (this.type === 'COMPONENT' && this.owner() !== this) throw new Error('Can only get component property definitions of a component set or non-variant component');
    const out: Data = { ...this.definitions };
    if (this.type === 'COMPONENT_SET') {
      for (const c of this.kids) {
        const values = c.variantProperties || {};
        for (const name of Object.keys(values)) {
          const def = (out[name] as { variantOptions: string[] } | undefined) || { type: 'VARIANT', defaultValue: values[name], variantOptions: [] as string[] };
          if (def.variantOptions.indexOf(values[name]) === -1) def.variantOptions.push(values[name]);
          out[name] = def;
        }
      }
    }
    return out;
  }
  get variantProperties(): Record<string, string> | null {
    if (this.type !== 'COMPONENT' || !this.parent || this.parent.type !== 'COMPONENT_SET') return null;
    const out: Record<string, string> = {};
    for (const part of this.name.split(',')) {
      const [k, v] = part.split('=');
      if (v !== undefined) out[k.trim()] = v.trim();
    }
    return out;
  }
  addComponentProperty(name: string, type: string, defaultValue: unknown): string {
    if (this.type === 'COMPONENT' && this.owner() !== this) throw new Error('Properties of a variant belong to its set');
    const full = `${name}#${++counter}:0`;
    this.definitions[full] = { type, defaultValue };
    const mains = this.type === 'COMPONENT_SET' ? this.kids : [this as FakeNode];
    for (const page of api.root.children) for (const n of page.descendants()) if (n.type === 'INSTANCE' && n.main && mains.indexOf(n.main) !== -1) n.props[full] = defaultValue;
    return full;
  }
  editComponentProperty(name: string, next: { name?: string }): string {
    if (name in this.definitions) {
      const full = `${next.name}#${name.split('#')[1]}`;
      this.definitions[full] = this.definitions[name];
      delete this.definitions[name];
      return full;
    }
    for (const c of this.kids) {
      const values = c.variantProperties || {};
      if (!(name in values)) throw new Error(`No property ${name}`);
      c.name = Object.keys(values)
        .map((k) => `${k === name ? next.name : k}=${values[k]}`)
        .join(', ');
    }
    return next.name as string;
  }
  get componentProperties(): Data {
    const out: Data = {};
    const main = this.main;
    if (!main) return out;
    const definitions = main.owner().definitions;
    for (const name of Object.keys(definitions)) out[name] = { type: definitions[name].type, value: name in this.props ? this.props[name] : definitions[name].defaultValue };
    const variant = main.variantProperties || {};
    for (const name of Object.keys(variant)) out[name] = { type: 'VARIANT', value: variant[name] };
    return out;
  }
  setProperties(values: Data): void {
    for (const name of Object.keys(values)) {
      if (!(name in this.componentProperties)) throw new Error(`Could not find a component property with name: '${name}'`);
      this.props[name] = values[name];
      // A property and an override on its layer are one and the same thing.
      for (const n of this.descendants()) {
        const refs = n.origin && (n.origin.get('componentPropertyReferences') as Record<string, string> | null);
        if (!refs) continue;
        if (refs.characters === name) {
          n.chars = n.chars && Array.from({ length: String(values[name]).length }, (_v, i) => n.styleRuns()[i] || n.styleRuns()[0]);
          n.text = null;
        }
        if (refs.visible === name) delete n.own.visible;
      }
    }
  }
  get defaultVariant(): FakeNode {
    return this.kids[0];
  }
  get key(): string {
    return `key-${this.id}`;
  }
  async exportAsync(): Promise<Uint8Array> {
    return new Uint8Array([1, 2, 3]);
  }
}

// Plain fields: read through to the main component until they are set.
for (const field of Object.keys(DEFAULTS)) {
  if (field in FakeNode.prototype) continue;
  Object.defineProperty(FakeNode.prototype, field, {
    get(this: FakeNode) {
      if (this.type === 'TEXT' && (field === 'fills' || field === 'fillStyleId')) return this.whole(field);
      if (field === 'clipsContent' && ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'].indexOf(this.type) === -1) return undefined;
      return this.get(field);
    },
    set(this: FakeNode, value: unknown) {
      if (this.sealed && FIXED_INSIDE.indexOf(field) !== -1) throw new Error(`in set_${field}: This property cannot be overridden in an instance`);
      if (field === 'layoutMode' && (this.sealed || this.type === 'INSTANCE')) return;
      if (this.type === 'TEXT' && field === 'fills') this.setRange('fills', 0, this.characters.length, value);
      else {
        this.own[field] = value;
        if (field === 'fills') this.own.fillStyleId = '';
        if (field === 'strokes') this.own.strokeStyleId = '';
      }
    },
  });
}
for (const field of ['fontName', 'fontSize', 'textStyleId', 'textCase', 'textDecoration', 'lineHeight', 'letterSpacing']) {
  Object.defineProperty(FakeNode.prototype, field, {
    get(this: FakeNode) {
      return this.type === 'TEXT' ? this.whole(field) : undefined;
    },
    set(this: FakeNode, value: unknown) {
      if (this.characters.length === 0) this.own[field] = value;
      else this.setRange(field, 0, this.characters.length, value);
    },
  });
}
for (const field of RANGE_FIELDS) {
  const name = `setRange${field.charAt(0).toUpperCase()}${field.slice(1)}`;
  (FakeNode.prototype as unknown as Record<string, unknown>)[name] = function (this: FakeNode, start: number, end: number, value: unknown) {
    this.setRange(field, start, end, value);
  };
}

interface Api {
  root: { name: string; children: FakeNode[] };
  currentPage: FakeNode;
  [key: string]: unknown;
}
let api: Api;

export interface FakeVariable {
  id: string;
  name: string;
  resolvedType: string;
  scopes: string[];
  variableCollectionId: string;
  valuesByMode: Record<string, unknown>;
  setValueForMode(mode: string, value: unknown): void;
}

export interface Fake {
  page: FakeNode;
  /** How many times a handler closed an undo step. */
  undoSteps: number;
  /** Events sent to the panel. */
  events: Array<{ event: string; data: unknown }>;
  fonts: Array<{ family: string; style: string }>;
  brokenImages: string[];
  addPage(name: string, loadedAlready?: boolean): FakeNode;
  add(type: string, name: string, x: number, y: number, w: number, h: number, parent?: FakeNode): FakeNode;
  addText(name: string, text: string, x: number, y: number, parent?: FakeNode, style?: Data): FakeNode;
  component(node: FakeNode): FakeNode;
  addStyle(type: string, name: string, patch: Data): FakeStyle;
  addVariable(name: string, type: string, value: unknown, patch?: Data): FakeVariable;
  select(...nodes: FakeNode[]): void;
}

export const solid = (hex: string, opacity?: number): Data => {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  const paint: Data = { type: 'SOLID', color: { r: n(1), g: n(3), b: n(5) } };
  if (opacity !== undefined) paint.opacity = opacity;
  return paint;
};

/** Install a fresh fake as the global `figma` and return the handles a test needs. */
export function installFakeFigma(): Fake {
  loaded = new Set<string>();
  styles = [];
  variables = [];
  const page = new FakeNode('PAGE', 'Page 1');
  const fake: Fake = {
    page,
    undoSteps: 0,
    events: [],
    fonts: ['Regular', 'Medium', 'Semi Bold', 'Bold', 'Italic'].map((style) => ({ family: 'Inter', style })).concat(['Regular', 'Bold'].map((style) => ({ family: 'Roboto', style }))),
    brokenImages: [],
    addPage(name, loadedAlready = false) {
      const next = new FakeNode('PAGE', name);
      next.loadedPage = loadedAlready;
      api.root.children.push(next);
      return next;
    },
    add(type, name, x, y, w, h, parent) {
      const node = new FakeNode(type, name);
      node.t = [
        [1, 0, x],
        [0, 1, y],
      ];
      node.w = w;
      node.h = h;
      (parent || page).appendChild(node);
      return node;
    },
    addText(name, text, x, y, parent, style) {
      const node = fake.add('TEXT', name, x, y, text.length * 6, 16, parent);
      return node.write(text, style);
    },
    component(node) {
      return (api.createComponentFromNode as (n: FakeNode) => FakeNode)(node);
    },
    addStyle(type, name, patch) {
      const style = new FakeStyle(type, name, patch);
      styles.push(style);
      return style;
    },
    addVariable(name, type, value, patch = {}) {
      const variable = {
        id: `V:${++counter}`,
        name,
        resolvedType: type,
        remote: false,
        scopes: ['ALL_SCOPES'],
        variableCollectionId: 'C:1',
        valuesByMode: { m1: value } as Record<string, unknown>,
        setValueForMode(mode: string, next: unknown) {
          variable.valuesByMode = { ...variable.valuesByMode, [mode]: next };
        },
        ...patch,
      };
      variables.push(variable as unknown as Record<string, unknown>);
      return variable;
    },
    select(...nodes) {
      api.currentPage.selection = nodes;
    },
  };
  const stylesOf = (type: string) => async () => styles.filter((s) => s.type === type);
  const everyPage = () => api.root.children;
  api = {
    mixed: MIXED,
    command: '',
    editorType: 'figma',
    skipInvisibleInstanceChildren: false,
    root: { name: 'Test file', children: [page] },
    currentPage: page,
    viewport: { scrollAndZoomIntoView: () => undefined },
    ui: { postMessage: (msg: { event: string; data: unknown }) => fake.events.push({ event: msg.event, data: msg.data }) },
    setCurrentPageAsync: async (next: FakeNode) => {
      api.currentPage = next;
    },
    loadFontAsync: async (font: { family: string; style: string }) => {
      if (!fake.fonts.some((f) => f.family === font.family && f.style === font.style)) throw new Error(`The font ${font.family} ${font.style} could not be loaded`);
      loaded.add(key(font));
    },
    listAvailableFontsAsync: async () => fake.fonts.map((fontName) => ({ fontName })),
    getNodeByIdAsync: async (id: string) => {
      for (const p of everyPage()) {
        if (p.id === id) return p;
        for (const n of p.descendants()) if (n.id === id) return n;
      }
      return null;
    },
    getStyleByIdAsync: async (id: string) => styles.filter((s) => s.id === id)[0] || null,
    getLocalPaintStylesAsync: stylesOf('PAINT'),
    getLocalTextStylesAsync: stylesOf('TEXT'),
    getLocalEffectStylesAsync: stylesOf('EFFECT'),
    getLocalGridStylesAsync: stylesOf('GRID'),
    getImageByHash: (hash: string) => (fake.brokenImages.indexOf(hash) !== -1 ? null : { hash, getSizeAsync: async () => ({ width: 10, height: 10 }) }),
    variables: {
      getLocalVariablesAsync: async (type?: string) => variables.filter((v) => !type || v.resolvedType === type),
      getVariableByIdAsync: async (id: string) => variables.filter((v) => v.id === id)[0] || null,
      getLocalVariableCollectionsAsync: async () => [{ id: 'C:1', name: 'Theme', defaultModeId: 'm1', modes: [{ modeId: 'm1', name: 'Light' }, { modeId: 'm2', name: 'Dark' }], variableIds: variables.map((v) => v.id) }],
      createVariableAlias: (v: { id: string }) => ({ type: 'VARIABLE_ALIAS', id: v.id }),
      setBoundVariableForPaint: (paint: Data, _field: string, v: { id: string; valuesByMode?: Record<string, { a?: number }> } | null) => {
        const { boundVariables: _old, ...rest } = paint;
        // A bound paint has the opacity of the variable, whatever it had before.
        const value = v && v.valuesByMode ? v.valuesByMode.m1 : undefined;
        if (value && typeof value.a === 'number') rest.opacity = value.a;
        return v ? { ...rest, boundVariables: { color: { type: 'VARIABLE_ALIAS', id: v.id } } } : rest;
      },
      setBoundVariableForEffect: (effect: Data, _field: string, v: { id: string } | null) => {
        const { boundVariables: _old, ...rest } = effect;
        return v ? { ...rest, boundVariables: { color: { type: 'VARIABLE_ALIAS', id: v.id } } } : rest;
      },
    },
    createComponentFromNode(node: FakeNode): FakeNode {
      if (node.sealed || ['FRAME', 'GROUP', 'RECTANGLE', 'TEXT'].indexOf(node.type) === -1) throw new Error('Cannot create component from node');
      for (let p = node.parent; p; p = p.parent) if (p.type === 'COMPONENT') throw new Error('Cannot create component from node');
      const main = new FakeNode('COMPONENT', node.name);
      const parent = node.parent as FakeNode;
      main.t = node.relativeTransform;
      main.w = node.width;
      main.h = node.height;
      main.own = { ...node.own };
      const wasGroup = node.type === 'GROUP';
      const at = { x: node.x, y: node.y };
      parent.insertChild(parent.kids.indexOf(node), main);
      for (const c of node.kids.slice()) {
        if (wasGroup) {
          c.t = [[1, 0, c.x - at.x], [0, 1, c.y - at.y]];
          c.constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
        }
        main.appendChild(c);
      }
      if (!node.removed) node.remove();
      return main;
    },
    combineAsVariants(nodes: FakeNode[], parent: FakeNode, index?: number): FakeNode {
      if (nodes.length === 0 || nodes.some((n) => n.type !== 'COMPONENT')) throw new Error('Only components can be combined');
      const set = new FakeNode('COMPONENT_SET', nodes[0].name.split('/')[0].trim());
      parent.insertChild(index === undefined ? parent.kids.length : index, set);
      for (const n of nodes) set.appendChild(n);
      return set;
    },
    importComponentByKeyAsync: async (wanted: string) => {
      for (const p of everyPage()) for (const n of p.descendants()) if (n.type === 'COMPONENT' && n.key === wanted) return n;
      throw new Error('not found');
    },
    createFrame(): FakeNode {
      const frame = new FakeNode('FRAME', 'Frame');
      api.currentPage.appendChild(frame);
      return frame;
    },
    createSection(): FakeNode {
      const section = new FakeNode('SECTION', 'Section');
      api.currentPage.appendChild(section);
      return section;
    },
    ungroup(node: FakeNode): FakeNode[] {
      const parent = node.parent as FakeNode;
      const kids = node.kids.slice();
      let at = parent.kids.indexOf(node);
      for (const c of kids) parent.insertChild(at++, c);
      if (!node.removed) node.remove();
      return kids;
    },
    commitUndo(): void {
      fake.undoSteps++;
    },
    notify: () => undefined,
  };
  (globalThis as unknown as { figma: unknown }).figma = api;
  return fake;
}
