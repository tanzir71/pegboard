// Finds the components in a design and writes each of them once. Instances of the same component are laid over each
// other: what they share becomes the component, and what differs becomes a property. A text or a picture turns into a
// string, a layer that is only sometimes there into a condition, a variant into a class map, and a swapped icon into a slot.
import { camelCase } from '@ofp/shared';
import type { Decl } from './css';
import type { El, FromProp, If, Markup, Slot, Use, Value } from './markup';
import { componentName } from './names';
import type { SnapInstance, SnapNode } from './snapshot';

export interface PropDef {
  name: string;
  type: 'text' | 'boolean' | 'variant' | 'slot';
  /** Variant: every value the uses have. */
  values: string[];
  optional: boolean;
}

export interface Component {
  name: string;
  props: PropDef[];
  body: El;
  /** The uses say where they sit, through a style property. */
  placed: boolean;
  uses: number;
}

export interface Program {
  body: El | Use;
  components: Component[];
}

type Item = { i: number; m: Markup };
type Assigned = Array<Record<string, Value | El | Use | undefined>>;

/** Words that mean something else in one of the languages the code is written in. */
const RESERVED = ['class', 'style', 'key', 'ref', 'default', 'for', 'if', 'else', 'switch', 'case', 'new', 'delete', 'return', 'const', 'let', 'var', 'function', 'import', 'export', 'in', 'is', 'slot', 'children', 'props', 'this', 'true', 'false', 'null', 'void', 'typeof', 'with', 'while', 'do', 'try', 'catch', 'enum', 'extends', 'super', 'static', 'yield', 'await', 'id', 'styles'];
/** Where a use sits. These never belong to the component itself when they differ. */
const PLACE = ['position', 'left', 'top', 'right', 'bottom', 'flex', 'align-self', 'flex-shrink', 'margin-left', 'margin-top', 'grid-column', 'grid-row', 'transform-origin', 'transform'];
const SIZE = ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height'];

/** "True" and "False" are how Figma writes a yes or no variant. */
function variantValue(value: string | boolean): string | boolean {
  if (typeof value === 'boolean') return value;
  if (/^(true|yes)$/i.test(value)) return true;
  if (/^(false|no)$/i.test(value)) return false;
  return value;
}

const keys = new WeakMap<object, string>();
/** Everything that is written for a piece of markup, as one string. Ids inside artwork count as equal. */
export function markupKey(m: Markup): string {
  const known = keys.get(m);
  if (known !== undefined) return known;
  let key: string;
  if (m.t === 'el') key = `<${m.tag}|${JSON.stringify(m.attrs).replace(/art-\d+/g, 'art')}|${JSON.stringify(m.decls)}|${m.by ? JSON.stringify(m.by) : ''}>${m.children.map(markupKey).join('')}</>`;
  else if (m.t === 'use') key = `<${m.component}|${JSON.stringify(m.props)}|${JSON.stringify(m.style)}>${m.slots.map((s) => s[0] + markupKey(s[1])).join('')}</>`;
  else if (m.t === 'if') key = `?${m.prop}${m.equals || ''}${m.not ? '!' : ''}${markupKey(m.child)}`;
  else if (m.t === 'slot') key = `#${m.prop}`;
  else key = JSON.stringify(m.value);
  keys.set(m, key);
  return key;
}

const allSame = <T>(list: T[], key: (item: T) => string) => list.every((x) => key(x) === key(list[0]));
const get = (decls: ReadonlyArray<Decl>, prop: string) => decls.filter((d) => d[0] === prop)[0];

class Draft {
  defs: PropDef[] = [];
  assigned: Assigned;
  constructor(readonly instances: SnapInstance[]) {
    this.assigned = instances.map(() => ({}));
  }

