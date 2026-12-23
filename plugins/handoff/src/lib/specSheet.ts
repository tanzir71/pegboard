// The spec sheet, pure side: what a component is made of, what can be set on it, the styles it stands on, its layout
// and its states, put together as boxes. The panel draws the boxes small and the sandbox builds the same ones for real.
import { rgbToHex, words as nameWords, type RGBA } from '@ofp/shared';
import { arrange, at, board, column, copy, rect, row, textWidth, words, type Box, type WordOptions } from './boxes';
import { collectColours, collectTextStyles, planSpecs, readableOn } from './specs';
import { eachNode, hasImageFill, hasStroke, isArtwork, layoutLabel, round2, sidesEqual, topSolid, type SnapNode, type SnapPaint, type SnapVariable } from './snapshot';

/** One picture of the component: which component to place, what to set on it, and how it looks now. */
export interface DocPicture {
  id: string;
  props?: Record<string, string | boolean>;
  drawing: SnapNode;
}

export interface DocOption {
  label: string;
  /** Null when this value cannot be shown on its own, such as a variant that does not exist. */
  picture: DocPicture | null;
}

export interface DocProperty {
  name: string;
  type: 'variant' | 'boolean' | 'text' | 'swap' | 'slot';
  /** What it is set to when nobody touches it. */
  value: string;
  options: DocOption[];
  /** Options that were left out because there are too many to show. */
  more: number;
}

export interface ComponentDoc {
  name: string;
  /** COMPONENT_SET, COMPONENT or FRAME. */
  type: string;
  description: string;
  base: DocPicture;
  properties: DocProperty[];
  variables: SnapVariable[];
  /** Variants in the set. 0 when there is no set. */
  variants: number;
}

export type SheetSection = 'anatomy' | 'properties' | 'styles' | 'layout' | 'states';
export const SHEET_SECTIONS: ReadonlyArray<{ value: SheetSection; label: string }> = [
  { value: 'anatomy', label: 'Anatomy' },
  { value: 'properties', label: 'Properties' },
  { value: 'styles', label: 'Styles and variables' },
  { value: 'layout', label: 'Spacing and layout' },
  { value: 'states', label: 'States' },
];

export interface SheetOptions {
  sections: SheetSection[];
  /** Marker and measure colour, "#RRGGBB". */
  colour: string;
}

export interface SheetTheme {
  name: 'Light' | 'Dark';
  ground: string;
  ink: string;
  muted: string;
  line: string;
  board: string;
}

export const LIGHT: SheetTheme = { name: 'Light', ground: '#FFFFFF', ink: '#12181F', muted: '#5B6470', line: '#E1E5EA', board: '#F5F6F8' };
export const DARK: SheetTheme = { name: 'Dark', ground: '#12181F', ink: '#F5F6F8', muted: '#9AA3AF', line: '#2C3540', board: '#1D252E' };

const MIN_WIDTH = 880;
const PIN = 20;
const MAX_PARTS = 14;
const MAX_ROWS = 40;

// ---------------------------------------------------------------- light and dark

export interface ModePair {
  collection: string;
  light: string;
  dark: string;
}

/** The collections among these variables that have a light and a dark mode. */
export function modePairs(variables: ReadonlyArray<SnapVariable>): ModePair[] {
  const out: ModePair[] = [];
  for (const v of variables) {
    if (out.some((p) => p.collection === v.collectionId)) continue;
    const light = v.modes.filter((m) => /light|day/i.test(m.name))[0];
    const dark = v.modes.filter((m) => /dark|night/i.test(m.name))[0];
    if (light && dark) out.push({ collection: v.collectionId, light: light.id, dark: dark.id });
  }
  return out;
}

/** The drawing as it looks with every variable in its light or dark mode. Only colours are swapped. */
export function inMode(node: SnapNode, variables: ReadonlyArray<SnapVariable>, modes: ReadonlyArray<string>): SnapNode {
  const values = new Map<string, RGBA>();
  for (const v of variables) {
    const mode = v.modes.filter((m) => modes.indexOf(m.id) !== -1)[0];
    if (mode && typeof mode.value === 'object') values.set(v.name, mode.value);
  }
  const swap = (paints: SnapPaint[]): SnapPaint[] =>
    paints.map((p) => {
      if (p.kind !== 'solid' || !p.variable) return p;
      const value = values.get(p.variable);
      return value ? { ...p, color: value } : p;
    });
  const visit = (n: SnapNode): SnapNode => ({ ...n, fills: swap(n.fills), stroke: n.stroke ? { ...n.stroke, paints: swap(n.stroke.paints) } : null, children: n.children.map(visit) });
  return values.size === 0 ? node : visit(node);
}

// ---------------------------------------------------------------- anatomy

