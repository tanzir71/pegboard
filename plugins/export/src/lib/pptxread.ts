// Reads a PowerPoint file into slides with their styles worked out: theme colours, what a placeholder takes from its
// layout and master, groups, tables, pictures and shapes.
import { hexToRgb, hslToRgb, rgbToHex, rgbToHsl } from '@ofp/shared';
import { strFromU8, unzipSync } from 'fflate';
import { NO_CROP, titleOf, type Deck, type Fill, type Item, type Paragraph, type Run, type Slide, type Stroke, type TextBlock, type Tone } from './deck';
import { BOX, scaleLine, shapeOf, type LineEnd, type Shape } from './geometry';
import { all, child, deep, linked, numberOf, parseXml, type Xml } from './xml';

/** One px is 9525 of the file's units, one point 12700. */
const EMU = 9525;
const PT = 96 / 72;

export interface OpenDeck extends Deck {
  /** Bytes of a picture in the file. */
  media: (path: string) => Uint8Array | null;
}

interface Part {
  path: string;
  xml: Xml;
  /** Relationship id to path inside the file, or to an address. */
  links: Map<string, { type: string; target: string; outside: boolean }>;
}

interface Theme {
  /** Pictures in its styles are linked from here. */
  part: Part | null;
  colors: Record<string, string>;
  major: string;
  minor: string;
  fills: Xml[];
  backgrounds: Xml[];
  lines: Xml[];
  effects: Xml[];
}

/** Everything a slide draws on: its own part, and the layout and master behind it. */
interface Sheet {
  part: Part;
  layout: Part | null;
  master: Part | null;
  theme: Theme;
  /** What bg1, tx1 and the like stand for here. */
  map: Record<string, string>;
}

const FLAT_THEME: Theme = {
  part: null,
  colors: { dk1: '#000000', lt1: '#FFFFFF', dk2: '#44546A', lt2: '#E7E6E6', accent1: '#4472C4', accent2: '#ED7D31', accent3: '#A5A5A5', accent4: '#FFC000', accent5: '#5B9BD5', accent6: '#70AD47', hlink: '#0563C1', folHlink: '#954F72' },
  major: 'Calibri Light',
  minor: 'Calibri',
  fills: [],
  backgrounds: [],
  lines: [],
  effects: [],
};
const USUAL_MAP: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };

const PRESET_COLORS: Record<string, string> = { black: '#000000', white: '#FFFFFF', red: '#FF0000', green: '#008000', blue: '#0000FF', yellow: '#FFFF00', orange: '#FFA500', gray: '#808080', grey: '#808080', ltGray: '#D3D3D3', dkGray: '#A9A9A9', purple: '#800080', cyan: '#00FFFF', magenta: '#FF00FF', navy: '#000080', teal: '#008080' };

const clamp = (n: number, low = 0, high = 1): number => Math.min(high, Math.max(low, n));

function resolve(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const step of target.split('/')) {
    if (step === '..') parts.pop();
    else if (step !== '.') parts.push(step);
  }
  return parts.join('/');
}

// ---- Colours ----

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** `own` is what phClr stands for: the colour a style is applied with. */
function toneOf(holder: Xml | undefined, sheet: Sheet, own?: Tone): Tone | null {
  const node = holder?.children.find((c) => /Clr$/.test(c.name));
  if (!node) return null;
  let hex = '#000000';
  let alpha = 1;
  if (node.name === 'srgbClr') hex = `#${(node.attrs.val || '000000').toUpperCase()}`;
  else if (node.name === 'sysClr') hex = `#${(node.attrs.lastClr || (node.attrs.val === 'window' ? 'FFFFFF' : '000000')).toUpperCase()}`;
  else if (node.name === 'prstClr') hex = PRESET_COLORS[node.attrs.val] || '#808080';
  else if (node.name === 'schemeClr') {
    if (node.attrs.val === 'phClr') {
      if (!own) return null;
      hex = own.hex;
      alpha = own.alpha;
    } else {
      const name = sheet.map[node.attrs.val] || node.attrs.val;
      hex = sheet.theme.colors[name] || FLAT_THEME.colors[name] || '#000000';
    }
  } else if (node.name === 'scrgbClr') {
    hex = rgbToHex({ r: fromLinear(numberOf(node, 'r') / 100000), g: fromLinear(numberOf(node, 'g') / 100000), b: fromLinear(numberOf(node, 'b') / 100000) });
  } else if (node.name === 'hslClr') {
    hex = rgbToHex(hslToRgb(numberOf(node, 'hue') / 60000, numberOf(node, 'sat') / 100000, numberOf(node, 'lum') / 100000));
  }
  let rgb = hexToRgb(hex);
  if (!rgb) return null;
  for (const change of node.children) {
    const value = numberOf(change, 'val') / 100000;
    const { r, g, b }: { r: number; g: number; b: number } = rgb;
    const hsl = rgbToHsl({ r, g, b });
    const turned = (h: number, s: number, l: number) => ({ ...hslToRgb(((h % 360) + 360) % 360, clamp(s), clamp(l)), a: 1 });
    if (change.name === 'alpha') alpha = clamp(value);
    else if (change.name === 'alphaMod') alpha = clamp(alpha * value);
    else if (change.name === 'lumMod') rgb = turned(hsl.h, hsl.s, hsl.l * value);
    else if (change.name === 'lumOff') rgb = turned(hsl.h, hsl.s, hsl.l + value);
    else if (change.name === 'lum') rgb = turned(hsl.h, hsl.s, value);
    else if (change.name === 'satMod') rgb = turned(hsl.h, hsl.s * value, hsl.l);
    else if (change.name === 'satOff') rgb = turned(hsl.h, hsl.s + value, hsl.l);
    else if (change.name === 'hueMod') rgb = turned(hsl.h * value, hsl.s, hsl.l);
    else if (change.name === 'hueOff') rgb = turned(hsl.h + numberOf(change, 'val') / 60000, hsl.s, hsl.l);
    else if (change.name === 'shade') rgb = { r: fromLinear(toLinear(r) * value), g: fromLinear(toLinear(g) * value), b: fromLinear(toLinear(b) * value), a: 1 };
    else if (change.name === 'tint') rgb = { r: fromLinear(toLinear(r) * value + 1 - value), g: fromLinear(toLinear(g) * value + 1 - value), b: fromLinear(toLinear(b) * value + 1 - value), a: 1 };
    else if (change.name === 'inv') rgb = { r: 1 - r, g: 1 - g, b: 1 - b, a: 1 };
    else if (change.name === 'gray') rgb = { r: 0.299 * r + 0.587 * g + 0.114 * b, g: 0.299 * r + 0.587 * g + 0.114 * b, b: 0.299 * r + 0.587 * g + 0.114 * b, a: 1 };
  }
  return { hex: rgbToHex({ r: clamp(rgb.r), g: clamp(rgb.g), b: clamp(rgb.b) }), alpha };
}

