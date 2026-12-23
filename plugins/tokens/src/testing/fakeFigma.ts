// A small stand-in for the Figma plugin API, enough to run this suite's sandbox handlers in tests: variables with
// modes and a plan limit, styles, layers that carry bindings, and instances that follow their main component until a
// property is overridden. It does not draw anything, so how a result looks still has to be checked in Figma.

type Json = Record<string, unknown>;
const mixed = Symbol('mixed');
let counter = 0;
const nextId = (prefix: string) => `${prefix}${++counter}`;
const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export interface FakeOptions {
  /** Modes a collection may have. */
  modeLimit?: number;
  fonts?: Array<[string, string]>;
  /** Library collections: name, library and variables by key. */
  libraries?: Array<{ key: string; name: string; libraryName: string; variables: Array<{ key: string; name: string; resolvedType: string; value: unknown }> }>;
}

export class FakeVariable {
  id: string;
  description = '';
  hiddenFromPublishing = false;
  remote = false;
  key: string;
  scopes: string[] = ['ALL_SCOPES'];
  removed = false;
  private values: Record<string, unknown> = {};
  private syntax: Record<string, string> = {};
  private label: string;
  constructor(private world: World, name: string, readonly variableCollectionId: string, readonly resolvedType: string) {
    this.id = nextId('VariableID:');
    this.key = `k${this.id}`;
    this.label = name;
  }
  get name(): string {
    return this.label;
  }
  set name(next: string) {
    if (next === '' || /[.{}]/.test(next)) throw new Error('in set_name: invalid variable name');
    const twin = this.world.variables.find((v) => v !== this && v.variableCollectionId === this.variableCollectionId && v.name === next);
    if (twin) throw new Error('in set_name: duplicate variable name');
    this.label = next;
  }
  get valuesByMode(): Record<string, unknown> {
    return copy(this.values);
  }
  get codeSyntax(): Record<string, string> {
    return copy(this.syntax);
  }
  setVariableCodeSyntax(platform: string, text: string): void {
    this.syntax[platform] = text;
  }
  removeVariableCodeSyntax(platform: string): void {
    delete this.syntax[platform];
  }
  setValueForMode(mode: string, value: unknown): void {
    const collection = this.world.collection(this.variableCollectionId);
    if (!collection.modes.some((m) => m.modeId === mode)) throw new Error('in setValueForMode: mode not found');
    const target = (value as { type?: string; id?: string }) || {};
    if (target.type === 'VARIABLE_ALIAS') {
      if (this.world.reaches(target.id as string, this.id)) throw new Error('in setValueForMode: variable alias cycle');
      const v = this.world.variables.find((x) => x.id === target.id);
      if (v && v.resolvedType !== this.resolvedType) throw new Error('in setValueForMode: mismatched variable type');
    }
    this.values[mode] = copy(value);
  }
  resolveForConsumer(node: FakeNode | null): { value: unknown; resolvedType: string } {
    const collection = this.world.collection(this.variableCollectionId);
    let mode = collection.defaultModeId;
    for (let n: FakeNode | null = node; n; n = n.parent) {
      const pinned = n.explicitVariableModes[collection.id];
      if (pinned) {
        mode = pinned;
        break;
      }
    }
    const raw = this.values[mode] as { type?: string; id?: string };
    if (raw && raw.type === 'VARIABLE_ALIAS') return this.world.variable(raw.id as string).resolveForConsumer(node);
    return { value: copy(raw), resolvedType: this.resolvedType };
  }
  remove(): void {
    this.removed = true;
    this.world.variables = this.world.variables.filter((v) => v !== this);
    const c = this.world.collections.find((x) => x.id === this.variableCollectionId);
    if (c) c.variableIds = c.variableIds.filter((id) => id !== this.id);
  }
}