export interface AnatomyPart {
  number: number;
  id: string;
  name: string;
  detail: string;
  /** Relative to the component. */
  x: number;
  y: number;
  width: number;
  height: number;
}

const hasLook = (n: SnapNode) => n.fills.length > 0 || hasStroke(n) || n.effects.length > 0;

/** The colour of a paint, by name when it has one. */
function paintName(paints: ReadonlyArray<SnapPaint>, style?: string): string {
  const solid = topSolid(paints);
  if (solid) return solid.variable || style || rgbToHex(solid.color);
  if (style) return style;
  const top = paints[paints.length - 1];
  return top ? (top.kind === 'gradient' ? `${top.type} gradient` : top.kind === 'image' ? 'picture' : top.kind) : '';
}

function partDetail(node: SnapNode): string {
  if (node.text) {
    const t = node.text;
    const font = t.style || `${t.fontFamily} ${t.fontStyle} ${round2(t.fontSize)}`;
    const color = paintName(node.fills, node.fillStyle);
    return color ? `${font}, ${color}` : font;
  }
  if (node.instance) return `${node.instance.name} component`;
  if (hasImageFill(node)) return 'Picture';
  if (isArtwork(node)) return `Icon, ${round2(node.width)} × ${round2(node.height)}`;
  const parts: string[] = [];
  const fill = paintName(node.fills, node.fillStyle);
  if (fill) parts.push(fill);
  if (node.stroke && hasStroke(node)) parts.push(`${round2(Math.max(node.stroke.weights.top, node.stroke.weights.right, node.stroke.weights.bottom, node.stroke.weights.left))} px border`);
  if (node.radius.tl > 0) parts.push(`radius ${round2(node.radius.tl)}`);
  return parts.join(', ') || 'Container';
}

/** The layer name without variant values, so "Type=Primary" does not end up in a legend. */
const cleanName = (name: string) => (/=/.test(name) ? name.split(',').map((p) => p.split('=')[1] || p).join(' ').trim() : name);

/**
 * The parts worth a number: text, pictures, icons, nested components and boxes with a look of their own.
 * Wrappers that only arrange are walked through, and repeated layers with the same name and look count once.
 */
export function anatomyParts(root: SnapNode): { parts: AnatomyPart[]; more: number } {
  const parts: AnatomyPart[] = [];
  const seen: string[] = [];
  let more = 0;
  const add = (node: SnapNode, x: number, y: number) => {
    const detail = partDetail(node);
    const name = node === root ? 'Container' : cleanName(node.name);
    const key = `${name}|${node.instance ? node.instance.key : ''}|${node.type}`;
    if (seen.indexOf(key) !== -1) return;
    seen.push(key);
    if (parts.length >= MAX_PARTS) {
      more++;
      return;
    }
    // A text layer that fills its row is wider than its words, and the number should point at the words.
    let left = x;
    let width = node.width;
    if (node.text) {
      width = Math.min(width, Math.ceil(textWidth(node.text.characters.split('\n')[0], node.text.fontSize, node.text.fontWeight)));
      left += node.text.alignH === 'center' ? (node.width - width) / 2 : node.text.alignH === 'right' ? node.width - width : 0;
    }
    parts.push({ number: parts.length + 1, id: node.id, name, detail, x: left, y, width, height: node.height });
  };
  const visit = (node: SnapNode, x: number, y: number) => {
    const whole = node.kind === 'text' || (node !== root && node.instance !== undefined) || isArtwork(node) || hasImageFill(node);
    if (whole || hasLook(node)) add(node, x, y);
    if (whole && node !== root) return;
    for (const child of node.children) visit(child, x + child.x, y + child.y);
  };
  visit(root, 0, 0);
  return { parts, more };
}

export interface Marker {
  number: number;
  side: 'top' | 'right' | 'bottom' | 'left';
  /** Centre of the number, relative to the component. */
  x: number;
  y: number;
  /** The line from the number to the part. */
  line: { x: number; y: number; width: number; height: number };
}

const PIN_GAP = 24;
const PIN_ROOM = 26;

/**
 * Where the numbers go: outside the component, each on the side its part is nearest to, joined by a straight line.
 * A number that would sit on another one on the same side moves to the next side, or one step further out.
 */