const FILLS = ['solidFill', 'gradFill', 'blipFill', 'noFill', 'pattFill', 'grpFill'];

/** undefined when nothing is said about the fill, null when it says there is none. */
function fillOf(holder: Xml | undefined, sheet: Sheet, part: Part, own?: Tone, group?: Fill | null): Fill | null | undefined {
  const node = holder && (FILLS.includes(holder.name) ? holder : holder.children.find((c) => FILLS.includes(c.name)));
  if (!node) return undefined;
  if (node.name === 'grpFill') return group ?? null;
  if (node.name === 'solidFill') {
    const tone = toneOf(node, sheet, own);
    return tone && { kind: 'solid', ...tone };
  }
  if (node.name === 'pattFill') {
    // Patterns become their background colour, which is most of what one sees.
    const tone = toneOf(child(node, 'bgClr'), sheet, own) || toneOf(child(node, 'fgClr'), sheet, own);
    return tone && { kind: 'solid', ...tone };
  }
  if (node.name === 'gradFill') {
    const stops = all(child(node, 'gsLst'), 'gs')
      .flatMap((gs) => {
        const tone = toneOf(gs, sheet, own);
        return tone ? [{ at: clamp(numberOf(gs, 'pos') / 100000), ...tone }] : [];
      })
      .sort((a, b) => a.at - b.at);
    if (stops.length === 0) return null;
    if (stops.length === 1) return { kind: 'solid', hex: stops[0].hex, alpha: stops[0].alpha };
    const round = child(node, 'path');
    const from = child(round, 'fillToRect');
    const side = (name: string) => numberOf(from, name) / 100000;
    // Files also hold rectangles whose sides have passed each other. The first side counts then.
    const middle = (near: number, far: number) => (near + Math.max(near, 1 - far)) / 2;
    return { kind: 'gradient', stops, angle: numberOf(child(node, 'lin'), 'ang') / 60000, center: round ? [middle(side('l'), side('r')), middle(side('t'), side('b'))] : null };
  }
  if (node.name === 'blipFill') {
    const blip = child(node, 'blip');
    const link = part.links.get(linked(blip, 'embed'));
    if (!link || link.outside) return null;
    const cut = child(node, 'srcRect');
    const side = (name: string) => numberOf(cut, name) / 100000;
    const alpha = child(blip, 'alphaModFix');
    const pair = (child(blip, 'duotone')?.children || []).map((c) => toneOf({ name: '', attrs: {}, text: '', children: [c] }, sheet, own)?.hex);
    return { kind: 'picture', media: link.target, crop: cut ? { left: side('l'), top: side('t'), right: side('r'), bottom: side('b') } : NO_CROP, alpha: alpha ? numberOf(alpha, 'amt', 100000) / 100000 : 1, tint: pair[0] && pair[1] ? [pair[0], pair[1]] : null };
  }
  return null;
}

const DASHES: Record<string, number[]> = { dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dot: [1, 3], sysDot: [1, 1], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] };

function strokeOf(line: Xml | undefined, sheet: Sheet, part: Part, own?: Tone, usual = 9525): Stroke | null | undefined {
  if (!line) return undefined;
  const fill = fillOf(line, sheet, part, own);
  if (fill === undefined) return undefined;
  if (fill === null || fill.kind === 'picture') return null;
  const tone = fill.kind === 'solid' ? fill : fill.stops[0];
  const width = numberOf(line, 'w', usual) / EMU;
  const dash = DASHES[child(line, 'prstDash')?.attrs.val || ''] || [];
  return { hex: tone.hex, alpha: tone.alpha, width, dash: dash.map((n) => n * width) };
}

// ---- Text ----

interface TextLook {
  lists: Xml[];
  scale: number;
  tighter: number;
}

const made = (name: string, attrs: Record<string, string>, children: Xml[] = []): Xml => ({ name, attrs, children, text: '' });

/** What a shape style or a table style says about its text, as a list style of its own. */
function saidBy(tone: Tone | null | undefined, bold = false, family = ''): Xml {
  const inside: Xml[] = [];
  if (tone) inside.push(made('solidFill', {}, [made('srgbClr', { val: tone.hex.slice(1) }, tone.alpha < 1 ? [made('alpha', { val: String(Math.round(tone.alpha * 100000)) })] : [])]));
  if (family) inside.push(made('latin', { typeface: family }));
  return made('lstStyle', {}, [made('defPPr', {}, [made('defRPr', bold ? { b: '1' } : {}, inside)])]);
}

const flag = (value: string | undefined): boolean => value === '1' || value === 'true';

/** The last one that says something about an attribute wins. */
const last = (nodes: ReadonlyArray<Xml | undefined>, attr: string): string | undefined => {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const value = nodes[i]?.attrs[attr];
    if (value !== undefined) return value;
  }
  return undefined;
};
const lastChild = (nodes: ReadonlyArray<Xml | undefined>, ...names: string[]): Xml | undefined => {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const found = nodes[i]?.children.find((c) => names.includes(c.name));
    if (found) return found;
  }
  return undefined;
};

function familyOf(name: string | undefined, theme: Theme): string {
  if (!name || name === '+mn-lt' || name.startsWith('+mn')) return theme.minor;
  if (name.startsWith('+mj')) return theme.major;
  return name;
}

function spacing(node: Xml | undefined, size: number): number {
  const points = child(node, 'spcPts');
  if (points) return (numberOf(points, 'val') / 100) * PT;
  const share = child(node, 'spcPct');
  return share ? (percent(share) * size * 1.2) : 0;
}

/** "90000" and "90%" mean the same. */
function percent(node: Xml): number {
  const raw = node.attrs.val || '';
  return raw.endsWith('%') ? parseFloat(raw) / 100 : Number(raw) / 100000 || 0;
}

