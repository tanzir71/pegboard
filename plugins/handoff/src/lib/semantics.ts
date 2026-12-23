// Which element a layer stands for. Only names and sizes that leave little doubt count; everything else stays a div,
// because a wrong element is worse for a screen reader than a plain one.
import { words } from '@ofp/shared';
import { eachNode, hasStroke, isArtwork, type SnapNode } from './snapshot';

export type Attr = [string, string];

export interface Element {
  tag: string;
  attrs: Attr[];
}

/** What is true around a layer, handed down the tree. */
export interface Around {
  /** Inside a button or a link: nothing that can be clicked, and only inline elements in a button. */
  pressable: 'button' | 'a' | null;
  /** A direct child of a list. */
  item: boolean;
  /** Inside a header or footer, which may not hold another. */
  banner: boolean;
}

export const OUTSIDE: Around = { pressable: null, item: false, banner: false };

/** The words of a layer, without the variant part Figma adds: "Type=Primary, State=Hover". */
function nameWords(node: SnapNode): string[] {
  const own = words(node.name.replace(/[\w ]+=[^,]*(,|$)/g, ' '));
  return node.instance ? own.concat(words(node.instance.name)) : own;
}

const has = (list: string[], ...any: string[]) => any.some((w) => list.indexOf(w) !== -1);
const last = (list: string[]) => list[list.length - 1] || '';

export function textsIn(node: SnapNode): SnapNode[] {
  const out: SnapNode[] = [];
  eachNode(node, (n) => {
    if (n.kind === 'text' && n.text && n.text.characters.trim() !== '') out.push(n);
  });
  return out;
}

export function isButton(node: SnapNode): boolean {
  if (node.kind !== 'frame') return false;
  const w = nameWords(node);
  if (!has(w, 'button', 'btn', 'cta') || has(w, 'group', 'buttons', 'row', 'bar', 'toolbar', 'stack')) return false;
  let nested = false;
  eachNode(node, (n) => {
    if (n !== node && n.kind === 'frame' && has(words(n.name), 'button', 'btn')) nested = true;
  });
  return !nested;
}

/** A box a person types into, drawn as a frame around its text. */
export function isInput(node: SnapNode): boolean {
  if (node.kind !== 'frame') return false;
  const w = nameWords(node);
  const named = has(w, 'input', 'textfield', 'textarea', 'textbox', 'searchbar') || (has(w, 'field') && has(w, 'text', 'search', 'email', 'password', 'form')) || (has(w, 'search') && has(w, 'bar', 'box'));
  if (!named || has(w, 'group', 'label', 'form', 'list')) return false;
  // Without a box of its own it is more likely the wrapper that also holds the label and the hint.
  return (node.fills.length > 0 || hasStroke(node)) && textsIn(node).length >= 1;
}

export function inputType(node: SnapNode): string {
  const w = nameWords(node).concat(textsIn(node).reduce((all: string[], t) => all.concat(words(t.name), words(t.text ? t.text.characters : '')), []));
  if (has(w, 'email', 'mail')) return 'email';
  if (has(w, 'password')) return 'password';
  if (has(w, 'search')) return 'search';
  if (has(w, 'phone', 'tel')) return 'tel';
  return 'text';
}

/** Repeated rows under a name such as "Features" or "Menu items". */
export function isList(node: SnapNode): boolean {
  if (node.kind !== 'frame' || (node.layout.mode !== 'column' && node.layout.mode !== 'row' && node.layout.mode !== 'grid')) return false;
  const kids = node.children;
  if (kids.length < 2 || kids.some((c) => c.absolute || c.kind === 'vector' || c.kind === 'line')) return false;
  const w = nameWords(node);
  if (has(w, 'list', 'ul', 'items')) return kids.every((c) => c.kind === kids[0].kind);
  // The same component three times or more is a list whatever it is called.
  const key = kids[0].instance ? kids[0].instance.key : '';
  if (kids.length >= 3 && key !== '' && kids.every((c) => c.instance !== undefined && c.instance.key === key)) return !kids.some(isButton);
  // So are "Feature 1", "Feature 2", "Feature 3".
  const stem = (c: SnapNode) => c.name.replace(/[\s_-]*\d+$/, '').toLowerCase();
  return kids.length >= 3 && stem(kids[0]) !== '' && kids.every((c) => c.kind === 'frame' && stem(c) === stem(kids[0]) && /\d$/.test(c.name));
}

/** Text that reads as words. "$12" and "4.8" are large on many designs without being headings. */
const isWording = (text: string) => /[^\W\d_]{2,}|[^\u0000-\u024f]{2,}/.test(text);

/**
 * The heading level of each text layer that is one. A level in the name or the text style ("H2", "Heading/3") counts first.
 * The rest are ranked by size: clearly larger than the text people read, or named a title.
 */