export function placeMarkers(root: { width: number; height: number }, parts: ReadonlyArray<AnatomyPart>): Marker[] {
  const out: Marker[] = [];
  const taken: Record<Marker['side'], Array<{ along: number; step: number }>> = { top: [], right: [], bottom: [], left: [] };
  for (const p of parts) {
    const full = p.width >= root.width - 1 && p.height >= root.height - 1;
    const cx = Math.min(root.width, Math.max(0, full ? Math.min(12, root.width / 2) : p.x + p.width / 2));
    const cy = Math.min(root.height, Math.max(0, full ? Math.min(12, root.height / 2) : p.y + p.height / 2));
    const sides: Array<{ side: Marker['side']; reach: number; along: number }> = [
      { side: 'left', reach: full ? 0 : p.x, along: cy },
      { side: 'right', reach: full ? 0 : root.width - p.x - p.width, along: cy },
      { side: 'top', reach: full ? 0 : p.y, along: cx },
      { side: 'bottom', reach: full ? 0 : root.height - p.y - p.height, along: cx },
    ];
    const right = p.x + p.width;
    const bottom = p.y + p.height;
    // Parts the line would run across on its way in. A part around this one is entered either way, so it does not count.
    const crossed = (side: Marker['side']) =>
      parts.filter((q) => {
        if (q === p || (q.x <= p.x && q.y <= p.y && q.x + q.width >= right && q.y + q.height >= bottom)) return false;
        if (side === 'left' || side === 'right') return cy > q.y && cy < q.y + q.height && (side === 'left' ? q.x < p.x : q.x + q.width > right);
        return cx > q.x && cx < q.x + q.width && (side === 'top' ? q.y < p.y : q.y + q.height > bottom);
      }).length;
    let best: { side: Marker['side']; reach: number; along: number; step: number; cost: number } | null = null;
    for (const s of sides) {
      let step = 0;
      while (taken[s.side].some((t) => t.step === step && Math.abs(t.along - s.along) < PIN_ROOM)) step++;
      // Two lines on top of each other cannot be told apart, so the same place on a side costs the most.
      const same = taken[s.side].some((t) => Math.abs(t.along - s.along) < 3);
      const cost = Math.max(0, s.reach) + step * 60 + (same ? 400 : 0) + (full ? 0 : crossed(s.side) * 200);
      if (!best || cost < best.cost) best = { ...s, step, cost };
    }
    if (!best) continue;
    taken[best.side].push({ along: best.along, step: best.step });
    const far = PIN_GAP + PIN / 2 + best.step * PIN_ROOM;
    const reach = Math.max(0, best.reach);
    const length = far - PIN / 2 + reach;
    const along = best.along;
    if (best.side === 'left') out.push({ number: p.number, side: 'left', x: -far, y: along, line: { x: -far + PIN / 2, y: along, width: length, height: 1 } });
    else if (best.side === 'right') out.push({ number: p.number, side: 'right', x: root.width + far, y: along, line: { x: root.width - reach, y: along, width: length, height: 1 } });
    else if (best.side === 'top') out.push({ number: p.number, side: 'top', x: along, y: -far, line: { x: along, y: -far + PIN / 2, width: 1, height: length } });
    else out.push({ number: p.number, side: 'bottom', x: along, y: root.height + far, line: { x: along, y: root.height - reach, width: 1, height: length } });
  }
  return out;
}

// ---------------------------------------------------------------- variables

export interface TokenRow {
  name: string;
  /** "Fill of Button, Label". */
  use: string;
  /** One per mode of the collection. */
  values: Array<{ text: string; color?: RGBA; alias?: string }>;
}

export interface TokenTable {
  collection: string;
  modes: string[];
  rows: TokenRow[];
}

const FIELDS: Record<string, string> = {
  width: 'Width', height: 'Height', gap: 'Gap', crossGap: 'Line gap', paddingTop: 'Padding', paddingRight: 'Padding', paddingBottom: 'Padding', paddingLeft: 'Padding', radius: 'Radius', strokeWeight: 'Border',
  opacity: 'Opacity', minWidth: 'Smallest width', maxWidth: 'Largest width', minHeight: 'Smallest height', maxHeight: 'Largest height', fontSize: 'Font size', lineHeight: 'Line height', letterSpacing: 'Letter spacing', fontFamily: 'Font', fontWeight: 'Weight',
};

/** Where each variable is used: "Fill of Card, Button" and so on. */
export function variableUses(root: SnapNode): Map<string, string> {
  const uses = new Map<string, Map<string, string[]>>();
  const note = (variable: string | undefined, role: string, layer: string) => {
    if (!variable) return;
    let roles = uses.get(variable);
    if (!roles) uses.set(variable, (roles = new Map()));
    const layers = roles.get(role) || [];
    if (layers.indexOf(layer) === -1) layers.push(layer);
    roles.set(role, layers);
  };
  eachNode(root, (n) => {
    const layer = n === root ? 'Container' : cleanName(n.name);
    const paints = (list: ReadonlyArray<SnapPaint>, role: string) => {
      for (const p of list) {
        if (p.kind === 'solid') note(p.variable, role, layer);
        else if (p.kind === 'gradient') p.stops.forEach((s) => note(s.variable, 'Gradient', layer));
      }
    };
    paints(n.fills, n.kind === 'text' ? 'Text' : 'Fill');
    if (n.stroke) paints(n.stroke.paints, 'Border');
    n.effects.forEach((e) => note(e.variable, 'Shadow', layer));
    for (const field of Object.keys(n.bound)) note(n.bound[field], FIELDS[field] || field, layer);
  });
  const out = new Map<string, string>();
  uses.forEach((roles, variable) => {
    const parts: string[] = [];
    roles.forEach((layers, role) => parts.push(`${role} of ${layers.slice(0, 2).join(', ')}${layers.length > 2 ? ` and ${layers.length - 2} more` : ''}`));
    out.set(variable, parts.slice(0, 2).join('; ') + (parts.length > 2 ? '; …' : ''));
  });
  return out;
}