function paragraphOf(node: Xml, look: TextLook, sheet: Sheet, part: Part): Paragraph {
  const own = child(node, 'pPr');
  const level = Math.min(8, Math.max(0, numberOf(own, 'lvl')));
  const styles = [...look.lists.flatMap((l) => [child(l, 'defPPr'), child(l, `lvl${level + 1}pPr`)]), own];
  const defaults = styles.map((s) => child(s, 'defRPr'));

  const runOf = (text: string, properties: Xml | undefined): Run => {
    const chain = [...defaults, properties];
    const size = (Number(last(chain, 'sz') || 1800) / 100) * PT * look.scale;
    const link = child(properties, 'hlinkClick');
    const target = link && part.links.get(linked(link, 'id'));
    const address = target && target.outside ? target.target : '';
    const said = lastChild(chain, 'solidFill', 'gradFill', 'noFill');
    const fill = fillOf(said, sheet, part);
    let tone: Tone = toneOf(made('', {}, [made('schemeClr', { val: 'tx1' })]), sheet) || { hex: '#000000', alpha: 1 };
    if (fill && fill.kind === 'solid') tone = { hex: fill.hex, alpha: fill.alpha };
    if (fill && fill.kind === 'gradient') tone = fill.stops[0];
    if (address && sheet.theme.colors.hlink) tone = { hex: sheet.theme.colors[sheet.map.hlink || 'hlink'] || sheet.theme.colors.hlink, alpha: 1 };
    const underline = last(chain, 'u');
    const strike = last(chain, 'strike');
    const face = lastChild(chain, 'latin')?.attrs.typeface;
    return {
      text,
      size,
      hex: tone.hex,
      alpha: tone.alpha,
      family: familyOf(face, sheet.theme),
      bold: flag(last(chain, 'b')),
      italic: flag(last(chain, 'i')),
      underline: address !== '' || (underline !== undefined && underline !== 'none'),
      strike: strike !== undefined && strike !== 'noStrike',
      caps: ({ all: 'all', small: 'small' } as const)[last(chain, 'cap') || ''] || 'none',
      spacing: (Number(last(chain, 'spc') || 0) / 100) * PT * look.scale,
      link: address,
    };
  };

  const runs: Run[] = [];
  for (const piece of node.children) {
    if (piece.name === 'r' || piece.name === 'fld') runs.push(runOf(child(piece, 't')?.text || '', child(piece, 'rPr')));
    if (piece.name === 'br') runs.push(runOf('\u2028', child(piece, 'rPr')));
  }
  // An empty line keeps the size its end mark has.
  if (runs.length === 0) runs.push(runOf('', child(node, 'endParaRPr')));

  const largest = Math.max(...runs.map((r) => r.size));
  const mark = lastChild(styles, 'buNone', 'buChar', 'buAutoNum', 'buBlip');
  const line = lastChild(styles, 'lnSpc');
  const share = child(line, 'spcPct');
  const px = child(line, 'spcPts');
  const written = runs.some((r) => r.text.trim() !== '');
  return {
    runs,
    align: { ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[last(styles, 'algn') || ''] as Paragraph['align'] || 'left',
    level,
    bullet: !written || !mark || mark.name === 'buNone' ? 'none' : mark.name === 'buAutoNum' ? 'number' : 'bullet',
    left: Number(last(styles, 'marL') || 0) / EMU,
    first: Number(last(styles, 'indent') || 0) / EMU,
    before: spacing(lastChild(styles, 'spcBef'), largest) * (child(lastChild(styles, 'spcBef'), 'spcPts') ? look.scale : 1),
    after: spacing(lastChild(styles, 'spcAft'), largest) * (child(lastChild(styles, 'spcAft'), 'spcPts') ? look.scale : 1),
    line: px ? { px: (numberOf(px, 'val') / 100) * PT * look.scale } : share && percent(share) > 0 ? lineShare(percent(share) - look.tighter) : look.tighter > 0 ? lineShare(1 - look.tighter) : null,
  };
}

const lineShare = (share: number): { share: number } | null => (Math.abs(share - 1) < 0.001 ? null : { share: Math.max(0.5, share) });

/** The bodies come from the master first and the shape itself last. */
function textBlock(body: Xml, bodies: ReadonlyArray<Xml | undefined>, lists: Xml[], sheet: Sheet, part: Part): TextBlock | null {
  const settings = [...bodies.map((b) => child(b, 'bodyPr')), child(body, 'bodyPr')];
  const fit = lastChild(settings, 'normAutofit', 'spAutoFit', 'noAutofit');
  const shrunk = fit && fit.name === 'normAutofit' ? fit : undefined;
  const look: TextLook = { lists, scale: numberOf(shrunk, 'fontScale', 100000) / 100000, tighter: numberOf(shrunk, 'lnSpcReduction') / 100000 };
  const paragraphs = all(body, 'p').map((p) => paragraphOf(p, look, sheet, part));
  if (!paragraphs.some((p) => p.runs.some((r) => r.text.trim() !== ''))) return null;
  // Space before the first line and after the last one is not kept.
  paragraphs[0].before = 0;
  paragraphs[paragraphs.length - 1].after = 0;
  const inset = (name: string, usual: number) => Number(last(settings, name) ?? usual) / EMU;
  const upright = last(settings, 'vert') || 'horz';
  const anchor = last(settings, 'anchor') || 't';
  return {
    paragraphs,
    anchor: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
    inset: [inset('lIns', 91440), inset('tIns', 45720), inset('rIns', 91440), inset('bIns', 45720)],
    wrap: last(settings, 'wrap') !== 'none',
    turn: upright === 'vert270' ? 270 : upright === 'vert' || upright === 'eaVert' ? 90 : 0,
  };
}

// ---- Shapes ----

/** Moves an item from the units of a group to the slide. */
type Place = (item: Item) => Item;
const stay: Place = (item) => item;

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  turn: number;
  flipX: boolean;
  flipY: boolean;
}

function frameOf(node: Xml | undefined): Frame | null {
  const off = child(node, 'off');
  const ext = child(node, 'ext');
  if (!node || !off || !ext) return null;
  return { x: numberOf(off, 'x') / EMU, y: numberOf(off, 'y') / EMU, width: numberOf(ext, 'cx') / EMU, height: numberOf(ext, 'cy') / EMU, turn: numberOf(node, 'rot') / 60000, flipX: flag(node.attrs.flipH), flipY: flag(node.attrs.flipV) };
}

