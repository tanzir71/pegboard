// The small part of Figma's sandbox API that the image tools use, for tests. Layers sit in a tree, keep their paints and
// plugin data, and know their place on the page.
import { IDENTITY, multiply, translation, type Matrix } from '../lib/geometry';

type Props = Record<string, unknown>;
type Effectish = { type: string };
const isShadow = (e: Effectish) => /SHADOW$/.test(e.type);

/** Fills that drop their style link when they are written, and effects that keep eight shadows, as in Figma. */
function paintable(node: FakeNode) {
  Object.defineProperty(node, 'fills', {
    get(this: FakeNode) {
      return this.ownFills;
    },
    set(this: FakeNode, value: unknown) {
      this.ownFills = value;
      this.fillStyleId = '';
    },
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(node, 'effects', {
    get(this: FakeNode) {
      return this.ownEffects;
    },
    set(this: FakeNode, value: Effectish[]) {
      let shadows = 0;
      this.ownEffects = value.filter((e) => !isShadow(e) || ++shadows <= 8);
    },
    configurable: true,
    enumerable: true,
  });
}

export class FakeNode {
  [key: string]: unknown;
  id: string;
  name = 'Layer';
  type: string;
  visible = true;
  removed = false;
  locked = false;
  opacity = 1;
  width = 100;
  height = 100;
  parent: FakeNode | null = null;
  children?: FakeNode[];
  relativeTransform: Matrix = IDENTITY;
  data: Record<string, string> = {};
  constructor(private readonly api: FakeFigma, type: string, props: Props = {}) {
    this.id = `1:${++api.made}`;
    this.type = type;
    if (['FRAME', 'GROUP', 'PAGE', 'INSTANCE', 'COMPONENT', 'SECTION'].indexOf(type) !== -1) this.children = [];
    if (['GROUP', 'PAGE'].indexOf(type) === -1) {
      paintable(this);
      this.fills = [];
      this.effects = [];
      this.effectStyleId = '';
      this.strokes = [];
      this.fillGeometry = [];
      this.strokeGeometry = [];
    }
    Object.assign(this, props);
    api.nodes.set(this.id, this);
  }
  get absoluteTransform(): Matrix {
    let up = this.parent;
    while (up && up.type === 'GROUP') up = up.parent;
    return up && up.type !== 'PAGE' ? multiply(up.absoluteTransform, this.relativeTransform) : this.relativeTransform;
  }
  get absoluteBoundingBox() {
    const m = this.absoluteTransform;
    return { x: m[0][2], y: m[1][2], width: this.width, height: this.height };
  }
  get absoluteRenderBounds() {
    return this.absoluteBoundingBox;
  }
  get x() {
    return this.relativeTransform[0][2];
  }
  set x(value: number) {
    const [a, b] = this.relativeTransform;
    this.relativeTransform = [[a[0], a[1], value], b];
  }
  get y() {
    return this.relativeTransform[1][2];
  }
  set y(value: number) {
    const [a, b] = this.relativeTransform;
    this.relativeTransform = [a, [b[0], b[1], value]];
  }
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getPluginData(key: string) {
    return this.data[key] || '';
  }
  setPluginData(key: string, value: string) {
    this.data[key] = value;
  }
  insertChild(index: number, node: FakeNode) {
    if (this.type === 'INSTANCE' || this.id.charAt(0) === 'I') throw new Error('Cannot move node. New parent is an instance or is inside of an instance');
    const list = this.children as FakeNode[];
    if (node.parent && node.parent.children) node.parent.children.splice(node.parent.children.indexOf(node), 1);
    list.splice(index, 0, node);
    node.parent = this;
  }
  appendChild(node: FakeNode) {
    this.insertChild((this.children as FakeNode[]).length, node);
  }
  remove() {
    if (this.id.charAt(0) === 'I') throw new Error('Removing this node is not allowed');
    if (this.parent && this.parent.children) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
    this.removed = true;
  }
  clone(): FakeNode {
    const { type, name, width, height, fills, relativeTransform } = this;
    const copy = new FakeNode(this.api, type, { name, width, height, fills: JSON.parse(JSON.stringify(fills)), relativeTransform, data: { ...this.data } });
    this.api.currentPage.appendChild(copy);
    return copy;
  }
  setFillStyleIdAsync(id: string) {
    this.fills = JSON.parse(JSON.stringify((this.api.styles.get(id) as { paints: unknown }).paints));
    this.fillStyleId = id;
    return Promise.resolve();
  }
  setEffectStyleIdAsync(id: string) {
    this.effectStyleId = id;
    return Promise.resolve();
  }
  exportAsync() {
    return Promise.resolve(new Uint8Array([1, 2, 3]));
  }
}

export class FakeFigma {
  readonly mixed = Symbol('mixed');
  made = 0;
  undoSteps = 0;
  nodes = new Map<string, FakeNode>();
  images = new Map<string, Uint8Array>();
  /** Pixel sizes of images that need one. The others are 240 by 160. */
  sizes = new Map<string, { width: number; height: number }>();
  styles = new Map<string, Record<string, unknown>>();
  currentPage: FakeNode & { selection: FakeNode[] };
  viewport = { center: { x: 0, y: 0 }, scrollAndZoomIntoView: () => undefined };
  constructor() {
    this.currentPage = new FakeNode(this, 'PAGE', { selection: [] }) as FakeNode & { selection: FakeNode[] };
  }
  /** Puts a layer on the page, or in `parent`. */
  add(type: string, props: Props & { x?: number; y?: number } = {}, parent: FakeNode = this.currentPage): FakeNode {
    const { x = 0, y = 0, ...rest } = props;
    const node = new FakeNode(this, type, { relativeTransform: translation(x, y), ...rest });
    (parent.children as FakeNode[]).push(node);
    node.parent = parent;
    return node;
  }
  /** An instance that shows whatever its component has now, except for what was changed on the instance itself. */
  instance(component: FakeNode, props: Props & { x?: number; y?: number } = {}): FakeNode {
    const { x = 0, y = 0, ...rest } = props;
    const node = this.view(component, `1:${++this.made}`, 'INSTANCE', this.currentPage);
    node.relativeTransform = translation(x, y);
    node.getMainComponentAsync = () => Promise.resolve(component);
    Object.assign(node, rest);
    (this.currentPage.children as FakeNode[]).push(node);
    return node;
  }
  private view(main: FakeNode, id: string, type: string, parent: FakeNode): FakeNode {
    const node = Object.create(main) as FakeNode;
    const inner = new Map<FakeNode, FakeNode>();
    const own = (key: string, value: unknown) => Object.defineProperty(node, key, { value, writable: true, configurable: true });
    own('id', id);
    own('type', type);
    own('parent', parent);
    own('data', Object.create(main.data));
    if (main.children) {
      Object.defineProperty(node, 'children', {
        get: () =>
          (main.children as FakeNode[]).map((child) => {
            const found = inner.get(child) || this.view(child, `${type === 'INSTANCE' ? `I${id}` : id.slice(0, id.lastIndexOf(';'))};${child.id}`, child.type, node);
            inner.set(child, found);
            return found;
          }),
      });
    }
    this.nodes.set(id, node);
    return node;
  }
  addImage(hash: string) {
    this.images.set(hash, new Uint8Array([9]));
    return hash;
  }
  createImage(bytes: Uint8Array) {
    const hash = `made-${Array.from(bytes).join('')}`;
    this.images.set(hash, bytes);
    return { hash };
  }
  getImageByHash(hash: string) {
    const bytes = this.images.get(hash);
    return bytes ? { hash, getBytesAsync: () => Promise.resolve(bytes), getSizeAsync: () => Promise.resolve(this.sizes.get(hash) || { width: 240, height: 160 }) } : null;
  }
  getNodeByIdAsync(id: string) {
    const node = this.nodes.get(id);
    return Promise.resolve(node && !node.removed ? node : null);
  }
  createRectangle() {
    return this.add('RECTANGLE');
  }
  createVector() {
    return this.add('VECTOR');
  }
  /** A frame with a vector for every path, in a group when the SVG has one. `svg` keeps what was imported. */
  createNodeFromSvg(svg: string) {
    const size = /width="([\d.]+)" height="([\d.]+)"/.exec(svg) as RegExpExecArray;
    const frame = this.add('FRAME', { width: Number(size[1]), height: Number(size[2]), svg });
    const holder = /<g /.test(svg) ? this.add('GROUP', {}, frame) : frame;
    for (const _path of svg.match(/<path /g) || []) this.add('VECTOR', {}, holder);
    return frame;
  }
  ungroup(group: FakeNode) {
    const parent = group.parent as FakeNode;
    const kids = (group.children as FakeNode[]).slice();
    for (const kid of kids) parent.appendChild(kid);
    group.remove();
    return kids;
  }
  createEffectStyle() {
    const style = { id: `S:${++this.made}`, type: 'EFFECT', name: '', effects: [] };
    this.styles.set(style.id, style);
    return style;
  }
  getLocalEffectStylesAsync() {
    return Promise.resolve(Array.from(this.styles.values()).filter((s) => s.type === 'EFFECT'));
  }
  getStyleByIdAsync(id: string) {
    return Promise.resolve(this.styles.get(id) || null);
  }
  commitUndo() {
    this.undoSteps++;
  }
}

/** Puts a fresh fake in place of the global `figma`. */
export function installFigma(): FakeFigma {
  const fake = new FakeFigma();
  (globalThis as unknown as { figma: unknown }).figma = fake;
  return fake;
}