/** The variables of a drawing, by collection, with what each is worth in every mode. */
export function tokenTables(root: SnapNode, variables: ReadonlyArray<SnapVariable>): TokenTable[] {
  const uses = variableUses(root);
  const tables: TokenTable[] = [];
  for (const v of variables) {
    if (!uses.has(v.name)) continue;
    let table = tables.filter((t) => t.collection === v.collection)[0];
    if (!table) {
      table = { collection: v.collection, modes: v.modes.map((m) => m.name), rows: [] };
      tables.push(table);
    }
    table.rows.push({
      name: v.name,
      use: uses.get(v.name) || '',
      values: v.modes.map((m) => {
        if (typeof m.value === 'object') return { text: rgbToHex(m.value) + (m.value.a < 1 ? ` ${Math.round(m.value.a * 100)}%` : ''), color: m.value, alias: m.alias };
        return { text: typeof m.value === 'number' ? String(round2(m.value)) : String(m.value), alias: m.alias };
      }),
    });
  }
  return tables;
}

// ---------------------------------------------------------------- layout

export interface LayoutRow {
  name: string;
  /** "Row, gap 8, padding 12 24". */
  text: string;
}

const SIZE: Record<string, string> = { hug: 'hugs its content', fill: 'fills its parent' };

/** One line per auto-layout frame, outside in. Values that come from a variable carry its name. */
export function layoutRows(root: SnapNode, depth = 3): LayoutRow[] {
  const out: LayoutRow[] = [];
  const known = (node: SnapNode, field: string, value: number) => (node.bound[field] ? `${round2(value)} (${node.bound[field]})` : String(round2(value)));
  const visit = (node: SnapNode, level: number) => {
    if (level > depth || out.length >= MAX_ROWS) return;
    if (node.layout.mode !== 'none') {
      const lay = node.layout;
      const p = lay.padding;
      const parts = [layoutLabel(lay)];
      if (lay.justify === 'between') parts.push('space between');
      else if (lay.gap !== 0) parts.push(`gap ${known(node, 'gap', lay.gap)}`);
      if (p.top || p.right || p.bottom || p.left) {
        const named = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].some((f) => node.bound[f]);
        const text = sidesEqual(p) ? known(node, 'paddingTop', p.top) : p.top === p.bottom && p.left === p.right ? `${known(node, 'paddingTop', p.top)} ${known(node, 'paddingLeft', p.left)}` : `${p.top} ${p.right} ${p.bottom} ${p.left}`;
        parts.push(`padding ${named || !sidesEqual(p) ? text : String(round2(p.top))}`);
      }
      const width = node.sizing.horizontal === 'fixed' ? `${round2(node.width)} wide` : `width ${SIZE[node.sizing.horizontal]}`;
      const height = node.sizing.vertical === 'fixed' ? `${round2(node.height)} high` : `height ${SIZE[node.sizing.vertical]}`;
      parts.push(width, height);
      const l = node.limits;
      if (l && l.minWidth !== undefined) parts.push(`at least ${round2(l.minWidth)} wide`);
      if (l && l.maxWidth !== undefined) parts.push(`at most ${round2(l.maxWidth)} wide`);
      if (l && l.minHeight !== undefined) parts.push(`at least ${round2(l.minHeight)} high`);
      if (l && l.maxHeight !== undefined) parts.push(`at most ${round2(l.maxHeight)} high`);
      out.push({ name: node === root ? 'Container' : cleanName(node.name), text: parts.join(', ') });
    }
    for (const child of node.children) if (!child.instance) visit(child, level + 1);
  };
  visit(root, 1);
  return out;
}

// ---------------------------------------------------------------- states

const STATE_NAMES = ['default', 'rest', 'enabled', 'normal', 'hover', 'hovered', 'press', 'pressed', 'active', 'focus', 'focused', 'disabled', 'selected', 'checked', 'loading', 'error', 'visited', 'dragged', 'filled', 'on', 'off'];