export class FakeCollection {
  id: string;
  key: string;
  modes: Array<{ modeId: string; name: string }>;
  defaultModeId: string;
  variableIds: string[] = [];
  remote = false;
  constructor(private world: World, public name: string) {
    this.id = nextId('VariableCollectionId:');
    this.key = `k${this.id}`;
    this.defaultModeId = nextId('mode:');
    this.modes = [{ modeId: this.defaultModeId, name: 'Mode 1' }];
  }
  addMode(name: string): string {
    if (this.modes.length >= this.world.modeLimit) throw new Error(`in addMode: Limited to ${this.world.modeLimit} modes only`);
    const modeId = nextId('mode:');
    this.modes = this.modes.concat({ modeId, name });
    return modeId;
  }
  renameMode(modeId: string, name: string): void {
    if (this.modes.some((m) => m.modeId !== modeId && m.name === name)) throw new Error('in renameMode: duplicate mode name');
    this.modes = this.modes.map((m) => (m.modeId === modeId ? { modeId, name } : m));
  }
  removeMode(modeId: string): void {
    if (this.modes.length === 1) throw new Error('in removeMode: cannot remove the last mode');
    this.modes = this.modes.filter((m) => m.modeId !== modeId);
    if (this.defaultModeId === modeId) this.defaultModeId = this.modes[0].modeId;
  }
  remove(): void {
    this.world.variables = this.world.variables.filter((v) => v.variableCollectionId !== this.id);
    this.world.collections = this.world.collections.filter((c) => c !== this);
  }
}

class World {
  modeLimit = 40;
  collections: FakeCollection[] = [];
  variables: FakeVariable[] = [];
  outside: FakeVariable[] = [];
  outsideCollections: FakeCollection[] = [];
  collection(id: string): FakeCollection {
    const hit = this.collections.concat(this.outsideCollections).find((c) => c.id === id);
    if (!hit) throw new Error('no such collection');
    return hit;
  }
  variable(id: string): FakeVariable {
    const hit = this.variables.concat(this.outside).find((v) => v.id === id);
    if (!hit) throw new Error('no such variable');
    return hit;
  }
  reaches(from: string, to: string): boolean {
    if (from === to) return true;
    const v = this.variables.find((x) => x.id === from);
    if (!v) return false;
    const values = v.valuesByMode as Record<string, { type?: string; id?: string }>;
    return Object.keys(values).some((m) => values[m] && values[m].type === 'VARIABLE_ALIAS' && this.reaches(values[m].id as string, to));
  }
}

/** The file the layers below belong to, so that a colour tied to a variable can be read back as what it shows. */
let live: World | null = null;

/** Figma hands out frozen data: changing it in place throws. */
const freeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.keys(v).forEach((k) => freeze((v as Json)[k]));
  }
  return v;
};

type Tied = { color?: unknown; opacity?: number; boundVariables?: { color?: { id: string } }; gradientStops?: Tied[]; type?: string };
/** Paints, gradient stops and effects as Figma reads them: colour and opacity come from the variable, whatever was written. */
function shown(value: unknown, node: FakeNode | null): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((item: Tied): Tied => {
    const stops = item.gradientStops ? { gradientStops: shown(item.gradientStops, node) as Tied[] } : {};
    const id = item.boundVariables && item.boundVariables.color ? item.boundVariables.color.id : '';
    const v = live && live.variables.concat(live.outside).find((x) => x.id === id);
    const color = v ? (v.resolveForConsumer(node).value as { r: number; g: number; b: number; a: number }) : null;
    if (!color) return Object.assign({}, item, stops);
    return Object.assign({}, item, stops, item.type === 'SOLID' ? { color: { r: color.r, g: color.g, b: color.b }, opacity: color.a } : { color });
  });
}

interface FakeSegment {
  start: number;
  end: number;
  fills: unknown[];
  fillStyleId: string;
  textStyleId: string;
  boundVariables: Json;
  [key: string]: unknown;
}

const DEFAULTS: Json = {
  fills: [], strokes: [], effects: [], fillStyleId: '', strokeStyleId: '', effectStyleId: '', reactions: [], explicitVariableModes: {}, boundVariables: {}, visible: true, opacity: 1, width: 100, height: 100,
};