  /** A property with these values. The same name with the same values is the same property. */
  add(wanted: string, type: PropDef['type'], values: Array<{ i: number; v: Value | El | Use }>): string {
    let base = camelCase(wanted).replace(/^[^A-Za-z]+/, '');
    if (base === '' || base.length > 40) base = type === 'text' ? 'text' : type === 'slot' ? 'icon' : 'option';
    if (RESERVED.indexOf(base) !== -1) base = `${base}Value`;
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : `${base}${n}`;
      const def = this.defs.filter((d) => d.name === name)[0];
      if (def) {
        const same = def.type === type && type !== 'slot' && values.every(({ i, v }) => this.assigned[i][name] === undefined || this.assigned[i][name] === v);
        if (!same) continue;
      } else {
        this.defs.push({ name, type, values: [], optional: false });
      }
      for (const { i, v } of values) this.assigned[i][name] = v;
      return name;
    }
  }

  variant(name: string): string {
    const values: Array<{ i: number; v: Value }> = [];
    this.instances.forEach((inst, i) => {
      const p = inst.props.filter((x) => x.type === 'variant' && x.name === name)[0];
      if (p) values.push({ i, v: variantValue(p.value) });
    });
    return this.add(name, 'variant', values);
  }

  /** The variant properties that differ between these instances. */
  varying(who: number[]): string[] {
    const first = this.instances[who[0]];
    return first.props.filter((p) => p.type === 'variant' && who.some((i) => this.valueOf(i, p.name) !== String(variantValue(p.value)))).map((p) => p.name);
  }

  valueOf(i: number, name: string): string {
    const p = this.instances[i].props.filter((x) => x.name === name && x.type === 'variant')[0];
    return p ? String(variantValue(p.value)) : '';
  }
}

/** The fewest properties that decide which of the values an instance has. Null when they do not decide it. */
function decidedBy(names: string[], who: number[], valueOf: (i: number, name: string) => string, keyOf: (i: number) => string): string[] | null {
  const few = names.slice(0, 5);
  const sets: string[][] = [];
  for (let mask = 1; mask < 1 << few.length; mask++) sets.push(few.filter((_n, b) => (mask & (1 << b)) !== 0));
  sets.sort((a, b) => a.length - b.length);
  for (const set of sets) {
    const seen: Record<string, string> = {};
    const ok = who.every((i) => {
      const at = set.map((n) => valueOf(i, n)).join(' ');
      if (seen[at] === undefined) seen[at] = keyOf(i);
      return seen[at] === keyOf(i);
    });
    if (ok) return set;
  }
  return null;
}

type Els = Array<{ i: number; m: El }>;

function mergeDecls(items: Array<{ i: number; decls: Decl[] }>, d: Draft): { decls: Decl[]; by?: El['by'] } | null {
  const keyOf = (x: { decls: Decl[] }) => JSON.stringify(x.decls);
  if (allSame(items, keyOf)) return { decls: items[0].decls };
  const who = items.map((x) => x.i);
  const at: Record<number, Decl[]> = {};
  for (const x of items) at[x.i] = x.decls;
  const set = decidedBy(d.varying(who), who, (i, n) => d.valueOf(i, n), (i) => JSON.stringify(at[i]));
  if (!set) return null;
  const shared = items[0].decls.filter((decl) => items.every((x) => (get(x.decls, decl[0]) || [])[1] === decl[1]));
  const cases: Record<string, Decl[]> = {};
  for (const x of items) cases[set.map((n) => d.valueOf(x.i, n)).join(' ')] = x.decls.filter((decl) => shared.indexOf(decl) === -1 && !shared.some((s) => s[0] === decl[0]));
  return { decls: shared, by: { props: set.map((n) => d.variant(n)), cases } };
}

const sourceId = (layer: SnapNode) => layer.id.split(';').pop() || layer.id;
const layerOf = (m: Markup): SnapNode | null => (m.t === 'el' || m.t === 'use' ? m.layer : null);

/** Line children up between instances. Some have layers the others hide, so position alone is not enough. */
function align(items: Els): Array<{ items: Item[] }> {
  if (allSame(items, (x) => x.m.children.map((c) => (c.t === 'el' ? c.tag : c.t)).join())) return items[0].m.children.map((_c, at) => ({ items: items.map(({ i, m }) => ({ i, m: m.children[at] })) }));
  const ways: Array<(m: Markup) => string> = [
    (m) => (layerOf(m) ? sourceId(layerOf(m) as SnapNode) : m.t),
    (m) => (layerOf(m) ? `${(layerOf(m) as SnapNode).name}|${(layerOf(m) as SnapNode).kind}` : m.t),
    (m) => (layerOf(m) ? (layerOf(m) as SnapNode).kind : m.t),
  ];
  let best: string[] | null = null;
  let bestLists: string[][] = [];
  for (const way of ways) {
    const lists = items.map(({ m }) => {
      const seen: Record<string, number> = {};
      return m.children.map((c) => {
        const key = way(c);
        seen[key] = (seen[key] || 0) + 1;
        return `${key}#${seen[key]}`;
      });
    });
    const union = lists.slice().sort((a, b) => b.length - a.length)[0].slice();
    for (const list of lists) {
      list.forEach((key, at) => {
        if (union.indexOf(key) === -1) union.splice(at === 0 ? 0 : union.indexOf(list[at - 1]) + 1, 0, key);
      });
    }
    if (!best || union.length < best.length) {
      best = union;
      bestLists = lists;
    }
  }
  return (best || []).map((key) => {
    const found: Item[] = [];
    items.forEach(({ i, m }, at) => {
      const place = bestLists[at].indexOf(key);
      if (place !== -1) found.push({ i, m: m.children[place] });
    });
    return { items: found };
  });
}