function placeIn(group: Frame, inner: { x: number; y: number; width: number; height: number }, outer: Place): Place {
  const sx = inner.width > 0 ? group.width / inner.width : 1;
  const sy = inner.height > 0 ? group.height / inner.height : 1;
  const cx = group.x + group.width / 2;
  const cy = group.y + group.height / 2;
  const a = (group.turn * Math.PI) / 180;
  return (item) => {
    // A shape lying on its side is stretched along its other axis.
    const side = Math.abs(Math.round(item.turn / 90)) % 2 === 1;
    const width = item.width * (side ? sy : sx);
    const height = item.height * (side ? sx : sy);
    let dx = group.x + (item.x + item.width / 2 - inner.x) * sx - cx;
    let dy = group.y + (item.y + item.height / 2 - inner.y) * sy - cy;
    if (group.flipX) dx = -dx;
    if (group.flipY) dy = -dy;
    const mirrored = group.flipX !== group.flipY;
    return outer({
      ...item,
      width,
      height,
      x: cx + dx * Math.cos(a) - dy * Math.sin(a) - width / 2,
      y: cy + dx * Math.sin(a) + dy * Math.cos(a) - height / 2,
      turn: (mirrored ? -item.turn : item.turn) + group.turn,
      flipX: item.flipX !== group.flipX,
      flipY: item.flipY !== group.flipY,
    });
  };
}

interface Reader {
  sheet: Sheet;
  part: Part;
  /** Set while the shapes of a layout or master are read: their placeholders are only there to be filled. */
  behind: boolean;
  defaults: Xml | undefined;
  tables: Xml | undefined;
  notes: Counter;
  open: (path: string) => Part | null;
}

/** For one of them, and for more. */
type Remark = [string, string];

const LINE_ENDS: Record<string, LineEnd> = { triangle: 'arrow', stealth: 'arrow', arrow: 'open', oval: 'dot', diamond: 'diamond' };

class Counter {
  private counts = new Map<Remark, number>();
  add(what: Remark): void {
    this.counts.set(what, (this.counts.get(what) || 0) + 1);
  }
  lines(): string[] {
    return Array.from(this.counts, ([[one, many], n]) => (n === 1 ? `One ${one}` : `${n} ${many}`));
  }
}

const CHART: Remark = ['chart left as an empty box. A PowerPoint file keeps only the numbers of a chart.', 'charts left as empty boxes. A PowerPoint file keeps only the numbers of a chart.'];
const PICTURE: Remark = ['picture left out: it is in a format only Office can draw.', 'pictures left out: they are in a format only Office can draw.'];
const OUTLINE: Remark = ['unusual shape drawn as a rectangle.', 'unusual shapes drawn as rectangles.'];
const SMART: Remark = ['SmartArt drawing left as an empty box. Save the file again in PowerPoint to import it.', 'SmartArt drawings left as empty boxes. Save the file again in PowerPoint to import them.'];
const THING: Remark = ['embedded object left as an empty box.', 'embedded objects left as empty boxes.'];

const placeholder = (node: Xml): Xml | undefined => child(node.children.find((c) => /^nv/.test(c.name)), 'nvPr', 'ph');
const isTitle = (ph: Xml | undefined): boolean => /^(title|ctrTitle)$/.test(ph?.attrs.type || '');
const shapesOf = (part: Part | null): Xml[] => (part ? child(part.xml, 'cSld', 'spTree')?.children || [] : []);

/** What a placeholder of the master is called for the kinds only slides and layouts have. */
const ON_MASTER: Record<string, string> = { ctrTitle: 'title', subTitle: 'body', obj: 'body', '': 'body', chart: 'body', tbl: 'body', clipArt: 'body', dgm: 'body', media: 'body', pic: 'body', sldImg: 'body' };

function ancestors(node: Xml, sheet: Sheet, onLayout: boolean): Xml[] {
  const ph = placeholder(node);
  if (!ph) return [];
  const type = ph.attrs.type || '';
  const find = (part: Part | null, test: (p: Xml) => boolean) => shapesOf(part).find((s) => {
    const other = placeholder(s);
    return other !== undefined && test(other);
  });
  const inLayout = onLayout ? undefined : (ph.attrs.idx !== undefined && find(sheet.layout, (p) => p.attrs.idx === ph.attrs.idx)) || find(sheet.layout, (p) => (p.attrs.type || '') === type) || (isTitle(ph) && find(sheet.layout, isTitle)) || undefined;
  const kind = type || (inLayout && placeholder(inLayout)?.attrs.type) || '';
  const wanted = ON_MASTER[kind] || kind;
  const inMaster = find(sheet.master, (p) => p.attrs.type === wanted);
  return [inMaster, inLayout].filter((n): n is Xml => n !== undefined);
}

function styleLists(node: Xml, parents: Xml[], reader: Reader, said?: Xml): Xml[] {
  const styles = child(reader.sheet.master?.xml, 'txStyles');
  const ph = placeholder(node);
  const kinds = [node, ...parents].map((n) => placeholder(n)?.attrs.type || '');
  const title = [node, ...parents].some((n) => isTitle(placeholder(n)));
  const small = kinds.some((k) => k === 'dt' || k === 'ftr' || k === 'sldNum');
  const base = ph && title ? child(styles, 'titleStyle') : ph && !small ? child(styles, 'bodyStyle') : child(styles, 'otherStyle');
  return [reader.defaults, base, said, ...parents.map((p) => child(p, 'txBody', 'lstStyle')), child(node, 'txBody', 'lstStyle')].filter((n): n is Xml => n !== undefined);
}

const nameOf = (node: Xml): string => child(node.children.find((c) => /^nv/.test(c.name)), 'cNvPr')?.attrs.name || 'Shape';
const isHidden = (node: Xml): boolean => flag(child(node.children.find((c) => /^nv/.test(c.name)), 'cNvPr')?.attrs.hidden);