/** The variant property that holds the states: the one called State, or the one whose values are states. */
export function stateProperty(properties: ReadonlyArray<DocProperty>): DocProperty | null {
  const variants = properties.filter((p) => p.type === 'variant');
  const named = variants.filter((p) => nameWords(p.name).some((w) => w === 'state' || w === 'status' || w === 'interaction'))[0];
  if (named) return named;
  return variants.filter((p) => p.options.length > 1 && p.options.filter((o) => nameWords(o.label).some((w) => STATE_NAMES.indexOf(w) !== -1)).length >= 2 && !p.options.every((o) => /^(on|off)$/i.test(o.label)))[0] || null;
}

const MAX_CHANGES = 5;

/** What one state does differently from another, layer by layer, in words. */
export function describeChange(from: SnapNode, to: SnapNode): string[] {
  const out: string[] = [];
  const walk = (a: SnapNode, b: SnapNode, top: boolean) => {
    const on = top ? '' : `${cleanName(b.name)}: `;
    const say = (text: string) => out.push(on ? on + text : text.charAt(0).toUpperCase() + text.slice(1));
    const fill = [paintName(a.fills, a.fillStyle), paintName(b.fills, b.fillStyle)];
    const what = b.kind === 'text' ? 'colour' : 'fill';
    if (fill[0] !== fill[1]) say(fill[1] === '' ? `no ${what}` : `${what} ${fill[1]}`);
    const line = [a, b].map((n) => (n.stroke && hasStroke(n) ? `${round2(Math.max(n.stroke.weights.top, n.stroke.weights.bottom, n.stroke.weights.left, n.stroke.weights.right))} px border, ${paintName(n.stroke.paints, n.stroke.style)}` : ''));
    if (line[0] !== line[1]) say(line[1] === '' ? 'no border' : line[1]);
    if (a.opacity !== b.opacity) say(`${Math.round(b.opacity * 100)}% opacity`);
    if (a.radius.tl !== b.radius.tl) say(`radius ${round2(b.radius.tl)}`);
    if (JSON.stringify(a.effects) !== JSON.stringify(b.effects)) say(b.effects.length === 0 ? 'no shadow' : b.effects[0].kind === 'layer-blur' || b.effects[0].kind === 'background-blur' ? `blur ${b.effects[0].blur}` : `shadow ${b.effects[0].x} ${b.effects[0].y} ${b.effects[0].blur}`);
    if (top && (round2(a.width) !== round2(b.width) || round2(a.height) !== round2(b.height))) say(`${round2(b.width)} × ${round2(b.height)}`);
    if (a.text && b.text) {
      if (a.text.characters !== b.text.characters) say(`reads "${b.text.characters.slice(0, 24)}"`);
      if (a.text.decoration !== b.text.decoration) say(b.text.decoration === 'none' ? 'no underline' : b.text.decoration);
      if (a.text.fontWeight !== b.text.fontWeight) say(b.text.fontStyle);
    }
    const left = a.children.slice();
    for (const child of b.children) {
      const i = left.findIndex((c) => c.name === child.name && c.kind === child.kind);
      if (i === -1) out.push(`${cleanName(child.name)} added`);
      else walk(left.splice(i, 1)[0], child, false);
    }
    for (const gone of left) out.push(`${cleanName(gone.name)} removed`);
  };
  walk(from, to, true);
  return out.length > MAX_CHANGES ? out.slice(0, MAX_CHANGES).concat(`and ${out.length - MAX_CHANGES} more changes`) : out;
}

// ---------------------------------------------------------------- the sheet

/** How much there is to show per section. A section with nothing is not offered. */
export function sectionCounts(doc: ComponentDoc): Record<SheetSection, { count: number; text: string }> {
  const anatomy = anatomyParts(doc.base.drawing);
  const tables = tokenTables(doc.base.drawing, doc.variables);
  const variables = tables.reduce((n, t) => n + t.rows.length, 0);
  const styles = collectTextStyles(doc.base.drawing).length;
  const colours = collectColours(doc.base.drawing).filter((c) => !c.name).length;
  const states = stateProperty(doc.properties);
  const layout = layoutRows(doc.base.drawing).length;
  const several = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const kinds = (['variant', 'boolean', 'text', 'swap', 'slot'] as const).map((k) => [k, doc.properties.filter((p) => p.type === k).length] as const).filter(([, n]) => n > 0);
  return {
    anatomy: { count: anatomy.parts.length, text: several(anatomy.parts.length, 'part') },
    properties: { count: doc.properties.length, text: kinds.map(([k, n]) => `${n} ${k}`).join(', ') },
    styles: { count: variables + styles + colours, text: [variables > 0 ? several(variables, 'variable') : '', styles > 0 ? several(styles, 'text style') : '', colours > 0 ? several(colours, 'loose colour') : ''].filter(Boolean).join(', ') },
    layout: { count: layout, text: several(layout, 'auto-layout frame') },
    states: { count: states ? states.options.length : 0, text: states ? states.options.map((o) => o.label).join(', ') : '' },
  };
}