/** A name for a property that comes from a layer. Text layers often carry their own text as a name, which says nothing. */
function nameFor(items: Item[], parent: SnapNode | null): string {
  const layers = items.map((x) => layerOf(x.m) || parent).filter((l): l is SnapNode => l !== null);
  if (layers.length === 0 || !allSame(layers, (l) => l.name)) return '';
  const text = layers[0].text;
  return text && text.characters === layers[0].name ? '' : layers[0].name.split('/').pop() || '';
}

function condition(all: number[], present: Item[], d: Draft): Omit<If, 'child'> {
  const has = (i: number) => present.some((x) => x.i === i);
  const layer = layerOf(present[0].m);
  const flags = (name: string) => all.every((i) => d.instances[i].props.some((p) => p.type === 'boolean' && p.name === name && p.value === has(i)));
  const named = layer && layer.refs && layer.refs.visible;
  const boolean = named && flags(named) ? named : d.instances[all[0]].props.filter((p) => p.type === 'boolean' && flags(p.name)).map((p) => p.name)[0];
  if (boolean) return { t: 'if', prop: d.add(boolean, 'boolean', all.map((i) => ({ i, v: has(i) }))) };
  for (const name of d.varying(all)) {
    const yes = all.filter(has).map((i) => d.valueOf(i, name));
    const no = all.filter((i) => !has(i)).map((i) => d.valueOf(i, name));
    if (yes.some((v) => no.indexOf(v) !== -1)) continue;
    const one = (list: string[]) => list.every((v) => v === list[0]);
    if (one(yes)) return { t: 'if', prop: d.variant(name), equals: yes[0] };
    if (one(no)) return { t: 'if', prop: d.variant(name), equals: no[0], not: true };
  }
  return { t: 'if', prop: d.add(`show ${nameFor(present, null) || 'part'}`, 'boolean', all.map((i) => ({ i, v: has(i) }))) };
}

const isArt = (m: Markup) => m.t === 'el' && (m.tag === 'svg' || (m.tag === 'img' && m.layer !== null && m.attrs.some((a) => a[0] === 'src' && /\.svg$|^data:image\/svg/.test(String(a[1])))));