function shadowOf(chain: ReadonlyArray<Xml | undefined>, sheet: Sheet, own?: Tone): Item['shadow'] {
  const effects = lastChild(chain, 'effectLst');
  const node = child(effects, 'outerShdw');
  const tone = toneOf(node, sheet, own);
  // A shadow squashed onto the ground has no match in Figma.
  if (!node || !tone || numberOf(node, 'sx', 100000) < 90000 || numberOf(node, 'sy', 100000) < 90000) return null;
  const angle = ((numberOf(node, 'dir') / 60000) * Math.PI) / 180;
  const far = numberOf(node, 'dist') / EMU;
  return { ...tone, x: Math.cos(angle) * far, y: Math.sin(angle) * far, blur: numberOf(node, 'blurRad') / EMU };
}

function readShape(node: Xml, reader: Reader, place: Place, group: Fill | null): Item | null {
  const { sheet, part } = reader;
  const parents = ancestors(node, sheet, reader.behind);
  const chain = [...parents.map((p) => child(p, 'spPr')), child(node, 'spPr')];
  const frame = chain.map((c) => frameOf(child(c, 'xfrm'))).filter((f): f is Frame => f !== null).pop();
  if (!frame) return null;
  const picture = node.name === 'pic';
  const style = child(node, 'style') || parents.map((p) => child(p, 'style')).filter((s) => s !== undefined).pop();
  const reference = (name: string) => {
    const ref = child(style, name);
    return ref ? { index: numberOf(ref, 'idx'), tone: toneOf(ref, sheet) || undefined } : null;
  };

  // The shape itself, then what it inherits, then the style it was drawn with.
  let fill: Fill | null | undefined = picture ? fillOf(child(node, 'blipFill'), sheet, part) : undefined;
  for (let i = chain.length - 1; i >= 0 && fill === undefined; i--) fill = fillOf(chain[i], sheet, i === chain.length - 1 ? part : sheet.layout || part, undefined, group);
  const fillRef = reference('fillRef');
  if (fill === undefined && fillRef && fillRef.index > 0) {
    const list = fillRef.index > 1000 ? sheet.theme.backgrounds : sheet.theme.fills;
    fill = fillOf(list[(fillRef.index % 1000) - 1], sheet, sheet.theme.part || part, fillRef.tone) ?? (fillRef.tone ? { kind: 'solid', ...fillRef.tone } : null);
  }

  const lineRef = reference('lnRef');
  const themed = lineRef && lineRef.index > 0 ? sheet.theme.lines[lineRef.index - 1] : undefined;
  const lines = chain.map((c) => child(c, 'ln')).filter((l): l is Xml => l !== undefined);
  let stroke: Stroke | null | undefined;
  for (let i = lines.length - 1; i >= 0 && stroke === undefined; i--) stroke = strokeOf(lines[i], sheet, part, lineRef?.tone, numberOf(themed, 'w', 9525));
  if (stroke === undefined && lineRef && lineRef.index > 0) {
    stroke = strokeOf(themed, sheet, part, lineRef.tone) ?? (lineRef.tone ? { ...lineRef.tone, width: 1, dash: [] } : null);
    const width = last(lines, 'w');
    const dash = DASHES[lastChild(lines, 'prstDash')?.attrs.val || ''];
    if (stroke && width !== undefined) stroke = { ...stroke, width: Number(width) / EMU };
    if (stroke && dash) stroke = { ...stroke, dash: dash.map((n) => n * (stroke as Stroke).width) };
  }

  const geometry = lastChild(chain, 'prstGeom', 'custGeom');
  const outline = shapeOf(geometry && { name: 'spPr', attrs: {}, children: [geometry], text: '' }, frame.width, frame.height);
  if (!outline.known) reader.notes.add(OUTLINE);
  let shape: Shape = outline.shape;
  if (shape.kind === 'line') {
    const tip = (name: string): LineEnd => LINE_ENDS[lastChild(lines, name)?.attrs.type || ''] || 'none';
    shape = { ...shape, start: tip('headEnd'), end: tip('tailEnd') };
  }

  const body = child(node, 'txBody');
  const font = child(style, 'fontRef');
  const said = font && saidBy(toneOf(font, sheet), false, font.attrs.idx === 'major' ? '+mj-lt' : '');
  const text = body && textBlock(body, parents.map((p) => child(p, 'txBody')), styleLists(node, parents, reader, said), sheet, part);
  // The words of SmartArt have a place of their own, which can lie the other way round than their shape.
  const apart = frameOf(child(node, 'txXfrm'));
  const turned = text && apart && apart.turn !== 0 ? apart : null;
  if (text && !turned) {
    const room = apart ? [apart.x - frame.x, apart.y - frame.y, frame.x + frame.width - apart.x - apart.width, frame.y + frame.height - apart.y - apart.height] : outline.room;
    text.inset = text.inset.map((n, i) => n + room[i]) as TextBlock['inset'];
  }
  const effect = reference('effectRef');

  const item: Item = {
    name: nameOf(node),
    ...frame,
    shape,
    fill: shape.kind === 'line' ? null : (fill ?? null),
    stroke: stroke ?? null,
    shadow: shadowOf([effect && effect.index > 0 ? sheet.theme.effects[effect.index - 1] : undefined, ...chain], sheet, effect?.tone),
    text: (!turned && text) || null,
    items: null,
  };
  if (turned && text) {
    const words = place(plain('Text', { ...turned, turn: frame.turn + turned.turn }, { text }));
    return item.fill || item.stroke ? { ...place({ ...item, fill: null, stroke: null, shadow: null, shape: BOX }), items: [fitted(item, place), words] } : { ...words, name: item.name };
  }
  return item.fill || item.stroke || item.text ? fitted(item, place) : null;
}

function fitted(item: Item, place: Place): Item {
  const placed = place(item);
  // The outline was made for the size in the file. A group may have made the shape larger.
  if (placed.width === item.width && placed.height === item.height) return placed;
  return { ...placed, shape: refit(placed.shape, placed.width / (item.width || 1), placed.height / (item.height || 1)) };
}

/** An outline at another size. Corners keep their roundness, as PowerPoint does it by the shorter side. */
function refit(shape: Shape, sx: number, sy: number): Shape {
  if (shape.kind === 'box') return { kind: 'box', radius: shape.radius.map((r) => r * Math.min(sx, sy)) as [number, number, number, number] };
  if (shape.kind === 'line') return scaleLine(shape, sx, sy);
  if (shape.kind === 'path') {
    let i = 0;
    return { kind: 'path', d: shape.d.replace(/-?\d*\.?\d+(?:e-?\d+)?/g, (n) => String(Math.round(Number(n) * (i++ % 2 === 0 ? sx : sy) * 1000) / 1000)) };
  }
  return shape;
}

