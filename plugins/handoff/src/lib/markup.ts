// The element tree every kind of code is written from. It starts as one element per layer; components.ts then folds
// repeated instances into components, and writers.ts turns the result into HTML, JSX, a Vue file or a Svelte file.
import type { Decl } from './css';
import { runDecls, nodeStyle, type CssOptions } from './css';
import { OUTSIDE, altFor, elementFor, headingLevels, inputType, isInput, textsIn, type Around, type Attr } from './semantics';
import { eachNode, isArtwork, pictureSize, type SnapInstance, type SnapNode, type SnapPaint } from './snapshot';
import { svgElement, type Artwork } from './svg';

/** A value that comes from the component's properties. */
export interface FromProp {
  prop: string;
}
export type Value = string | boolean | FromProp;

export interface El {
  t: 'el';
  tag: string;
  attrs: Array<[string, Value]>;
  decls: Decl[];
  /** Declarations that depend on the variant, on top of `decls`: joined property values to declarations. */
  by?: { props: string[]; cases: Record<string, Decl[]> };
  children: Markup[];
  notes: string[];
  /** The layer this came from. Null for elements the code adds, such as the parts inside an SVG. */
  layer: SnapNode | null;
  instance?: SnapInstance;
}

export interface Text {
  t: 'text';
  value: string | FromProp;
}

/** Shown only when a property is set, or when it has one certain value. `not` turns that around. */
export interface If {
  t: 'if';
  prop: string;
  equals?: string;
  not?: boolean;
  child: El | Use | Slot;
}

/** A place each use fills with markup of its own, such as another icon. */
export interface Slot {
  t: 'slot';
  prop: string;
}

/** One use of a component. */
export interface Use {
  t: 'use';
  component: string;
  props: Array<[string, Value]>;
  slots: Array<[string, El | Use]>;
  /** Where this one sits, when the uses differ in place or size. */
  style: Decl[];
  layer: SnapNode | null;
}

export type Markup = El | Text | If | Use | Slot;

export interface PictureFile {
  /** Path in the download, or a data URL. */
  src: string;
  width: number;
  height: number;
}

/** Everything the markup needs from outside the snapshot. */
export interface Pictures {
  /** Artwork by layer id. */
  svg: Record<string, Artwork>;
  /** Bitmaps by picture key (see pictureKey). */
  image: Record<string, PictureFile>;
  /** Large artwork that is better kept in a file of its own, by layer id. */
  svgFile: Record<string, string>;
}

export const NO_PICTURES: Pictures = { svg: {}, image: {}, svgFile: {} };

type ImagePaint = Extract<SnapPaint, { kind: 'image' }>;

export function imagePaint(node: SnapNode): ImagePaint | null {
  for (let i = node.fills.length - 1; i >= 0; i--) {
    const p = node.fills[i];
    if (p.kind === 'image') return p;
  }
  return null;
}

/**
 * One key per picture file. A picture used by several layers is one file. A picture that was moved or corrected in Figma
 * looks like its layer and not like its file, so a layer without children is drawn as it is.
 */
export function pictureKey(node: SnapNode): string | null {
  const paint = imagePaint(node);
  if (!paint || node.kind === 'text') return null;
  if (!paint.hash || (paint.edited && node.children.length === 0)) return `layer:${node.id}`;
  return `file:${paint.hash}`;
}

export interface WantedPicture {
  key: string;
  /** The layer to export. */
  id: string;
  kind: 'svg' | 'image';
  hash?: string;
  /** The layer name, for the file. */
  name: string;
  /** The largest size it is shown at. */
  width: number;
  height: number;
}