/** One piece of markup that stands for all of these, or null when they have too little in common. */
function merge(items: Item[], parent: SnapNode | null, d: Draft): Markup | null {
  const first = items[0].m;
  if (allSame(items, (x) => markupKey(x.m))) return first;

  if (first.t === 'text') {
    const values: Array<{ i: number; v: string }> = [];
    for (const { i, m } of items) {
      if (m.t !== 'text' || typeof m.value !== 'string') return null;
      values.push({ i, v: m.value });
    }
    const bound = parent && parent.refs && parent.refs.text;
    return { t: 'text', value: { prop: d.add(bound || nameFor(items, parent) || 'label', 'text', values) } };
  }

  const slot = (): Slot | null => {
    if (!items.every(({ m }) => isArt(m) || (layerOf(m) !== null && (layerOf(m) as SnapNode).instance !== undefined))) return null;
    const layer = layerOf(first);
    const name = (layer && layer.refs && layer.refs.swap) || nameFor(items, parent) || 'icon';
    return { t: 'slot', prop: d.add(name, 'slot', items.map(({ i, m }) => ({ i, v: m as El | Use }))) };
  };

  if (first.t === 'use') {
    const uses: Array<{ i: number; m: Use }> = [];
    for (const { i, m } of items) {
      if (m.t !== 'use' || m.component !== first.component || JSON.stringify(m.style) !== JSON.stringify(first.style) || m.props.map((p) => p[0]).join() !== first.props.map((p) => p[0]).join()) return slot();
      if (m.slots.map((s) => s[0]).join() !== first.slots.map((s) => s[0]).join()) return slot();
      uses.push({ i, m });
    }
    const props = first.props.map(([name, value], at): [string, Value] => {
      if (allSame(uses, (x) => JSON.stringify(x.m.props[at][1]))) return [name, value];
      const type = typeof value === 'boolean' ? 'boolean' : 'text';
      const own = nameFor(items, null);
      return [name, { prop: d.add(uses.length > 0 && own && camelCase(own) !== camelCase(first.component) ? `${own} ${name}` : name, type, uses.map((x) => ({ i: x.i, v: x.m.props[at][1] }))) }];
    });
    const slots = first.slots.map(([name, value], at): [string, El | Use] | null => {
      const inner = merge(uses.map((x) => ({ i: x.i, m: x.m.slots[at][1] })), parent, d);
      return inner && (inner.t === 'el' || inner.t === 'use') ? [name, inner] : value && inner === null ? null : [name, { t: 'el', tag: 'span', attrs: [], decls: [['display', 'contents']], children: [inner as Markup], notes: [], layer: null }];
    });
    if (slots.some((s) => s === null)) return slot();
    return { ...first, props, slots: slots as Use['slots'] };
  }

  if (first.t !== 'el') return null;
  if (items.some((x) => isArt(x.m))) return slot();
  const els: Els = [];
  for (const { i, m } of items) {
    if (m.t !== 'el' || m.tag !== first.tag || m.attrs.map((a) => a[0]).join() !== first.attrs.map((a) => a[0]).join()) return slot();
    els.push({ i, m });
  }
  const mark = { defs: d.defs.slice(), assigned: d.assigned.map((a) => ({ ...a })) };
  const undo = () => {
    d.defs = mark.defs;
    d.assigned = mark.assigned;
    return slot();
  };
  const style = mergeDecls(els.map((x) => ({ i: x.i, decls: x.m.decls })), d);
  if (!style) return undo();
  const merged = mergeInside(els, d);
  return merged ? { ...first, ...merged, ...style, by: style.by } : undo();
}

/** Artwork that changes with a variant, such as a tick and a cross, is part of the component: one of each, shown in turn. */
function perVariant(items: Item[], d: Draft): If[] | null {
  if (!items.every((x) => isArt(x.m)) || allSame(items, (x) => markupKey(x.m))) return null;
  const who = items.map((x) => x.i);
  const keyOf = (i: number) => markupKey(items.filter((x) => x.i === i)[0].m);
  const set = decidedBy(d.varying(who), who, (i, n) => d.valueOf(i, n), keyOf);
  if (!set || set.length !== 1) return null;
  const seen: string[] = [];
  const out: If[] = [];
  for (const { i, m } of items) {
    const value = d.valueOf(i, set[0]);
    if (seen.indexOf(value) !== -1) continue;
    seen.push(value);
    out.push({ t: 'if', prop: '', equals: value, child: m as El });
  }
  const prop = d.variant(set[0]);
  return out.map((x) => ({ ...x, prop }));
}

const ATTR_WORDS: Record<string, string> = { src: 'Src', alt: 'Alt', href: 'Href', placeholder: 'Placeholder', 'aria-label': 'Label' };

/** Attributes and children of elements that are already known to be the same kind. */
function mergeInside(els: Els, d: Draft): Pick<El, 'attrs' | 'children' | 'notes' | 'layer'> | null {
  const first = els[0].m;
  const layer = first.layer;
  const attrs = first.attrs.map(([name, value], at): [string, Value] => {
    if (allSame(els, (x) => JSON.stringify(x.m.attrs[at][1]))) return [name, value];
    return [name, { prop: d.add(`${nameFor(els, null)} ${ATTR_WORDS[name] || name}`, 'text', els.map((x) => ({ i: x.i, v: x.m.attrs[at][1] }))) }];
  });
  const all = els.map((x) => x.i);
  const children: Markup[] = [];
  for (const { items } of align(els)) {
    const either = items.length === els.length ? perVariant(items, d) : null;
    if (either) {
      children.push(...either);
      continue;
    }
    const made = merge(items, layer, d);
    if (!made) return null;
    if (items.length === els.length) children.push(made);
    else if (made.t === 'text' || made.t === 'if') return null;
    else children.push({ ...condition(all, items, d), child: made });
  }
  // Text layers are often called after their own text. Inside a component that text is only one of many.
  const only = children[0];
  const own = children.length === 1 && only.t === 'text' && typeof only.value === 'object' && layer && nameFor(els, null) === '' ? { ...layer, name: only.value.prop } : layer;
  return { attrs, children, notes: first.notes, layer: own };
}