interface Kit {
  t: SheetTheme;
  colour: string;
  width: number;
  /** The drawings recoloured for this sheet's mode. */
  look: (node: SnapNode) => SnapNode;
}

const heading = (k: Kit, text: string) => words(text, { size: 20, weight: 600, color: k.t.ink, width: 'fill', lineHeight: 28 });
const label = (k: Kit, text: string, o: WordOptions = {}) => words(text, { size: 13, weight: 500, color: k.t.ink, lineHeight: 20, ...o });
const quiet = (k: Kit, text: string, o: WordOptions = {}) => words(text, { size: 13, color: k.t.muted, lineHeight: 20, ...o });
const section = (k: Kit, title: string, children: Box[], gap = 20) => column({ name: title, width: 'fill', gap }, [heading(k, title), ...children]);
const tableRow = (k: Kit, name: string, cells: Box[], head = false) => row({ name, width: 'fill', gap: 16, pad: [head ? 0 : 10, 0, 10, 0], stroke: k.t.line, edges: ['bottom'], align: 'center' }, cells);
const picture = (k: Kit, p: DocPicture) => copy(p.id, k.look(p.drawing), p.drawing, p.props);

/** Boxes side by side, onto the next line when they no longer fit. */
function lines(name: string, boxes: Box[], width: number, gap: number): Box {
  const rows: Box[][] = [[]];
  let used = 0;
  for (const box of boxes) {
    arrange(box);
    if (used > 0 && used + gap + box.width > width) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(box);
    used += (used > 0 ? gap : 0) + box.width;
  }
  return column({ name, width: 'fill', gap }, rows.map((list, i) => row({ name: `Line ${i + 1}`, gap }, list)));
}

function pin(k: Kit, n: number, size = PIN): Box {
  return row({ name: `Marker ${n}`, width: size, height: size, fill: k.colour, radius: size / 2, align: 'center', justify: 'center' }, [words(String(n), { name: 'Number', size: 11, weight: 600, color: readableOn(k.colour), lineHeight: 16 })]);
}

function anatomySection(doc: ComponentDoc, k: Kit): Box {
  const { parts, more } = anatomyParts(doc.base.drawing);
  const markers = placeMarkers(doc.base.drawing, parts);
  const room = (side: Marker['side']) => markers.filter((m) => m.side === side).reduce((n, m) => Math.max(n, side === 'left' ? -m.x : side === 'right' ? m.x - doc.base.drawing.width : side === 'top' ? -m.y : m.y - doc.base.drawing.height), 0);
  const top = 32 + room('top') + PIN / 2;
  const height = top + doc.base.drawing.height + room('bottom') + PIN / 2 + 32;
  const left = Math.round((k.width - doc.base.drawing.width) / 2);
  const stage = board({ name: 'Picture', width: k.width, height, fill: k.t.board, radius: 8 }, [
    at(left, top, picture(k, doc.base)),
    ...markers.map((m) => at(Math.round(left + m.line.x), Math.round(top + m.line.y), rect({ name: 'Line', width: Math.max(1, Math.round(m.line.width)), height: Math.max(1, Math.round(m.line.height)), fill: k.colour }))),
    ...markers.map((m) => at(Math.round(left + m.x - PIN / 2), Math.round(top + m.y - PIN / 2), pin(k, m.number))),
  ]);
  const legend = parts.map((p) => row({ name: p.name, width: 'fill', gap: 12 }, [pin(k, p.number), column({ name: 'Part', width: 'fill' }, [label(k, p.name, { width: 'fill' }), quiet(k, p.detail, { width: 'fill' })])]));
  const half = Math.ceil(legend.length / 2);
  const list = row({ name: 'Legend', width: 'fill', gap: 32 }, [column({ name: 'Left', width: 'fill', gap: 12 }, legend.slice(0, half)), column({ name: 'Right', width: 'fill', gap: 12 }, legend.slice(half))]);
  return section(k, 'Anatomy', [stage, list, ...(more > 0 ? [quiet(k, `${more} more parts are not numbered.`)] : [])]);
}

const TYPE_NAMES: Record<DocProperty['type'], string> = { variant: 'Variant', boolean: 'On or off', text: 'Text', swap: 'Swap', slot: 'Slot' };

function optionCard(k: Kit, option: DocOption, under: string[] = []): Box {
  const picked = option.picture;
  const width = Math.max(96, (picked ? picked.drawing.width : 0) + 48);
  return column({ name: option.label, width, gap: 8 }, [
    column({ name: 'Picture', width: 'fill', height: (picked ? picked.drawing.height : 20) + 48, fill: k.t.board, radius: 8, align: 'center', justify: 'center' }, [picked ? picture(k, picked) : quiet(k, 'Not made')]),
    label(k, option.label, { width: 'fill' }),
    ...under.map((text) => quiet(k, text, { width: 'fill' })),
  ]);
}