/** What has to come from Figma before the code can be written: artwork as SVG, picture fills as files. */
export function picturesIn(root: SnapNode): WantedPicture[] {
  const out: WantedPicture[] = [];
  const visit = (node: SnapNode) => {
    if (isArtwork(node)) {
      const size = pictureSize(node);
      out.push({ key: node.id, id: node.id, kind: 'svg', name: node.name, width: size.width, height: size.height });
      return;
    }
    const key = pictureKey(node);
    const paint = imagePaint(node);
    if (key && paint) {
      const known = out.filter((w) => w.key === key)[0];
      if (known) {
        known.width = Math.max(known.width, node.width);
        known.height = Math.max(known.height, node.height);
      } else {
        const wanted: WantedPicture = { key, id: node.id, kind: 'image', name: node.name, width: node.width, height: node.height };
        if (key.indexOf('file:') === 0) wanted.hash = paint.hash;
        out.push(wanted);
      }
    }
    node.children.forEach(visit);
  };
  visit(root);
  return out;
}

export interface MarkupOptions extends CssOptions {
  /** Tailwind resets buttons, lists and links itself. */
  resets: boolean;
}

const el = (tag: string, over: Partial<El> = {}): El => ({ t: 'el', tag, attrs: [], decls: [], children: [], notes: [], layer: null, ...over });
const has = (decls: ReadonlyArray<Decl>, ...props: string[]) => decls.some((d) => props.indexOf(d[0]) !== -1);

/** What a browser adds to these elements and a design does not have. */
function resetDecls(tag: string, decls: Decl[], node: SnapNode): Decl[] {
  const out: Decl[] = [];
  if (tag === 'button' || tag === 'input' || tag === 'textarea') {
    if (!has(decls, 'padding')) out.push(['padding', '0']);
    if (!decls.some((d) => /^border(-top|-right|-bottom|-left)?$/.test(d[0]))) out.push(['border', '0']);
    if (!has(decls, 'background', 'background-color')) out.push(['background', 'transparent']);
    if (tag === 'button') {
      out.push(['cursor', 'pointer']);
      // A button centres its text, also where the design does not.
      if (textsIn(node).some((t) => t.sizing.horizontal !== 'hug' && t.text !== undefined && t.text.alignH === 'left')) out.push(['text-align', 'left']);
    }
  } else if (tag === 'ul' || tag === 'ol') {
    if (node.kind !== 'text') {
      if (!has(decls, 'padding')) out.push(['padding', '0']);
      out.push(['list-style', 'none']);
    }
  } else if (tag === 'a' && !has(decls, 'text-decoration')) {
    out.push(['text-decoration', 'none']);
  }
  return out;
}

const FIT: Record<string, string> = { fill: 'cover', crop: 'cover', fit: 'contain' };

/** Text with its line breaks kept, one element for each stretch that looks different. */
function textChildren(node: SnapNode, o: MarkupOptions, around: Around): Markup[] {
  const t = node.text;
  if (!t) return [];
  if (!t.runs) return [{ t: 'text', value: t.characters }];
  return t.runs.map((run): Markup => {
    const decls = runDecls(run, node, o);
    if (run.link && around.pressable === null && node.link === undefined) return el('a', { attrs: [['href', run.link]], decls: decls.concat(has(decls, 'text-decoration') ? [] : [['text-decoration', 'none']]), children: [{ t: 'text', value: run.characters }] });
    if (decls.length === 0) return { t: 'text', value: run.characters };
    return el('span', { decls, children: [{ t: 'text', value: run.characters }] });
  });
}

/** A text layer that is a list: one item per line. */
function listItems(children: Markup[]): Markup[] {
  const lines: Markup[][] = [[]];
  for (const child of children) {
    const text = child.t === 'text' ? child : child.t === 'el' && child.children[0] && child.children[0].t === 'text' ? child.children[0] : null;
    if (!text || typeof text.value !== 'string') continue;
    text.value.split(/\r\n|\r|\n|\u2028/).forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part === '') return;
      lines[lines.length - 1].push(child.t === 'el' ? { ...child, children: [{ t: 'text', value: part }] } : { t: 'text', value: part });
    });
  }
  return lines.filter((l) => l.length > 0).map((l) => el('li', { children: l }));
}