/** Reads fall through to the main component until the layer sets a value of its own, as inside a Figma instance. */
export class FakeNode {
  id = nextId('9:');
  children: FakeNode[] = [];
  parent: FakeNode | null = null;
  removed = false;
  source: FakeNode | null = null;
  own: Json = {};
  segments: FakeSegment[] | null = null;
  hasMissingFont = false;
  characters = '';
  fontName: unknown = { family: 'Inter', style: 'Regular' };
  selection: FakeNode[] = [];
  constructor(readonly type: string, public name = type, props: Json = {}) {
    this.own = copy(props);
  }
  private read(key: string): unknown {
    if (key in this.own) return copy(this.own[key]);
    return this.source ? this.source.read(key) : copy(DEFAULTS[key]);
  }
  add(...kids: FakeNode[]): this {
    for (const k of kids) {
      k.parent = this;
      this.children.push(k);
    }
    return this;
  }
  get fills(): unknown {
    if (this.segments && new Set(this.segments.map((s) => JSON.stringify([s.fills, s.fillStyleId]))).size > 1) return mixed;
    return freeze(shown(copy(this.segments ? this.segments[0].fills : this.read('fills')), this));
  }
  set fills(v: unknown) {
    if (this.segments) {
      this.segments.forEach((s) => Object.assign(s, { fills: copy(v as unknown[]), fillStyleId: '' }));
      delete (this.own.boundVariables as Json).fills;
    } else this.own.fills = copy(v);
    if (!this.segments) this.own.fillStyleId = '';
  }
  get strokes(): unknown {
    return freeze(shown(this.read('strokes'), this));
  }
  set strokes(v: unknown) {
    this.own.strokes = copy(v);
    this.own.strokeStyleId = '';
  }
  get effects(): unknown {
    return freeze(shown(this.read('effects'), this));
  }
  set effects(v: unknown) {
    this.own.effects = copy(v);
  }
  /** Each property carries its own tie, as in Figma. They are not among the layer's bound variables. */
  get componentProperties(): Record<string, { type: string; value: unknown; boundVariables?: Json }> {
    return (this.read('componentProperties') || {}) as Record<string, { type: string; value: unknown; boundVariables?: Json }>;
  }
  setProperties(next: Record<string, { id?: string } | string | boolean>): void {
    const props = this.componentProperties;
    for (const name of Object.keys(next)) {
      const to = next[name];
      const { type, value } = props[name];
      props[name] = typeof to === 'object' ? { type, value, boundVariables: { value: to } } : { type, value: to };
    }
    this.own.componentProperties = props;
  }
  get fillStyleId(): unknown {
    if (this.segments) return new Set(this.segments.map((s) => s.fillStyleId)).size > 1 ? mixed : this.segments[0].fillStyleId;
    return this.read('fillStyleId');
  }
  get textStyleId(): unknown {
    if (this.segments) return new Set(this.segments.map((s) => s.textStyleId)).size > 1 ? mixed : this.segments[0].textStyleId;
    return this.read('textStyleId') || '';
  }
  get strokeStyleId(): unknown {
    return this.read('strokeStyleId');
  }
  get effectStyleId(): unknown {
    return this.read('effectStyleId');
  }
  async setFillStyleIdAsync(id: string): Promise<void> {
    if (this.segments) this.segments.forEach((s) => (s.fillStyleId = id));
    else this.own.fillStyleId = id;
  }
  async setStrokeStyleIdAsync(id: string): Promise<void> {
    this.own.strokeStyleId = id;
  }
  async setEffectStyleIdAsync(id: string): Promise<void> {
    this.own.effectStyleId = id;
  }
  async setTextStyleIdAsync(id: string): Promise<void> {
    this.own.textStyleId = id;
  }
  get boundVariables(): Json {
    const bound = this.read('boundVariables') as Json;
    if (this.segments) for (const s of this.segments) for (const f of Object.keys(s.boundVariables)) bound[f] = ([] as unknown[]).concat(bound[f] || [], s.boundVariables[f]);
    return bound;
  }
  setBoundVariable(field: string, variable: FakeVariable | null): void {
    const bound = this.read('boundVariables') as Json;
    // Runs that follow the layer's own tie change with it. Runs tied to something else keep that.
    const before = JSON.stringify(bound[field]);
    for (const s of this.segments || []) {
      if (JSON.stringify(s.boundVariables[field]) !== before) continue;
      if (variable) s.boundVariables[field] = { type: 'VARIABLE_ALIAS', id: variable.id };
      else delete s.boundVariables[field];
    }
    if (variable) bound[field] = { type: 'VARIABLE_ALIAS', id: variable.id };
    else delete bound[field];
    this.own.boundVariables = bound;
  }
  get reactions(): unknown[] {
    return this.read('reactions') as unknown[];
  }
  async setReactionsAsync(v: unknown[]): Promise<void> {
    this.own.reactions = copy(v);
  }
  get explicitVariableModes(): Record<string, string> {
    return this.read('explicitVariableModes') as Record<string, string>;
  }
  setExplicitVariableModeForCollection(collection: FakeCollection, modeId: string): void {
    this.own.explicitVariableModes = Object.assign(this.explicitVariableModes, { [collection.id]: modeId });
  }
  get animations(): unknown {
    return this.read('animations') || [];
  }
  getStyledTextSegments(): FakeSegment[] {
    const plain: FakeSegment = { start: 0, end: this.characters.length, fills: this.read('fills') as unknown[], fillStyleId: this.read('fillStyleId') as string, textStyleId: (this.read('textStyleId') as string) || '', boundVariables: {} };
    return freeze(copy(this.segments || [plain]).map((run) => Object.assign(run, { fills: shown(run.fills, this) as unknown[] })));
  }
  private run(start: number): FakeSegment {
    const hit = (this.segments || []).find((s) => s.start === start);
    if (!hit) throw new Error('no such range');
    return hit;
  }
  /** The runs a range covers. A paragraph setting that is written past a line break reaches the next paragraph too. */
  private runs(start: number, end: number, paragraph: boolean): FakeSegment[] {
    this.run(start);
    const segments = this.segments as FakeSegment[];
    if (!paragraph) return segments.filter((s) => s.start >= start && s.end <= end);
    const reach = this.characters.indexOf('\n', end);
    const from = this.characters.lastIndexOf('\n', start - 1);
    return segments.filter((s) => s.end > from + 1 && s.start <= (reach === -1 ? this.characters.length : reach));
  }
  /** Writing one paragraph setting on a run drops the other one's tie when that came from the layer. */
  private paragraph(start: number, end: number, field: string, variable: FakeVariable | null): void {
    const other = field === 'paragraphSpacing' ? 'paragraphIndent' : 'paragraphSpacing';
    const inherited = JSON.stringify((this.own.boundVariables as Json)[other]);
    // Over several paragraphs, a plain value does not reach the ones that have a tie of their own.
    const several = this.characters.slice(start, end).trim().indexOf('\n') !== -1;
    for (const { boundVariables: bound } of this.runs(start, end, true)) {
      if (!variable && several && JSON.stringify(bound[field]) !== JSON.stringify((this.own.boundVariables as Json)[field])) continue;
      if (variable) bound[field] = { type: 'VARIABLE_ALIAS', id: variable.id };
      else delete bound[field];
      if (JSON.stringify(bound[other]) === inherited) delete bound[other];
    }
  }
  getRangeParagraphSpacing(): number {
    return 0;
  }
  getRangeParagraphIndent(): number {
    return 0;
  }
  setRangeParagraphSpacing(start: number, end: number, _value: number): void {
    this.paragraph(start, end, 'paragraphSpacing', null);
  }
  setRangeParagraphIndent(start: number, end: number, _value: number): void {
    this.paragraph(start, end, 'paragraphIndent', null);
  }
  setRangeFills(start: number, _end: number, fills: unknown[]): void {
    this.run(start).fills = copy(fills);
  }
  async setRangeFillStyleIdAsync(start: number, _end: number, id: string): Promise<void> {
    this.run(start).fillStyleId = id;
  }
  async setRangeTextStyleIdAsync(start: number, _end: number, id: string): Promise<void> {
    this.run(start).textStyleId = id;
  }
  setRangeBoundVariable(start: number, end: number, field: string, variable: FakeVariable | null): void {
    if (field === 'paragraphSpacing' || field === 'paragraphIndent') {
      // Figma does not say so, but asked to let go it leaves a paragraph setting tied.
      if (variable) this.paragraph(start, end, field, variable);
      return;
    }
    for (const { boundVariables: bound } of this.runs(start, end, false)) {
      if (variable) bound[field] = { type: 'VARIABLE_ALIAS', id: variable.id };
      else delete bound[field];
    }
  }
  getRangeFontName(): unknown {
    return this.fontName;
  }
  getRangeAllFontNames(): unknown[] {
    return [this.fontName];
  }
  get x(): number {
    return 0;
  }
}
// Real layers only have some of these; the handlers ask with `in`, which a class answers for every layer.