const plain = (name: string, frame: Frame, more: Partial<Item>): Item => ({ name, ...frame, shape: BOX, fill: null, stroke: null, shadow: null, text: null, items: null, ...more });

/** PowerPoint's usual table style in its seven colours. Files made by scripts name it and leave its rules out. */
const USUAL_TABLES: Record<string, string> = {
  '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}': 'dk1',
  '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': 'accent1',
  '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': 'accent2',
  '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': 'accent3',
  '{00A15C55-8517-42AA-B614-E9B94910E393}': 'accent4',
  '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': 'accent5',
  '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': 'accent6',
};

function usualTable(id: string): Xml | undefined {
  const color = USUAL_TABLES[id.toUpperCase()];
  if (!color) return undefined;
  const fill = (tint = '') => `<fill><solidFill><schemeClr val="${color}">${tint && `<tint val="${tint}"/>`}</schemeClr></solidFill></fill>`;
  const line = (side: string, width = 12700) => `<${side}><ln w="${width}"><solidFill><schemeClr val="lt1"/></solidFill></ln></${side}>`;
  const strong = (name: string, sides = '') => `<${name}><tcTxStyle b="on"><schemeClr val="lt1"/></tcTxStyle><tcStyle><tcBdr>${sides}</tcBdr>${fill()}</tcStyle></${name}>`;
  return parseXml(
    `<tblStyle><wholeTbl><tcTxStyle><schemeClr val="dk1"/></tcTxStyle><tcStyle><tcBdr>${['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map((s) => line(s)).join('')}</tcBdr>${fill('20000')}</tcStyle></wholeTbl>` +
      `<band1H><tcStyle>${fill('40000')}</tcStyle></band1H>${strong('firstCol')}${strong('lastRow', line('top', 38100))}${strong('firstRow', line('bottom', 38100))}</tblStyle>`,
  );
}

/** The height a cell needs when none of its lines wrap. */
function leastHeight(cell: Xml, reader: Reader): number {
  const body = child(cell, 'txBody');
  const block = body && numberOf(cell, 'rowSpan', 1) === 1 && !flag(cell.attrs.vMerge) && !flag(cell.attrs.hMerge) ? textBlock(body, [], reader.defaults ? [reader.defaults] : [], reader.sheet, reader.part) : null;
  if (!block) return 0;
  const properties = child(cell, 'tcPr');
  return block.paragraphs.reduce((sum, p) => sum + Math.max(...p.runs.map((r) => r.size)) * 1.2, (numberOf(properties, 'marT', 45720) + numberOf(properties, 'marB', 45720)) / EMU);
}

function readTable(table: Xml, frame: Frame, name: string, reader: Reader, place: Place): Item {
  const { sheet, part } = reader;
  const settings = child(table, 'tblPr');
  const id = child(settings, 'tableStyleId')?.text.trim() || '';
  const style = all(reader.tables, 'tblStyle').find((s) => s.attrs.styleId === id) || usualTable(id);
  const widths = all(child(table, 'tblGrid'), 'gridCol').map((c) => numberOf(c, 'w') / EMU);
  const rows = all(table, 'tr');
  // Rows are at least as high as their words, whatever the file says. Some programs write no height at all.
  const heights = rows.map((r) => Math.max(numberOf(r, 'h') / EMU, ...all(r, 'tc').map((cell) => leastHeight(cell, reader))));
  const sum = (list: number[], from: number, count: number) => list.slice(from, from + count).reduce((a, b) => a + b, 0);
  const cells: Item[] = [];
  const edges: Item[] = [];
  rows.forEach((row, r) => {
    all(row, 'tc').forEach((cell, c) => {
      if (flag(cell.attrs.hMerge) || flag(cell.attrs.vMerge)) return;
      const box = { x: frame.x + sum(widths, 0, c), y: frame.y + sum(heights, 0, r), width: sum(widths, c, numberOf(cell, 'gridSpan', 1)), height: sum(heights, r, numberOf(cell, 'rowSpan', 1)), turn: 0, flipX: false, flipY: false };
      const properties = child(cell, 'tcPr');
      // The parts of a table style that count for this cell, the more special ones last.
      const first = flag(settings?.attrs.firstRow);
      const parts = ['wholeTbl'];
      if (flag(settings?.attrs.bandRow) && !(first && r === 0)) parts.push((r - (first ? 1 : 0)) % 2 === 0 ? 'band1H' : 'band2H');
      if (flag(settings?.attrs.firstCol) && c === 0) parts.push('firstCol');
      if (flag(settings?.attrs.lastRow) && r === rows.length - 1) parts.push('lastRow');
      if (first && r === 0) parts.push('firstRow');
      const looks = parts.map((p) => child(style, p)).filter((p): p is Xml => p !== undefined);
      let fill = fillOf(properties, sheet, part);
      for (let i = looks.length - 1; i >= 0 && fill === undefined; i--) fill = fillOf(child(looks[i], 'tcStyle', 'fill'), sheet, part);
      const said = looks.map((l) => child(l, 'tcTxStyle')).filter((l): l is Xml => l !== undefined);
      const tone = said.map((l) => toneOf(l, sheet)).filter((t): t is Tone => t !== null).pop();
      const bold = last(said, 'b') === 'on';
      const lists = [reader.defaults, saidBy(tone, bold)].filter((l): l is Xml => l !== undefined);
      const body = child(cell, 'txBody');
      const inset = (attr: string, usual: number) => numberOf(properties, attr, usual) / EMU;
      const block = body && textBlock(body, [], lists, sheet, part);
      const text: TextBlock | null = block ? { ...block, anchor: { ctr: 'middle', b: 'bottom' }[properties?.attrs.anchor || ''] as TextBlock['anchor'] || 'top', inset: [inset('marL', 91440), inset('marT', 45720), inset('marR', 91440), inset('marB', 45720)] } : null;
      if (fill || text) cells.push(place(plain(text ? 'Cell' : 'Empty cell', box, { fill: fill ?? null, text })));

      const border = (own: string, inside: string, outside: string, atEdge: boolean) => {
        let stroke = strokeOf(child(properties, own), sheet, part, undefined, 12700);
        for (let i = looks.length - 1; i >= 0 && stroke === undefined; i--) {
          const sides = child(looks[i], 'tcStyle', 'tcBdr');
          stroke = strokeOf(child(sides, atEdge ? outside : inside, 'ln') || child(sides, outside, 'ln'), sheet, part, undefined, 12700);
        }
        return stroke;
      };
      const rule = (stroke: Stroke | null | undefined, x1: number, y1: number, x2: number, y2: number) => {
        if (!stroke || stroke.width === 0 || stroke.alpha === 0) return;
        const at = { x: x1, y: y1, width: x2 - x1, height: y2 - y1, turn: 0, flipX: false, flipY: false };
        edges.push(place(plain('Rule', at, { shape: { kind: 'line', points: [[0, 0], [x2 - x1, y2 - y1]], start: 'none', end: 'none' }, stroke })));
      };
      const { x, y, width, height } = box;
      const lastRow = r + numberOf(cell, 'rowSpan', 1) >= rows.length;
      const lastColumn = c + numberOf(cell, 'gridSpan', 1) >= widths.length;
      if (r === 0) rule(border('lnT', 'insideH', 'top', true), x, y, x + width, y);
      if (c === 0) rule(border('lnL', 'insideV', 'left', true), x, y, x, y + height);
      rule(border('lnB', 'insideH', 'bottom', lastRow), x, y + height, x + width, y + height);
      rule(border('lnR', 'insideV', 'right', lastColumn), x + width, y, x + width, y + height);
    });
  });
  return { ...place(plain(name, { ...frame, width: sum(widths, 0, widths.length), height: sum(heights, 0, heights.length) }, {})), items: cells.concat(edges) };
}