function propertiesSection(doc: ComponentDoc, k: Kit, statesShown: DocProperty | null): Box {
  return section(
    k,
    'Properties',
    doc.properties.map((p) => {
      const shown = p !== statesShown && p.options.some((o) => o.picture);
      const names = p.options.map((o) => o.label).join(', ');
      const head = tableRow(k, p.name, [label(k, p.name, { width: 200, size: 14, weight: 600 }), quiet(k, TYPE_NAMES[p.type], { width: 88 }), quiet(k, shown ? '' : names ? names + (p.more > 0 ? ` and ${p.more} more` : '') : p.type === 'swap' && p.more > 0 ? several(p.more, 'preferred component') : '', { width: 'fill' }), quiet(k, p.value ? `Default: ${p.value}` : 'No default', { width: 200 })]);
      return column({ name: p.name, width: 'fill', gap: 16 }, shown ? [head, lines('Values', p.options.map((o) => optionCard(k, o)), k.width, 16), ...(p.more > 0 ? [quiet(k, `and ${p.more} more`)] : [])] : [head]);
    }),
  );
}

function stylesSection(doc: ComponentDoc, k: Kit): Box {
  const root = doc.base.drawing;
  const blocks: Box[] = [];
  const nameWidth = 220;
  for (const table of tokenTables(root, doc.variables)) {
    const modes = table.modes.slice(0, 4);
    const cell = 128;
    blocks.push(
      column({ name: table.collection, width: 'fill' }, [
        tableRow(k, 'Heading', [quiet(k, table.collection, { width: nameWidth }), quiet(k, 'Used for', { width: 'fill' }), ...modes.map((m) => quiet(k, m, { width: cell }))], true),
        ...table.rows.slice(0, MAX_ROWS).map((r) =>
          tableRow(k, r.name, [
            label(k, r.name, { width: nameWidth }),
            quiet(k, r.use, { width: 'fill' }),
            ...r.values.slice(0, 4).map((v) => row({ name: 'Value', width: cell, gap: 8, align: 'center' }, [...(v.color ? [rect({ name: 'Swatch', width: 16, height: 16, radius: 4, fill: rgbToHex(v.color), stroke: k.t.line })] : []), quiet(k, v.text)])),
          ]),
        ),
        ...(table.rows.length > MAX_ROWS ? [quiet(k, `and ${table.rows.length - MAX_ROWS} more`)] : []),
      ]),
    );
  }
  const texts = collectTextStyles(root);
  if (texts.length > 0)
    blocks.push(
      column({ name: 'Text styles', width: 'fill' }, [
        tableRow(k, 'Heading', [quiet(k, 'Text', { width: nameWidth }), quiet(k, 'Font', { width: 'fill' }), quiet(k, 'Layers', { width: 128 })], true),
        ...texts.slice(0, MAX_ROWS).map((t) => tableRow(k, t.name || t.spec, [label(k, t.name || 'No style', { width: nameWidth }), quiet(k, t.spec, { width: 'fill' }), quiet(k, String(t.count), { width: 128 })])),
      ]),
    );
  const loose = collectColours(root).filter((c) => !doc.variables.some((v) => v.name === c.name));
  if (loose.length > 0)
    blocks.push(
      column({ name: 'Colours', width: 'fill' }, [
        tableRow(k, 'Heading', [quiet(k, 'Colour', { width: nameWidth }), quiet(k, 'Style', { width: 'fill' }), quiet(k, 'Uses', { width: 128 })], true),
        ...loose.slice(0, MAX_ROWS).map((c) =>
          tableRow(k, c.hex, [row({ name: 'Colour', width: nameWidth, gap: 8, align: 'center' }, [rect({ name: 'Swatch', width: 16, height: 16, radius: 4, fill: c.hex, stroke: k.t.line }), label(k, c.hex)]), quiet(k, c.name || 'No style or variable', { width: 'fill' }), quiet(k, String(c.count), { width: 128 })]),
        ),
      ]),
    );
  return section(k, 'Styles and variables', blocks, 32);
}