interface FakeStyle extends Json {
  id: string;
  name: string;
  type: string;
  remove: () => void;
}

export function installFakeFigma(options: FakeOptions = {}) {
  const world = new World();
  live = world;
  world.modeLimit = options.modeLimit || 40;
  const fonts = options.fonts || [['Inter', 'Regular'], ['Inter', 'Bold'], ['Geist', 'Regular'], ['Geist', 'SemiBold']];
  let styles: FakeStyle[] = [];
  const undo = { count: 0 };
  const messages: unknown[] = [];
  const page = new FakeNode('PAGE', 'Page 1');
  const second = new FakeNode('PAGE', 'Page 2');
  const loaded = { all: false };

  const makeStyle = (type: string, extra: Json): FakeStyle => {
    const style: FakeStyle = Object.assign(
      {
        id: `S:${nextId('style')},`,
        name: '',
        type,
        description: '',
        remote: false,
        remove: () => {
          styles = styles.filter((s) => s !== style);
        },
      },
      extra,
    );
    if (type === 'PAINT') {
      let paints: Tied[] = [];
      const tie = (p: Tied | undefined) => (p && p.boundVariables && p.boundVariables.color ? p.boundVariables.color.id : '');
      Object.defineProperty(style, 'paints', {
        enumerable: true,
        get: () => freeze(copy(paints)),
        // A paint that is tied to the same variable as before keeps the colour and opacity it is given.
        set: (next: Tied[]) => {
          paints = copy(next).map((p, i) => (tie(p) !== '' && tie(p) === tie(paints[i]) ? p : (shown([p], null) as Tied[])[0]));
        },
      });
    }
    if (type === 'TEXT') {
      style.boundVariables = {};
      style.setBoundVariable = (field: string, v: FakeVariable | null) => {
        const bound = style.boundVariables as Json;
        if (v) bound[field] = { type: 'VARIABLE_ALIAS', id: v.id };
        else delete bound[field];
      };
    }
    styles.push(style);
    return style;
  };
  const local = (type: string) => async () => styles.filter((s) => s.type === type);
  const bind = (target: Json, field: string, variable: FakeVariable | null): Json => {
    const bound = Object.assign({}, target.boundVariables as Json);
    if (variable) bound[field] = { type: 'VARIABLE_ALIAS', id: variable.id };
    else delete bound[field];
    return Object.assign({}, target, { boundVariables: bound });
  };
  const everything = (): FakeNode[] => {
    const out: FakeNode[] = [];
    const visit = (n: FakeNode) => {
      out.push(n);
      n.children.forEach(visit);
    };
    [page, second].forEach(visit);
    return out;
  };

  for (const lib of options.libraries || []) {
    const c = new FakeCollection(world, lib.name);
    c.key = lib.key;
    c.remote = true;
    world.outsideCollections.push(c);
    for (const v of lib.variables) {
      const made = new FakeVariable(world, v.name, c.id, v.resolvedType);
      made.key = v.key;
      made.remote = true;
      made.setValueForMode(c.defaultModeId, v.value);
      world.outside.push(made);
    }
  }

  const fake = {
    mixed,
    currentPage: page,
    root: { type: 'DOCUMENT', children: [page, second] },
    commitUndo: () => {
      undo.count++;
    },
    loadAllPagesAsync: async () => {
      loaded.all = true;
    },
    setCurrentPageAsync: async (p: FakeNode) => {
      fake.currentPage = p;
    },
    getNodeByIdAsync: async (id: string) => everything().find((n) => n.id === id) || null,
    viewport: { scrollAndZoomIntoView: () => undefined },
    ui: { postMessage: (m: unknown) => messages.push(m) },
    loadFontAsync: async (f: { family: string; style: string }) => {
      if (!fonts.some(([family, style]) => family === f.family && style === f.style)) throw new Error(`The font "${f.family} ${f.style}" could not be loaded`);
    },
    listAvailableFontsAsync: async () => fonts.map(([family, style]) => ({ fontName: { family, style } })),
    getLocalPaintStylesAsync: local('PAINT'),
    getLocalTextStylesAsync: local('TEXT'),
    getLocalEffectStylesAsync: local('EFFECT'),
    getLocalGridStylesAsync: local('GRID'),
    getStyleByIdAsync: async (id: string) => styles.find((s) => s.id === id) || null,
    createPaintStyle: () => makeStyle('PAINT', { paints: [] }),
    createTextStyle: () => makeStyle('TEXT', { fontName: { family: 'Inter', style: 'Regular' }, fontSize: 12, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PERCENT', value: 0 }, paragraphSpacing: 0, paragraphIndent: 0, textCase: 'ORIGINAL', textDecoration: 'NONE' }),
    createEffectStyle: () => makeStyle('EFFECT', { effects: [] }),
    variables: {
      getLocalVariableCollectionsAsync: async () => world.collections.slice(),
      getLocalVariablesAsync: async () => world.variables.slice(),
      getVariableByIdAsync: async (id: string) => world.variables.concat(world.outside).find((v) => v.id === id) || null,
      getVariableCollectionByIdAsync: async (id: string) => world.collections.concat(world.outsideCollections).find((c) => c.id === id) || null,
      createVariableCollection: (name: string) => {
        const c = new FakeCollection(world, name);
        world.collections.push(c);
        return c;
      },
      createVariable: (name: string, collection: FakeCollection, type: string) => {
        const v = new FakeVariable(world, name, collection.id, type);
        v.name = name;
        world.variables.push(v);
        collection.variableIds = collection.variableIds.concat(v.id);
        // Figma fills a new variable with a blank value in every mode.
        const blank = type === 'COLOR' ? { r: 1, g: 1, b: 1, a: 1 } : type === 'FLOAT' ? 0 : type === 'BOOLEAN' ? false : '';
        for (const m of collection.modes) v.setValueForMode(m.modeId, blank);
        return v;
      },
      createVariableAlias: (v: FakeVariable) => ({ type: 'VARIABLE_ALIAS', id: v.id }),
      setBoundVariableForPaint: bind,
      setBoundVariableForEffect: bind,
      setBoundVariableForLayoutGrid: bind,
      importVariableByKeyAsync: async (key: string) => {
        const hit = world.outside.find((v) => v.key === key);
        if (!hit) throw new Error('no published variable with this key');
        return hit;
      },
    },
    teamLibrary: {
      getAvailableLibraryVariableCollectionsAsync: async () => (options.libraries || []).map((l) => ({ key: l.key, name: l.name, libraryName: l.libraryName })),
      getVariablesInLibraryCollectionAsync: async (key: string) => ((options.libraries || []).find((l) => l.key === key) || { variables: [] }).variables,
    },
  };
  (globalThis as unknown as { figma: unknown }).figma = fake;

  /** A collection with named modes and variables: { name: value in every mode, or one value per mode }. */
  const collection = (name: string, modes: string[], values: Record<string, unknown[]>): { c: FakeCollection; v: Record<string, FakeVariable>; m: Record<string, string> } => {
    const c = fake.variables.createVariableCollection(name);
    const limit = world.modeLimit;
    world.modeLimit = 99;
    c.renameMode(c.defaultModeId, modes[0]);
    for (const mode of modes.slice(1)) c.addMode(mode);
    world.modeLimit = limit;
    const v: Record<string, FakeVariable> = {};
    for (const key of Object.keys(values)) {
      const first = values[key][0] as { type?: string; id?: string };
      const type = typeof first === 'number' ? 'FLOAT' : typeof first === 'string' ? 'STRING' : typeof first === 'boolean' ? 'BOOLEAN' : first.type === 'VARIABLE_ALIAS' ? world.variable(first.id as string).resolvedType : 'COLOR';
      v[key] = fake.variables.createVariable(key, c, type);
      c.modes.forEach((m, i) => v[key].setValueForMode(m.modeId, values[key][Math.min(i, values[key].length - 1)]));
    }
    const m: Record<string, string> = {};
    for (const mode of c.modes) m[mode.name] = mode.modeId;
    return { c, v, m };
  };
  const node = (type: string, props: Json = {}, name = type) => new FakeNode(type, name, props);
  /** An instance whose layers follow the component's. */
  const instance = (main: FakeNode): FakeNode => {
    const clone = (from: FakeNode, type: string): FakeNode => {
      const n = new FakeNode(type, from.name);
      n.source = from;
      n.characters = from.characters;
      return n.add(...from.children.map((k) => clone(k, k.type)));
    };
    return clone(main, 'INSTANCE');
  };
  return { figma: fake, world, page, second, undo, loaded, messages, collection, node, instance, styles: () => styles };
}

export const alias = (v: { id: string }) => ({ type: 'VARIABLE_ALIAS', id: v.id });
export const rgb = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
/** A solid paint bound to a variable. */
export const boundPaint = (v: { id: string }, opacity = 1) => ({ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, opacity, boundVariables: { color: alias(v) } });
export const segment = (start: number, end: number, extra: Partial<FakeSegment> = {}): FakeSegment => ({ start, end, fills: [], fillStyleId: '', textStyleId: '', boundVariables: {}, ...extra });