function breaksLines(m: Markup, d: Draft): boolean {
  const prop = m.t === 'text' && typeof m.value === 'object' ? m.value.prop : null;
  return prop !== null && d.assigned.some((a) => typeof a[prop] === 'string' && /[\r\n\u2028]/.test(a[prop] as string));
}

/** A line break inside a property is a character, not a tag, so the element has to keep it. */
function keepBreaks(m: Markup, d: Draft): Markup {
  if (m.t === 'if') return { ...m, child: keepBreaks(m.child, d) as El | Use | Slot };
  if (m.t !== 'el') return m;
  const children = m.children.map((c) => keepBreaks(c, d));
  if (!children.some((c) => breaksLines(c, d))) return { ...m, children };
  const nowrap = get(m.decls, 'white-space');
  return { ...m, children, decls: m.decls.filter((x) => x !== nowrap).concat([['white-space', nowrap ? 'pre' : 'pre-line']]) };
}

interface Built {
  component: Component;
  uses: Use[];
}

function build(name: string, list: El[]): Built | null {
  const d = new Draft(list.map((el) => el.instance as SnapInstance));
  const first = list[0];
  if (!list.every((el) => el.tag === first.tag && el.attrs.map((a) => a[0]).join() === first.attrs.map((a) => a[0]).join())) return null;
  // Different artwork under one component name is a set of icons, not one icon with properties.
  if (isArt(first) && !allSame(list, (el) => markupKey({ ...el, decls: [] }))) return null;

  const own: Decl[][] = list.map(() => []);
  const places: Decl[][] = list.map(() => []);
  const differs = (prop: string) => !allSame(list, (el) => (get(el.decls, prop) || [])[1] || '');
  const who = list.map((_el, i) => i);
  const sizeByVariant = (prop: string) => decidedBy(d.varying(who), who, (i, n) => d.valueOf(i, n), (i) => (get(list[i].decls, prop) || [])[1] || '') !== null;
  const moved = PLACE.filter(differs).concat(SIZE.filter((p) => differs(p) && !sizeByVariant(p)));
  list.forEach((el, i) => el.decls.forEach((decl) => (moved.indexOf(decl[0]) !== -1 ? places : own)[i].push(decl)));

  const style = mergeDecls(own.map((decls, i) => ({ i, decls })), d);
  if (!style) return null;
  const inside = mergeInside(list.map((m, i) => ({ i, m })), d);
  if (!inside) return null;
  // The component carries its own name, whatever this one instance was called.
  const layer = first.layer ? { ...first.layer, name } : null;
  const body = keepBreaks({ ...first, ...inside, layer, decls: style.decls, by: style.by, instance: undefined }, d) as El;

  const props = d.defs;
  for (const def of props) {
    def.optional = d.assigned.some((a) => a[def.name] === undefined);
    if (def.type !== 'variant') continue;
    const seen: string[] = [];
    for (const a of d.assigned) if (a[def.name] !== undefined && seen.indexOf(String(a[def.name])) === -1) seen.push(String(a[def.name]));
    def.values = seen;
    // Two values of yes and no are simply a boolean.
    if (d.assigned.every((a) => a[def.name] === undefined || typeof a[def.name] === 'boolean')) def.type = 'boolean';
  }
  const uses = list.map((el, i): Use => {
    const given = props.filter((p) => d.assigned[i][p.name] !== undefined);
    return {
      t: 'use',
      component: name,
      props: given.filter((p) => p.type !== 'slot').map((p): [string, Value] => [p.name, d.assigned[i][p.name] as Value]),
      slots: given.filter((p) => p.type === 'slot').map((p): [string, El | Use] => [p.name, d.assigned[i][p.name] as El | Use]),
      style: places[i],
      layer: el.layer,
    };
  });
  return { component: { name, props, body, placed: places.some((p) => p.length > 0), uses: list.length }, uses };
}

const heightOf = (m: Markup): number => (m.t === 'el' ? 1 + m.children.reduce((h, c) => Math.max(h, heightOf(c)), 0) : 1);