function readTree(nodes: ReadonlyArray<Xml>, reader: Reader, place: Place, group: Fill | null): Item[] {
  const out: Item[] = [];
  for (const node of nodes) {
    if (node.name === 'AlternateContent') {
      // The fallback is what older programs show. It is a picture, where the other one is something only Office draws.
      const fallback = child(node, 'Fallback');
      out.push(...readTree(fallback && fallback.children.length > 0 ? fallback.children : child(node, 'Choice')?.children || [], reader, place, group));
      continue;
    }
    if (isHidden(node)) continue;
    if (reader.behind && placeholder(node)) continue;
    if (node.name === 'sp' || node.name === 'pic' || node.name === 'cxnSp') {
      const item = readShape(node, reader, place, group);
      if (item) out.push(item);
    } else if (node.name === 'grpSp') {
      const properties = child(node, 'grpSpPr');
      const move = child(properties, 'xfrm');
      const frame = frameOf(move);
      if (!frame) continue;
      const inner = { x: numberOf(child(move, 'chOff'), 'x') / EMU, y: numberOf(child(move, 'chOff'), 'y') / EMU, width: numberOf(child(move, 'chExt'), 'cx') / EMU, height: numberOf(child(move, 'chExt'), 'cy') / EMU };
      const items = readTree(node.children, reader, placeIn(frame, inner, place), fillOf(properties, reader.sheet, reader.part, undefined, group) ?? group);
      if (items.length > 0) out.push({ ...place(plain(nameOf(node), frame, {})), items });
    } else if (node.name === 'graphicFrame') {
      const frame = frameOf(child(node, 'xfrm'));
      const data = child(node, 'graphic', 'graphicData');
      if (!frame || !data) continue;
      const table = child(data, 'tbl');
      if (table) {
        out.push(readTable(table, frame, nameOf(node), reader, place));
        continue;
      }
      const drawing = diagram(data, reader);
      if (drawing) {
        const inner: Reader = { ...reader, part: drawing, behind: false };
        const shift: Place = (item) => place({ ...item, x: item.x + frame.x, y: item.y + frame.y });
        const items = readTree(child(drawing.xml, 'spTree')?.children || [], inner, shift, group);
        if (items.length > 0) out.push({ ...place(plain(nameOf(node), frame, {})), items });
        continue;
      }
      const embedded = deep(data, 'pic')[0];
      const item = embedded && readShape(embedded, reader, place, group);
      if (item) {
        out.push(item);
        continue;
      }
      const uri = data.attrs.uri || '';
      const [remark, called] = /chart/.test(uri) ? [CHART, 'Chart'] : /diagram/.test(uri) ? [SMART, 'SmartArt'] : [THING, 'Object'];
      reader.notes.add(remark);
      out.push(place(plain(`${called}, not imported`, frame, { fill: { kind: 'solid', hex: '#EDEDEF', alpha: 1 } })));
    }
  }
  return out;
}

/** SmartArt keeps a copy of itself as plain shapes in a part of its own. */
function diagram(data: Xml, reader: Reader): Part | null {
  const link = reader.part.links.get(linked(child(data, 'relIds'), 'dm'));
  const model = link && !link.outside ? reader.open(link.target) : null;
  const relation = deep(model?.xml, 'dataModelExt')[0]?.attrs.relId;
  const drawing = relation ? reader.part.links.get(relation) : undefined;
  return drawing ? reader.open(drawing.target) : null;
}

// ---- The file ----

function readTheme(part: Part | null): Theme {
  const elements = child(part?.xml, 'themeElements');
  if (!elements) return FLAT_THEME;
  const colors: Record<string, string> = {};
  for (const entry of child(elements, 'clrScheme')?.children || []) {
    const color = entry.children[0];
    if (color) colors[entry.name] = `#${(color.attrs.lastClr || color.attrs.val || '000000').toUpperCase()}`;
  }
  const fonts = child(elements, 'fontScheme');
  const styles = child(elements, 'fmtScheme');
  return {
    part,
    colors: { ...FLAT_THEME.colors, ...colors },
    major: child(fonts, 'majorFont', 'latin')?.attrs.typeface || FLAT_THEME.major,
    minor: child(fonts, 'minorFont', 'latin')?.attrs.typeface || FLAT_THEME.minor,
    fills: child(styles, 'fillStyleLst')?.children || [],
    backgrounds: child(styles, 'bgFillStyleLst')?.children || [],
    lines: child(styles, 'lnStyleLst')?.children || [],
    effects: child(styles, 'effectStyleLst')?.children || [],
  };
}

const WHITE: Fill = { kind: 'solid', hex: '#FFFFFF', alpha: 1 };