export function headingLevels(root: SnapNode): Map<string, number> {
  const out = new Map<string, number>();
  const sizes = new Map<number, number>();
  const texts: SnapNode[] = [];
  const visit = (node: SnapNode) => {
    if (node.kind === 'text' && node.text) {
      sizes.set(node.text.fontSize, (sizes.get(node.text.fontSize) || 0) + node.text.characters.length);
      texts.push(node);
      return;
    }
    // A label on a button or in a field is never a heading, and neither is anything on a link.
    if (node !== root && (isButton(node) || isInput(node) || node.link || node.goesTo)) return;
    node.children.forEach(visit);
  };
  visit(root);
  if (texts.length < 2) return out;
  let body = 0;
  let most = 0;
  sizes.forEach((count, size) => {
    if (count > most || (count === most && size < body)) {
      most = count;
      body = size;
    }
  });
  const ranked: Array<{ node: SnapNode; size: number }> = [];
  for (const node of texts) {
    const t = node.text;
    if (!t || t.list || t.characters.length > 160 || !isWording(t.characters) || node.link || node.goesTo) continue;
    const label = `${node.name} ${t.style || ''}`;
    const explicit = /\bh([1-6])\b/i.exec(label) || /\bheading[\s/_-]*([1-6])\b/i.exec(label);
    if (explicit) {
      out.set(node.id, Number(explicit[1]));
      continue;
    }
    const w = words(label);
    const named = has(w, 'title', 'heading', 'headline', 'display') && !has(w, 'subtitle', 'sub', 'caption', 'eyebrow');
    if (t.fontSize >= body * 1.25 || (named && t.fontSize >= body)) ranked.push({ node, size: t.fontSize });
  }
  // A page starts at h1. A part of a page starts at h2, so it can be pasted under the title of one.
  const page = root.type === 'FRAME' && root.width >= 320 && root.height >= 560;
  const steps = ranked.map((r) => r.size).filter((s, i, all) => all.indexOf(s) === i).sort((a, b) => b - a);
  const top = page ? 1 : 2;
  let titled = false;
  for (const { node, size } of ranked) {
    let level = Math.min(6, top + steps.indexOf(size));
    // One h1 to a page.
    if (level === 1 && titled) level = 2;
    if (level === 1) titled = true;
    out.set(node.id, level);
  }
  return out;
}

const slug = (name: string) => words(name).join('-') || 'page';

/** The element for a layer, with the attributes that belong to its role. */
export function elementFor(node: SnapNode, around: Around, headings: Map<string, number>): Element {
  const w = nameWords(node);
  const plain = around.pressable === 'button' ? 'span' : around.item ? 'li' : 'div';
  const href = node.link || (node.goesTo ? `#${slug(node.goesTo)}` : '');
  const canPress = around.pressable === null;
  // An icon with nothing to read needs a name for people who cannot see it.
  const label = (): Attr[] => (textsIn(node).length === 0 ? [['aria-label', node.alt || node.name.split('/').pop()?.trim() || 'Button']] : []);

  if (node.kind === 'text') {
    if (canPress && (href !== '' || last(words(node.name)) === 'link')) return { tag: 'a', attrs: [['href', href || '#']] };
    if (around.pressable !== null) return { tag: 'span', attrs: [] };
    if (node.text && node.text.list) return { tag: node.text.list === 'ordered' ? 'ol' : 'ul', attrs: [] };
    const level = headings.get(node.id);
    if (level) return { tag: `h${level}`, attrs: [] };
    return { tag: around.item ? 'li' : 'p', attrs: [] };
  }
  if (canPress && isButton(node)) return href !== '' ? { tag: 'a', attrs: ([['href', href]] as Attr[]).concat(label()) } : { tag: 'button', attrs: ([['type', 'button']] as Attr[]).concat(label()) };
  if (canPress && href !== '') return { tag: 'a', attrs: ([['href', href]] as Attr[]).concat(label()) };
  if (node.kind !== 'frame' || isArtwork(node)) return { tag: plain, attrs: [] };
  if (canPress && last(words(node.name)) === 'link' && textsIn(node).length > 0) return { tag: 'a', attrs: [['href', '#']] };
  if (around.pressable !== null) return { tag: plain, attrs: [] };
  if (isList(node)) return { tag: 'ul', attrs: [] };
  if (around.item) return { tag: 'li', attrs: [] };
  if (has(w, 'nav', 'navbar', 'navigation', 'breadcrumb', 'breadcrumbs')) return { tag: 'nav', attrs: [] };
  // "Header" inside a card is a row of the card. A banner runs across the top of something wide.
  if (!around.banner && node.width >= 320 && has(words(node.name), 'header')) return { tag: 'header', attrs: [] };
  if (!around.banner && node.width >= 320 && has(words(node.name), 'footer')) return { tag: 'footer', attrs: [] };
  if (has(w, 'main') && node.width >= 320) return { tag: 'main', attrs: [] };
  if (has(w, 'sidebar', 'aside')) return { tag: 'aside', attrs: [] };
  if (last(words(node.name)) === 'section' && textsIn(node).length > 0) return { tag: 'section', attrs: [] };
  return { tag: plain, attrs: [] };
}

/** What a picture shows: the note on the layer, or its name when that says more than "image 12". */
export function altFor(node: SnapNode): string {
  if (node.alt !== undefined) return node.alt;
  const name = node.name.split('/').pop() || '';
  const w = words(name).filter((x) => !/^\d+$/.test(x) && ['image', 'img', 'picture', 'photo', 'rectangle', 'frame', 'ellipse', 'group', 'mask', 'vector', 'unsplash', 'placeholder', 'fill', 'bg', 'background'].indexOf(x) === -1);
  return w.length > 0 ? name.trim() : '';
}
