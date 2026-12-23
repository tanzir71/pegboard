import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shotsHandlers, type PlacedShot } from './shots.main';

/** A stand-in for a Figma layer: it keeps what is set on it and where it hangs. */
class Layer {
  name = '';
  x = 0;
  y = 0;
  width = 100;
  height = 100;
  visible = true;
  removed = false;
  clipsContent = false;
  layoutMode = 'NONE';
  layoutPositioning = 'AUTO';
  layoutSizingHorizontal = 'FIXED';
  layoutSizingVertical = 'FIXED';
  fills: unknown = [];
  relativeTransform: unknown = [[1, 0, 0], [0, 1, 0]];
  parent: Layer | null = null;
  children: Layer[] = [];
  data: Record<string, string> = {};
  [key: string]: unknown;
  constructor(public type: string, public id = '') {}
  exportAsync() {}
  resize(width: number, height: number) {
    Object.assign(this, { width, height });
  }
  rescale(k: number) {
    this.resize(this.width * k, this.height * k);
  }
  setPluginData(key: string, value: string) {
    this.data[key] = value;
  }
  leave() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  appendChild(child: Layer) {
    this.insertChild(this.children.length, child);
  }
  insertChild(at: number, child: Layer) {
    if (this.type === 'COMPONENT_SET' && child.type !== 'COMPONENT') throw new Error('A set only holds components');
    child.leave();
    child.parent = this;
    this.children.splice(at, 0, child);
  }
  remove() {
    this.leave();
    this.removed = true;
  }
  all(): Layer[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  /** Figma lists variants before their set. */
  findAllWithCriteria({ types }: { types: string[] }): Layer[] {
    return this.all().filter((n) => types.indexOf(n.type) !== -1).reverse();
  }
  clone(): Layer {
    const twin = Object.assign(new Layer(this.type), { ...this, id: '', parent: null, children: [], data: { ...this.data } });
    for (const child of this.children) {
      const inner = child.clone();
      inner.leave();
      twin.appendChild(inner);
    }
    page.appendChild(twin);
    return twin;
  }
  createInstance(): Layer {
    if (this.broken) throw new Error('No instance');
    const instance = Object.assign(new Layer('INSTANCE'), { name: this.name, width: this.width, height: this.height, main: this });
    page.appendChild(instance);
    return instance;
  }
}

let page: Layer;
const layers = new Map<string, Layer>();
const add = (parent: Layer, type: string, name: string, more: object = {}): Layer => {
  const layer = Object.assign(new Layer(type, `1:${layers.size + 1}`), { name, ...more });
  layers.set(layer.id, layer);
  parent.appendChild(layer);
  return layer;
};
const make = (type: string) => () => {
  const layer = new Layer(type);
  page.appendChild(layer);
  return layer;
};

beforeEach(() => {
  layers.clear();
  page = new Layer('PAGE');
  vi.stubGlobal('figma', {
    currentPage: page,
    mixed: Symbol('mixed'),
    viewport: { scrollAndZoomIntoView: () => undefined },
    commitUndo: () => undefined,
    createFrame: make('FRAME'),
    createRectangle: make('RECTANGLE'),
    getNodeByIdAsync: async (id: string) => layers.get(id) ?? null,
  });
});
afterEach(() => vi.unstubAllGlobals());

const shot = (id: string): PlacedShot => ({ name: 'Dribbble 01', width: 400, height: 300, behind: { hex: '#EEEEEE' }, items: [{ id, kind: 'flat', screen: 0, cx: 200, cy: 150, width: 100, height: 100, turn: 0 }] });
const place = (id: string) => shotsHandlers['shots.place']({ shots: [shot(id)], frame: 'none', shadow: false });
const mains = () => page.all().filter((n) => n.type === 'COMPONENT' || n.type === 'COMPONENT_SET').length;

describe('shots on the canvas', () => {
  it('are marked as placed, and leave the selection alone', async () => {
    const screen = add(page, 'FRAME', 'Home');
    page.selection = [screen];
    expect(await place(screen.id)).toBe(1);
    expect(page.children.map((n) => [n.name, n.data])).toEqual([['Home', {}], ['Dribbble 01', { placed: '1' }]]);
    expect(page.selection).toEqual([screen]);
  });

  it('never add a main component to the file', async () => {
    const screen = add(page, 'FRAME', 'Sheet');
    const row = add(screen, 'FRAME', 'Row', { layoutMode: 'HORIZONTAL' });
    const wide = add(row, 'COMPONENT', 'Wide', { layoutSizingHorizontal: 'FILL' });
    add(row, 'TEXT', 'Note');
    const set = add(screen, 'COMPONENT_SET', 'Button');
    const on = add(set, 'COMPONENT', 'State=On', { x: 20 });
    const off = add(set, 'COMPONENT', 'State=Off', { x: 140 });
    await place(screen.id);
    expect(mains()).toBe(4);
    const copy = page.children[1].children[0].children[0];
    expect(copy.children[0].children).toMatchObject([{ type: 'INSTANCE', main: wide, layoutSizingHorizontal: 'FILL' }, { type: 'TEXT' }]);
    expect(copy.children[1]).toMatchObject({ type: 'FRAME', name: 'Button', children: [{ type: 'INSTANCE', main: on, x: 20 }, { type: 'INSTANCE', main: off, x: 140 }] });
    for (const main of [wide, set]) await place(main.id);
    expect(mains()).toBe(4);
  });

  it('leave nothing behind when one cannot be made', async () => {
    const screen = add(page, 'FRAME', 'Sheet');
    add(screen, 'COMPONENT', 'Odd', { broken: true });
    await expect(place(screen.id)).rejects.toThrow('No instance');
    expect(page.children).toEqual([screen]);
  });
});