function layoutSection(doc: ComponentDoc, k: Kit): Box {
  const root = doc.base.drawing;
  const plan = planSpecs(root, { size: true, spacing: true, depth: 3 });
  const left = Math.round((k.width - root.width) / 2);
  const top = 64;
  const marks: Box[] = [];
  for (const b of plan.bands) marks.push(at(left + b.x, top + b.y, rect({ name: `${b.kind === 'padding' ? 'Padding' : 'Gap'} ${b.value}`, width: b.width, height: b.height, fill: k.colour, opacity: b.kind === 'padding' ? 0.18 : 0.34 })));
  for (const l of plan.lines) marks.push(at(left + l.x, top + l.y, rect({ name: 'Line', width: l.width, height: l.height, fill: k.colour })));
  const placed: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const l of plan.labels) {
    const tag = arrange(row({ name: l.text, pad: [0, 4], fill: k.colour, radius: 3 }, [words(l.text, { name: 'Value', size: 10, weight: 500, color: readableOn(k.colour), lineHeight: 14 })]));
    const x = Math.round(left + l.x - (l.anchorX === 'center' ? tag.width / 2 : l.anchorX === 'right' ? tag.width : 0));
    const y = Math.round(top + l.y - (l.anchorY === 'middle' ? tag.height / 2 : l.anchorY === 'bottom' ? tag.height : 0));
    // Numbers of nested frames can land on each other. The outer one is drawn first and stays.
    if (placed.some((p) => x < p.x + p.width && p.x < x + tag.width && y < p.y + p.height && p.y < y + tag.height)) continue;
    placed.push({ x, y, width: tag.width, height: tag.height });
    marks.push(at(x, y, tag));
  }
  const stage = board({ name: 'Picture', width: k.width, height: top + root.height + 48, fill: k.t.board, radius: 8 }, [at(left, top, picture(k, doc.base)), ...marks]);
  const rows = layoutRows(root).map((r) => tableRow(k, r.name, [label(k, r.name, { width: 220 }), quiet(k, r.text, { width: 'fill' })]));
  return section(k, 'Spacing and layout', [stage, column({ name: 'Frames', width: 'fill' }, rows)]);
}

function statesSection(property: DocProperty, k: Kit): Box {
  const first = property.options.filter((o) => o.label === property.value && o.picture)[0] || property.options.filter((o) => o.picture)[0];
  const cards = property.options.map((o) => {
    if (!o.picture || !first || !first.picture) return optionCard(k, o);
    if (o === first) return optionCard(k, o, ['Default']);
    const changes = describeChange(first.picture.drawing, o.picture.drawing);
    return optionCard(k, o, changes.length > 0 ? changes : ['Looks the same']);
  });
  return section(k, 'States', [lines('States', cards, k.width, 16)]);
}

const several = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The whole sheet in one theme. `mode` holds the variables in their light or dark mode; null leaves them as they are. */
export function specSheet(doc: ComponentDoc, options: SheetOptions, theme: SheetTheme, mode: 'light' | 'dark' | null): Box {
  const pairs = mode ? modePairs(doc.variables) : [];
  const ids = pairs.map((p) => (mode === 'dark' ? p.dark : p.light));
  const states = stateProperty(doc.properties);
  // Wide enough for the component with its numbers, and for the tables.
  const width = Math.max(MIN_WIDTH, Math.ceil(doc.base.drawing.width) + 200);
  const k: Kit = { t: theme, colour: options.colour, width, look: (node) => (mode ? inMode(node, doc.variables, ids) : node) };
  const counts = sectionCounts(doc);
  const wants = (s: SheetSection) => options.sections.indexOf(s) !== -1 && counts[s].count > 0;
  const kind = doc.type === 'COMPONENT_SET' ? `Component with ${several(doc.variants, 'variant')}` : doc.type === 'COMPONENT' ? 'Component' : 'Frame';
  const title = column({ name: 'Title', width: 'fill', gap: 8 }, [
    words(doc.name, { size: 32, weight: 700, color: theme.ink, width: 'fill', lineHeight: 40 }),
    ...(doc.description ? [words(doc.description, { name: 'Description', size: 15, color: theme.muted, width: 'fill', lineHeight: 24 })] : []),
    quiet(k, [kind, `${round2(doc.base.drawing.width)} × ${round2(doc.base.drawing.height)}`, mode ? `${theme.name} mode` : ''].filter(Boolean).join(' · ')),
  ]);
  const sections: Box[] = [];
  if (wants('anatomy')) sections.push(anatomySection(doc, k));
  if (wants('properties')) sections.push(propertiesSection(doc, k, wants('states') ? states : null));
  if (wants('states') && states) sections.push(statesSection(states, k));
  if (wants('styles')) sections.push(stylesSection(doc, k));
  if (wants('layout')) sections.push(layoutSection(doc, k));
  const sheet = column({ name: `${doc.name} specs${mode ? `, ${theme.name.toLowerCase()}` : ''}`, width: width + 96, pad: 48, gap: 56, fill: theme.ground, radius: 16 }, [title, ...sections]);
  if (pairs.length > 0) sheet.modes = pairs.map((p, i) => ({ collection: p.collection, mode: ids[i] }));
  return arrange(sheet);
}