/** The element tree for a layer and everything in it. */
export function buildMarkup(root: SnapNode, pictures: Pictures, o: MarkupOptions): El {
  const headings = headingLevels(root);
  const css: CssOptions = { units: o.units, useVariables: o.useVariables, pictures: true };

  const build = (node: SnapNode, parent: SnapNode | null, around: Around): El => {
    const role = elementFor(node, around, headings);
    // A picture that Figma drew for us already has the layer's border, turn and opacity in it.
    const drawn = (pictureKey(node) || '').indexOf('layer:') === 0 && node.children.length === 0 && !!pictures.image[pictureKey(node) as string];
    const style = nodeStyle(node, parent, drawn ? { ...css, flat: true } : css);
    const attrs: Attr[] = role.attrs.slice();
    let decls = style.decls;
    let tag = role.tag;
    const notes = style.notes.slice();

    if (isArtwork(node)) return artwork(node, tag, decls, attrs, notes);

    const paint = imagePaint(node);
    const key = pictureKey(node);
    const file = key ? pictures.image[key] : undefined;
    const children: Markup[] = [];
    if (paint && key && !file) notes.push(`The picture on "${node.name}" could not be read. Export it and place it here.`);
    if (paint && file && paint.scaleMode === 'tile') {
      const size = paint.tile ? `${Math.round(file.width * paint.tile)}px auto` : 'auto';
      decls = decls.concat([['background-image', `url("${file.src}")`], ['background-repeat', 'repeat'], ['background-size', size]]);
    } else if (paint && file) {
      const fit = FIT[paint.scaleMode] || 'cover';
      const alone = node.children.length === 0 && (tag === 'div' || tag === 'span');
      if (alone) {
        // The layer is only a picture, so the picture takes its place.
        decls = decls.concat([['object-fit', fit]]);
        if (!drawn && paint.opacity < 1 && node.opacity === 1) decls.push(['opacity', String(paint.opacity)]);
        if (!has(decls, 'display') && !has(decls, 'position')) decls.push(['display', 'block']);
        return el('img', { attrs: [['src', file.src], ['alt', altFor(node)]], decls, notes, layer: node, instance: node.instance });
      }
      // Behind other layers: a picture that fills the box, under everything else in it. Its alt text stays empty unless someone wrote one.
      if (!has(decls, 'position')) decls = [['position', 'relative'] as Decl].concat(decls);
      decls = decls.concat([['isolation', 'isolate']]);
      const cover: Decl[] = [['position', 'absolute'], ['inset', '0'], ['z-index', '-1'], ['width', '100%'], ['height', '100%'], ['object-fit', fit]];
      const radius = decls.filter((d) => d[0] === 'border-radius')[0];
      if (radius) cover.push(['border-radius', 'inherit']);
      if (paint.opacity < 1) cover.push(['opacity', String(paint.opacity)]);
      children.push(el('img', { attrs: [['src', file.src], ['alt', node.alt || '']], decls: cover }));
    }

    if (around.pressable === null && tag !== 'button' && tag !== 'a' && isInput(node)) {
      const field = textsIn(node)[0];
      if (node.children.length === 1 && node.children[0] === field) return inputFor(node, field, decls, parent);
    }

    const inside: Around = {
      pressable: tag === 'button' ? 'button' : tag === 'a' ? 'a' : around.pressable,
      item: tag === 'ul',
      banner: around.banner || tag === 'header' || tag === 'footer',
    };
    if (node.kind === 'text') {
      const parts = textChildren(node, o, inside);
      children.push(...(tag === 'ul' || tag === 'ol' ? listItems(parts) : parts));
      if (tag === 'ul' || tag === 'ol') decls = decls.concat(has(decls, 'padding') ? [] : [['padding', '0 0 0 1.5em']], [['list-style', tag === 'ol' ? 'decimal' : 'disc']]);
    } else {
      const field = around.pressable === null && tag !== 'button' && tag !== 'a' && isInput(node) ? textsIn(node)[0] : null;
      for (const child of node.children) {
        if (child === field) children.push(inputFor(child, child, nodeStyle(child, node, css).decls, node));
        else children.push(build(child, node, inside));
      }
    }
    // A span is only a box when something makes it one.
    if (tag === 'span' && node.kind !== 'text' && !has(decls, 'display', 'position')) decls = decls.concat([['display', 'block']]);
    if ((tag === 'a' || tag === 'button') && !has(decls, 'display') && node.kind !== 'text') decls = decls.concat([['display', 'block']]);
    if (o.resets) decls = decls.concat(resetDecls(tag, decls, node));
    if (tag === 'li' && node.kind === 'text') tag = 'li';
    return el(tag, { attrs, decls, children, notes, layer: node, instance: node.instance });
  };

  /** A field: the text drawn in it is the hint a person reads before typing. */
  const inputFor = (box: SnapNode, field: SnapNode, decls: Decl[], _parent: SnapNode | null): El => {
    const hint = field.text ? field.text.characters.replace(/\s+/g, ' ').trim() : '';
    const long = /textarea|text area/i.test(box.name) || (field.text !== undefined && /\n/.test(field.text.characters));
    const look = box === field ? decls : decls.filter((d) => d[0] !== 'display' && d[0] !== 'align-items' && d[0] !== 'justify-content' && d[0] !== 'gap' && d[0] !== 'flex-direction').concat(nodeStyle(field, null, css).decls.filter((d) => /^(font|line-height|letter-spacing|text-|color)/.test(d[0])));
    const holder = box === field ? parentName(box) : box.name;
    const attrs: Array<[string, Value]> = long ? [] : [['type', inputType(box)]];
    attrs.push(['placeholder', hint], ['aria-label', holder || hint]);
    const clean = look.filter((d) => d[0] !== 'white-space' && d[0] !== 'text-overflow');
    return el(long ? 'textarea' : 'input', { attrs, decls: o.resets ? clean.concat(resetDecls('input', clean, box)) : clean, layer: box });
  };
  const names = new Map<string, string>();
  eachNode(root, (node, parent) => names.set(node.id, parent ? parent.name : ''));
  const parentName = (node: SnapNode) => names.get(node.id) || '';

  const artwork = (node: SnapNode, tag: string, decls: Decl[], attrs: Attr[], notes: string[]): El => {
    const size = pictureSize(node);
    const label = node.alt !== undefined ? node.alt : /logo|illustration|wordmark/i.test(node.name) ? altFor(node) : '';
    const link = attrs.filter((a) => a[0] === 'href')[0];
    let picture: El;
    const svg = pictures.svg[node.id];
    if (pictures.svgFile[node.id]) {
      picture = el('img', { attrs: [['src', pictures.svgFile[node.id]], ['alt', label]], decls: decls.concat(has(decls, 'position') ? [] : [['display', 'block']]), layer: node, instance: node.instance });
    } else if (svg) {
      const made = svgElement(svg, size.width, size.height);
      const extra: Decl[] = made.color ? [['color', made.color]] : [];
      const look: Attr[] = label ? [['role', 'img'], ['aria-label', label]] : [['aria-hidden', 'true']];
      picture = { ...made.el, attrs: (made.el.attrs as Array<[string, Value]>).concat(look), decls: decls.concat(extra), layer: node, instance: node.instance, notes };
    } else {
      notes.push(`The artwork "${node.name}" could not be read. Export it as SVG and place it here.`);
      return el(tag === 'li' ? 'li' : tag === 'span' ? 'span' : 'div', { decls: tag === 'span' && !has(decls, 'position') ? decls.concat([['display', 'block']]) : decls, notes, layer: node, instance: node.instance });
    }
    if (tag === 'a' && link) {
      const place = decls.filter((d) => !/^(width|height)$/.test(d[0]));
      return el('a', { attrs, decls: place.concat(has(place, 'position') ? [] : [['display', 'block']]), layer: node, instance: node.instance, children: [{ ...picture, decls: picture.decls.filter((d) => place.indexOf(d) === -1), instance: undefined }] });
    }
    return tag === 'li' ? el('li', { children: [picture] }) : picture;
  };

  return build(root, null, OUTSIDE);
}

/** Depth-first visit of the elements, children of a component's uses not included. */
export function eachEl(root: Markup, visit: (el: El) => void): void {
  if (root.t === 'el') {
    visit(root);
    root.children.forEach((c) => eachEl(c, visit));
  } else if (root.t === 'if') eachEl(root.child, visit);
}