/** Browsers and Figma can show these. The others are drawing commands for Windows, or video. */
const SHOWN = /\.(png|jpe?g|jfif|gif|webp|bmp|svg)$/i;

/** Nothing here plays video or sound, or opens what is embedded, and these are the largest things in a file. */
const UNUSED = /\.(mp4|m4v|mov|avi|wmv|mpe?g|mkv|webm|mp3|m4a|wav|wma|aac|ogg|bin)$|^ppt\/embeddings\//i;
/** Bytes a file may unpack to. The panel shares its memory with Figma. */
const ROOM = 600e6;

export function readPptx(bytes: Uint8Array): OpenDeck {
  let files: Record<string, Uint8Array>;
  let need = 0;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (UNUSED.test(file.name)) return false;
        need += file.originalSize;
        return need <= ROOM;
      },
    });
  } catch (_err) {
    // An old .ppt and a file with a password both start like this.
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .ppt file or one with a password. Save it as .pptx without a password first.');
    throw new Error('That file is not a PowerPoint file.');
  }
  if (need > ROOM) throw new Error('This file is too large to open here: it unpacks to more than 600 MB. Compress its pictures in PowerPoint, or split it.');
  const parts = new Map<string, Part | null>();
  const open = (path: string): Part | null => {
    const ready = parts.get(path);
    if (ready !== undefined) return ready;
    const file = files[path];
    let part: Part | null = null;
    if (file) {
      const links: Part['links'] = new Map();
      const cut = path.lastIndexOf('/') + 1;
      const list = files[`${path.slice(0, cut)}_rels/${path.slice(cut)}.rels`];
      for (const r of list ? all(parseXml(strFromU8(list)), 'Relationship') : []) {
        const outside = r.attrs.TargetMode === 'External';
        links.set(r.attrs.Id, { type: r.attrs.Type || '', target: outside ? r.attrs.Target : resolve(path, r.attrs.Target || ''), outside });
      }
      part = { path, xml: parseXml(strFromU8(file)), links };
    }
    parts.set(path, part);
    return part;
  };
  const linkedPart = (part: Part | null, kind: string): Part | null => {
    if (!part) return null;
    const link = Array.from(part.links.values()).find((l) => l.type.endsWith(`/${kind}`));
    return link ? open(link.target) : null;
  };

  const root = files['_rels/.rels'] ? all(parseXml(strFromU8(files['_rels/.rels'])), 'Relationship').find((r) => /\/officeDocument$/.test(r.attrs.Type || '')) : undefined;
  const main = open(root ? resolve('', root.attrs.Target) : 'ppt/presentation.xml');
  if (!main || main.xml.name !== 'presentation') throw new Error('That file is not a PowerPoint file.');
  const size = child(main.xml, 'sldSz');
  const width = numberOf(size, 'cx', 12192000) / EMU;
  const height = numberOf(size, 'cy', 6858000) / EMU;
  const defaults = child(main.xml, 'defaultTextStyle');
  const tables = linkedPart(main, 'tableStyles')?.xml;
  const notes = new Counter();

  const slides: Slide[] = [];
  for (const entry of all(child(main.xml, 'sldIdLst'), 'sldId')) {
    const link = main.links.get(linked(entry, 'id'));
    const part = link ? open(link.target) : null;
    if (!part) continue;
    const layout = linkedPart(part, 'slideLayout');
    const master = linkedPart(layout, 'slideMaster');
    const theme = readTheme(linkedPart(master, 'theme') || linkedPart(main, 'theme'));
    const swap = [part, layout].map((p) => child(p?.xml, 'clrMapOvr', 'overrideClrMapping')).find((m) => m !== undefined);
    const map = { ...USUAL_MAP, ...(swap || child(master?.xml, 'clrMap'))?.attrs };
    const sheet: Sheet = { part, layout, master, theme, map };
    const reader = (from: Part, behind: boolean): Reader => ({ sheet, part: from, behind, defaults, tables, notes, open });

    let background: Fill = WHITE;
    for (const from of [part, layout, master]) {
      const bg = child(from?.xml, 'cSld', 'bg');
      if (!bg || !from) continue;
      const ref = child(bg, 'bgRef');
      const own = ref ? toneOf(ref, sheet) || undefined : undefined;
      const index = numberOf(ref, 'idx');
      const list = index > 1000 ? theme.backgrounds : theme.fills;
      background = (ref ? fillOf(list[(index % 1000) - 1], sheet, theme.part || from, own) || (own && { kind: 'solid', ...own }) : fillOf(child(bg, 'bgPr'), sheet, from)) || WHITE;
      break;
    }

    const shows = (p: Part | null) => p !== null && p.xml.attrs.showMasterSp !== '0' && p.xml.attrs.showMasterSp !== 'false';
    const items: Item[] = [];
    if (master && shows(part) && shows(layout)) items.push(...readTree(shapesOf(master), reader(master, true), stay, null));
    if (layout && shows(part)) items.push(...readTree(shapesOf(layout), reader(layout, true), stay, null));
    items.push(...readTree(shapesOf(part), reader(part, false), stay, null));
    const kept = withoutMissing(items, files, notes);
    if (background.kind === 'picture' && !(SHOWN.test(background.media) && files[background.media])) background = WHITE;
    slides.push({ name: child(part.xml, 'cSld')?.attrs.name || titled(part) || titleOf(kept) || `Slide ${slides.length + 1}`, hidden: part.xml.attrs.show === '0' || part.xml.attrs.show === 'false', background, items: kept });
  }
  if (slides.length === 0) throw new Error('There are no slides in that file.');
  return { width, height, slides, notes: notes.lines(), media: (path) => files[path] || null };
}

/** What the title of a slide says. */
function titled(part: Part): string {
  const title = shapesOf(part).find((s) => isTitle(placeholder(s)));
  return deep(title, 't').map((t) => t.text).join('').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Takes out pictures nothing here can draw, and says so. */
function withoutMissing(items: Item[], files: Record<string, Uint8Array>, notes: Counter): Item[] {
  return items.flatMap((item) => {
    if (item.items) return [{ ...item, items: withoutMissing(item.items, files, notes) }];
    if (item.fill?.kind !== 'picture' || (SHOWN.test(item.fill.media) && files[item.fill.media])) return [item];
    notes.add(PICTURE);
    return item.stroke || item.text ? [{ ...item, fill: null }] : [];
  });
}