/** Turn repeated instances into components. `taken` are names that are already in use, such as the page's own. */
export function findComponents(root: El, taken: string[]): Program {
  const components: Component[] = [];
  const names = taken.slice();
  const groups: Array<{ key: string; name: string; height: number }> = [];
  const visit = (m: Markup, top: boolean) => {
    if (m.t !== 'el') return;
    if (m.instance && !top) {
      const known = groups.filter((g) => g.key === (m.instance as SnapInstance).key)[0];
      if (known) known.height = Math.max(known.height, heightOf(m));
      else groups.push({ key: m.instance.key, name: m.instance.name, height: heightOf(m) });
    }
    m.children.forEach((c) => visit(c, false));
  };
  visit(root, true);
  // Small ones first, so a component that holds others is built from uses of them.
  groups.sort((a, b) => a.height - b.height);

  for (const group of groups) {
    const list: El[] = [];
    const collect = (m: Markup, top: boolean) => {
      if (m.t !== 'el') return;
      if (!top && m.instance && m.instance.key === group.key) list.push(m);
      m.children.forEach((c) => collect(c, false));
    };
    collect(root, true);
    if (list.length < 2) continue;
    let name = componentName(group.name);
    for (let n = 2; names.indexOf(name) !== -1; n++) name = `${componentName(group.name)}${n}`;
    let members = list;
    let built = build(name, list);
    if (!built) {
      // Some of them were changed by hand. Keep the largest set that still fits together and leave the rest as they are.
      const sets: El[][] = [];
      for (const el of list) {
        const home = sets.filter((s) => build(name, s.concat([el])) !== null)[0];
        if (home) home.push(el);
        else sets.push([el]);
      }
      members = sets.sort((a, b) => b.length - a.length)[0];
      if (members.length < 2) continue;
      built = build(name, members);
      if (!built) continue;
    }
    names.push(name);
    components.push(built.component);
    const made = built.uses;
    const swap = (m: Markup): Markup => {
      if (m.t !== 'el') return m;
      const at = members.indexOf(m);
      if (at !== -1) return made[at];
      const children = m.children.map(swap);
      // The markup of an element that changed inside has to be read again.
      return children.some((c, i) => c !== m.children[i]) ? { ...m, children } : m;
    };
    root = swap(root) as El;
  }
  return { body: root, components: components.filter((c) => usesOf(c.name, root, components) > 0) };
}

function usesOf(name: string, root: Markup, components: Component[]): number {
  let count = 0;
  const visit = (m: Markup) => {
    if (m.t === 'use') {
      if (m.component === name) count++;
      m.slots.forEach((s) => visit(s[1]));
    } else if (m.t === 'if') visit(m.child);
    else if (m.t === 'el') m.children.forEach(visit);
  };
  visit(root);
  components.forEach((c) => visit(c.body));
  return count;
}

type Env = Record<string, Value | El | Use | undefined>;
const isProp = (v: Value): v is FromProp => typeof v === 'object';

/** The page with every component written out, as the browser ends up showing it. */
export function expand(program: Program): El {
  const value = (v: Value, env: Env): Value => (isProp(v) ? ((env[v.prop] as Value | undefined) ?? '') : v);
  const open = (m: Markup, env: Env): Markup[] => {
    if (m.t === 'text') return [{ t: 'text', value: value(m.value, env) as string }];
    if (m.t === 'slot') return env[m.prop] ? open(env[m.prop] as El | Use, env) : [];
    if (m.t === 'if') {
      const v = env[m.prop];
      const on = m.equals === undefined ? v === true : String(v) === m.equals;
      return on !== (m.not === true) ? open(m.child, env) : [];
    }
    if (m.t === 'use') {
      const c = program.components.filter((x) => x.name === m.component)[0];
      if (!c) return [];
      const inner: Env = {};
      for (const [name, v] of m.props) inner[name] = value(v, env);
      for (const [name, v] of m.slots) inner[name] = open(v, env)[0] as El | Use;
      const made = open(c.body, inner)[0] as El;
      return [{ ...made, layer: m.layer, decls: made.decls.filter((d) => !m.style.some((s) => s[0] === d[0])).concat(m.style) }];
    }
    const by = m.by;
    const extra = by ? by.cases[by.props.map((p) => String(env[p])).join(' ')] || [] : [];
    const children: Markup[] = [];
    for (const c of m.children) children.push(...open(c, env));
    return [{ ...m, by: undefined, decls: m.decls.concat(extra), attrs: m.attrs.map(([n, v]): [string, Value] => [n, value(v, env)]), children }];
  };
  return open(program.body, {})[0] as El;
}
