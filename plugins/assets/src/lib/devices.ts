// Device shells as plain geometry. Give a screen size, get the outer size, the screen rectangle, the bezels and a
// short list of rectangles and ellipses to draw. The sandbox turns the list into layers and the panel into an SVG
// preview, so both always agree. The shapes are generic outlines: no maker's design and no marks.
import { hexToRgb, hslToRgb, luminance, rgbToHsl, type RGB } from '@ofp/shared';
import type { Radii } from './svg';

export type DeviceKind =
  | 'phone' | 'phone-pill' | 'phone-notch' | 'phone-punch' | 'phone-home' | 'fold-open' | 'fold-closed'
  | 'tablet' | 'tablet-slim' | 'tablet-home'
  | 'laptop' | 'laptop-slim' | 'monitor' | 'monitor-wide' | 'desktop'
  | 'watch' | 'watch-round' | 'tv'
  | 'browser' | 'browser-tabs' | 'browser-minimal'
  | 'poster' | 'poster-frame' | 'book' | 'card' | 'billboard';

/** frame: the screen takes the frame's own size. device: the screen keeps the device's proportions and the frame fills it. */
export type FitMode = 'frame' | 'device';

export type DeviceGroup = 'phones' | 'tablets' | 'computers' | 'wearables' | 'browser' | 'print';

export const DEVICE_GROUPS: ReadonlyArray<{ id: DeviceGroup; label: string }> = [
  { id: 'phones', label: 'Phones' },
  { id: 'tablets', label: 'Tablets' },
  { id: 'computers', label: 'Computers' },
  { id: 'wearables', label: 'Watch and TV' },
  { id: 'browser', label: 'Browser' },
  { id: 'print', label: 'Print' },
];

export interface DeviceDef {
  kind: DeviceKind;
  label: string;
  group: DeviceGroup;
  /** Screen proportions (width over height) when the device keeps its own shape, and a typical size for previews. */
  sample: { width: number; height: number };
  /** Phones and tablets turn to landscape when the frame is wider than it is tall. */
  turns: boolean;
  /** The narrowest and widest picture the solid can carry and still look like itself, upright. */
  range: [number, number];
}

export const DEVICES: ReadonlyArray<DeviceDef> = [
  { kind: 'phone', label: 'Phone', group: 'phones', sample: { width: 360, height: 780 }, turns: true, range: [0.42, 0.6] },
  { kind: 'phone-pill', label: 'Phone, pill', group: 'phones', sample: { width: 393, height: 852 }, turns: true, range: [0.42, 0.6] },
  { kind: 'phone-notch', label: 'Phone, notch', group: 'phones', sample: { width: 390, height: 844 }, turns: true, range: [0.42, 0.6] },
  { kind: 'phone-punch', label: 'Phone, punch hole', group: 'phones', sample: { width: 412, height: 915 }, turns: true, range: [0.42, 0.6] },
  { kind: 'phone-home', label: 'Phone, home button', group: 'phones', sample: { width: 375, height: 667 }, turns: true, range: [0.5, 0.7] },
  { kind: 'fold-open', label: 'Foldable, open', group: 'phones', sample: { width: 840, height: 757 }, turns: false, range: [0.9, 1.3] },
  { kind: 'fold-closed', label: 'Foldable, closed', group: 'phones', sample: { width: 376, height: 840 }, turns: false, range: [0.38, 0.56] },
  { kind: 'tablet', label: 'Tablet', group: 'tablets', sample: { width: 768, height: 1024 }, turns: true, range: [0.6, 0.85] },
  { kind: 'tablet-slim', label: 'Tablet, slim', group: 'tablets', sample: { width: 834, height: 1194 }, turns: true, range: [0.6, 0.85] },
  { kind: 'tablet-home', label: 'Tablet, home button', group: 'tablets', sample: { width: 768, height: 1024 }, turns: true, range: [0.6, 0.85] },
  { kind: 'laptop', label: 'Laptop', group: 'computers', sample: { width: 1440, height: 900 }, turns: false, range: [1.3, 1.9] },
  { kind: 'laptop-slim', label: 'Laptop, slim', group: 'computers', sample: { width: 1512, height: 982 }, turns: false, range: [1.3, 1.9] },
  { kind: 'monitor', label: 'Monitor', group: 'computers', sample: { width: 1920, height: 1080 }, turns: false, range: [1.25, 2.1] },
  { kind: 'monitor-wide', label: 'Monitor, wide', group: 'computers', sample: { width: 2560, height: 1080 }, turns: false, range: [2, 3.6] },
  { kind: 'desktop', label: 'Desktop', group: 'computers', sample: { width: 1920, height: 1080 }, turns: false, range: [1.25, 2.1] },
  { kind: 'watch', label: 'Watch, square', group: 'wearables', sample: { width: 198, height: 242 }, turns: false, range: [0.78, 1] },
  { kind: 'watch-round', label: 'Watch, round', group: 'wearables', sample: { width: 192, height: 192 }, turns: false, range: [1, 1] },
  { kind: 'tv', label: 'TV', group: 'wearables', sample: { width: 1920, height: 1080 }, turns: false, range: [1.5, 2.4] },
  { kind: 'browser', label: 'Browser', group: 'browser', sample: { width: 1440, height: 900 }, turns: false, range: [0.7, 2.4] },
  { kind: 'browser-tabs', label: 'Browser, tabs', group: 'browser', sample: { width: 1440, height: 900 }, turns: false, range: [0.7, 2.4] },
  { kind: 'browser-minimal', label: 'Browser, minimal', group: 'browser', sample: { width: 1440, height: 900 }, turns: false, range: [0.7, 2.4] },
  { kind: 'poster', label: 'Poster', group: 'print', sample: { width: 594, height: 841 }, turns: false, range: [0.4, 2.5] },
  { kind: 'poster-frame', label: 'Framed poster', group: 'print', sample: { width: 594, height: 841 }, turns: false, range: [0.4, 2.5] },
  { kind: 'book', label: 'Book cover', group: 'print', sample: { width: 600, height: 900 }, turns: false, range: [0.6, 1.1] },
  { kind: 'card', label: 'Business card', group: 'print', sample: { width: 850, height: 550 }, turns: false, range: [0.5, 2] },
  { kind: 'billboard', label: 'Billboard', group: 'print', sample: { width: 1800, height: 900 }, turns: false, range: [1.2, 4] },
];

export function deviceDef(kind: DeviceKind): DeviceDef {
  for (const d of DEVICES) if (d.kind === kind) return d;
  return DEVICES[0];
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

/** body: the shell colour. detail: buttons, hinges and stands. field: the address field. glass: the near-black front around
 * a screen and its cut-outs. lens: a camera in it. fold: a crease, drawn faintly. paper: the white of a card or of pages.
 * edge: only a faint line, around a window or a sheet that would be lost on a white page. */
export type PartRole = 'body' | 'detail' | 'field' | 'glass' | 'lens' | 'fold' | 'paper' | 'edge';

/** How dark a fold and an edge are: black at this opacity. */
export const SHADE = 0.16;

export interface Part extends Rect {
  name: string;
  shape: 'rect' | 'ellipse';
  role: PartRole;
  radii: Radii;
  /** Width of an inside outline in the line colour, or 0 for none. */
  outline: number;
}

export interface DeviceGeometry {
  kind: DeviceKind;
  /** Outer size of the whole device. */
  width: number;
  height: number;
  /** Where the frame goes. */
  screen: Rect & { radii: Radii };
  /** Shell thickness around the screen, measured on the part that holds it (a laptop's lid, a monitor's body). */
  bezel: { top: number; right: number; bottom: number; left: number };
  /** Shell parts, bottom layer first. The screen is drawn above all of them. */
  parts: Part[];
  /** Parts drawn above the screen: a notch, a camera, a fold. */
  over?: Part[];
}

const MIN_SCREEN = 16;
const whole = (v: number) => Math.max(MIN_SCREEN, Math.round(isFinite(v) ? v : MIN_SCREEN));
const all = (r: number): Radii => [r, r, r, r];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The screen size a device gets for a frame of the given size. */
export function screenSize(kind: DeviceKind, frameWidth: number, frameHeight: number, fit: FitMode): Size {
  const width = whole(frameWidth);
  const height = whole(frameHeight);
  if (fit === 'frame') return { width, height };
  const def = deviceDef(kind);
  const portrait = def.sample.width / def.sample.height;
  const aspect = def.turns && width > height ? 1 / portrait : portrait;
  return { width, height: whole(width / aspect) };
}

function rect(name: string, role: PartRole, x: number, y: number, width: number, height: number, radii: Radii = all(0), outline = 0): Part {
  return { name, shape: 'rect', role, x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height), radii, outline };
}

function dot(name: string, role: PartRole, cx: number, cy: number, d: number): Part {
  return { name, shape: 'ellipse', role, x: Math.round(cx - d / 2), y: Math.round(cy - d / 2), width: d, height: d, radii: all(0), outline: 0 };
}

function phone(sw: number, sh: number): DeviceGeometry {
  const short = Math.min(sw, sh);
  const b = Math.max(6, Math.round(short * 0.04));
  const r = Math.round(short * 0.11);
  const width = sw + b * 2;
  const height = sh + b * 2;
  const slit = { long: Math.round(short * 0.14), thick: Math.max(2, Math.round(b * 0.25)) };
  const landscape = sw > sh;
  const speaker = landscape
    ? rect('Speaker', 'detail', (b - slit.thick) / 2, (height - slit.long) / 2, slit.thick, slit.long, all(slit.thick / 2))
    : rect('Speaker', 'detail', (width - slit.long) / 2, (b - slit.thick) / 2, slit.long, slit.thick, all(slit.thick / 2));
  return {
    kind: 'phone',
    width,
    height,
    screen: { x: b, y: b, width: sw, height: sh, radii: all(r) },
    bezel: { top: b, right: b, bottom: b, left: b },
    parts: [rect('Body', 'body', 0, 0, width, height, all(r + b), 1), speaker],
  };
}

function tablet(sw: number, sh: number): DeviceGeometry {
  const short = Math.min(sw, sh);
  const b = Math.max(8, Math.round(short * 0.045));
  const r = Math.round(short * 0.03);
  const width = sw + b * 2;
  const height = sh + b * 2;
  const d = Math.max(3, Math.round(b * 0.3));
  return {
    kind: 'tablet',
    width,
    height,
    screen: { x: b, y: b, width: sw, height: sh, radii: all(r) },
    bezel: { top: b, right: b, bottom: b, left: b },
    parts: [rect('Body', 'body', 0, 0, width, height, all(r + b), 1), dot('Camera', 'detail', width / 2, b / 2, d)],
  };
}

function laptop(sw: number, sh: number): DeviceGeometry {
  const b = Math.max(6, Math.round(sw * 0.018));
  const chin = Math.round(b * 1.5);
  const lidWidth = sw + b * 2;
  const lidHeight = b + sh + chin;
  const r = Math.round(b * 1.1);
  const width = Math.round(lidWidth * 1.16);
  const baseHeight = Math.max(8, Math.round(lidWidth * 0.02));
  const lidX = Math.round((width - lidWidth) / 2);
  const hinge = Math.max(2, Math.round(baseHeight * 0.3));
  const baseRadius = Math.round(baseHeight * 0.6);
  const d = Math.max(2, Math.round(b * 0.3));
  return {
    kind: 'laptop',
    width,
    height: lidHeight + baseHeight,
    screen: { x: lidX + b, y: b, width: sw, height: sh, radii: all(Math.max(0, r - b)) },
    bezel: { top: b, right: b, bottom: chin, left: b },
    parts: [
      rect('Lid', 'body', lidX, 0, lidWidth, lidHeight, [r, r, 0, 0], 1),
      dot('Camera', 'detail', width / 2, b / 2, d),
      rect('Base', 'body', 0, lidHeight, width, baseHeight, [2, 2, baseRadius, baseRadius], 1),
      rect('Hinge', 'detail', lidX, lidHeight, lidWidth, hinge),
    ],
  };
}

function monitor(sw: number, sh: number): DeviceGeometry {
  const b = Math.max(6, Math.round(sw * 0.012));
  const chin = Math.round(b * 2.4);
  const width = sw + b * 2;
  const bodyHeight = b + sh + chin;
  const neckWidth = Math.round(width * 0.1);
  const neckHeight = Math.round(bodyHeight * 0.12);
  const footWidth = Math.round(width * 0.3);
  const footHeight = Math.max(6, Math.round(bodyHeight * 0.022));
  const light = Math.max(2, Math.round(chin * 0.18));
  return {
    kind: 'monitor',
    width,
    height: bodyHeight + neckHeight + footHeight,
    screen: { x: b, y: b, width: sw, height: sh, radii: all(0) },
    bezel: { top: b, right: b, bottom: chin, left: b },
    parts: [
      rect('Neck', 'detail', (width - neckWidth) / 2, bodyHeight, neckWidth, neckHeight),
      rect('Foot', 'body', (width - footWidth) / 2, bodyHeight + neckHeight, footWidth, footHeight, all(Math.round(footHeight / 2)), 1),
      rect('Body', 'body', 0, 0, width, bodyHeight, all(Math.round(b * 0.9)), 1),
      dot('Light', 'detail', width / 2, b + sh + chin / 2, light),
    ],
  };
}

function browser(sw: number, sh: number): DeviceGeometry {
  const bar = clamp(Math.round(sw * 0.032), 28, 64);
  const r = Math.round(bar * 0.25);
  const d = Math.round(bar * 0.26);
  const gap = Math.round(d * 0.6);
  const inset = Math.round(bar * 0.4);
  const parts: Part[] = [rect('Window', 'body', 0, 0, sw, bar + sh, all(r), 1)];
  const buttonsEnd = inset + d * 3 + gap * 2;
  if (buttonsEnd + inset <= sw) {
    for (let i = 0; i < 3; i++) parts.push(dot(`Button ${i + 1}`, 'detail', inset + d / 2 + i * (d + gap), bar / 2, d));
  }
  const fieldX = buttonsEnd + Math.round(bar * 0.5);
  const fieldWidth = sw - fieldX - inset;
  const fieldHeight = Math.round(bar * 0.56);
  if (fieldWidth >= bar) parts.push(rect('Address field', 'field', fieldX, (bar - fieldHeight) / 2, fieldWidth, fieldHeight, all(Math.round(fieldHeight * 0.3))));
  return {
    kind: 'browser',
    width: sw,
    height: bar + sh,
    screen: { x: 0, y: bar, width: sw, height: sh, radii: [0, 0, r, r] },
    bezel: { top: bar, right: 0, bottom: 0, left: 0 },
    parts,
    over: [rect('Edge', 'edge', 0, 0, sw, bar + sh, all(r), 1)],
  };
}

interface GlassPhone {
  /** Metal edge, then glass, as shares of the short side. */
  edge: number;
  glass: number;
  corner: number;
  cut: 'pill' | 'notch' | 'punch';
}

const PHONES: { [kind: string]: GlassPhone } = {
  'phone-pill': { edge: 0.014, glass: 0.026, corner: 0.15, cut: 'pill' },
  'phone-notch': { edge: 0.014, glass: 0.042, corner: 0.12, cut: 'notch' },
  'phone-punch': { edge: 0.012, glass: 0.022, corner: 0.085, cut: 'punch' },
};

/** A phone with a metal edge around a glass front. Cut-outs sit on the edge that was the top before it was turned. */
function glassPhone(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const s = PHONES[kind];
  const short = Math.min(sw, sh);
  const edge = Math.max(2, Math.round(short * s.edge));
  const glass = Math.max(2, Math.round(short * s.glass));
  const b = edge + glass;
  const r = Math.round(short * s.corner);
  const width = sw + b * 2;
  const height = sh + b * 2;
  const landscape = sw > sh;
  const over: Part[] = [];
  // `long` runs along the short side of the phone, `deep` away from its top.
  const cut = (name: string, role: PartRole, from: number, long: number, deep: number, radii: (l: boolean) => Radii) => {
    const l = Math.max(1, Math.round(long));
    const d = Math.max(1, Math.round(deep));
    over.push(
      landscape
        ? rect(name, role, b + from, b + Math.round((sh - l) / 2), d, l, radii(true))
        : rect(name, role, b + Math.round((sw - l) / 2), b + from, l, d, radii(false)),
    );
  };
  if (s.cut === 'pill') cut('Camera pill', 'glass', Math.round(short * 0.022), short * 0.27, short * 0.078, () => all(Math.round(short * 0.039)));
  else if (s.cut === 'punch') cut('Camera', 'glass', Math.round(short * 0.03), short * 0.052, short * 0.052, () => all(Math.round(short * 0.026)));
  else {
    const q = Math.round(short * 0.045);
    cut('Notch', 'glass', 0, short * 0.46, short * 0.075, (turned) => (turned ? [0, q, q, 0] : [0, 0, q, q]));
  }
  return {
    kind,
    width,
    height,
    screen: { x: b, y: b, width: sw, height: sh, radii: all(r) },
    bezel: { top: b, right: b, bottom: b, left: b },
    parts: [rect('Body', 'body', 0, 0, width, height, all(r + b), 1), rect('Glass', 'glass', edge, edge, width - edge * 2, height - edge * 2, all(r + glass))],
    over,
  };
}

/** A device with a home button: wide glass above and below the screen (beside it when turned). */
function homeButton(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const isPhone = kind === 'phone-home';
  const short = Math.min(sw, sh);
  const side = Math.max(4, Math.round(short * (isPhone ? 0.05 : 0.045)));
  const end = Math.max(8, Math.round(short * (isPhone ? 0.22 : 0.12)));
  const landscape = sw > sh;
  const bezel = landscape ? { top: side, right: end, bottom: side, left: end } : { top: end, right: side, bottom: end, left: side };
  const width = sw + bezel.left + bezel.right;
  const height = sh + bezel.top + bezel.bottom;
  const r = Math.round(short * (isPhone ? 0.15 : 0.06));
  const d = Math.max(4, Math.round(end * 0.62));
  const slit = { long: Math.max(2, Math.round(short * 0.15)), thick: Math.max(2, Math.round(short * 0.014)) };
  const button = landscape ? dot('Home button', 'detail', width - end / 2, height / 2, d) : dot('Home button', 'detail', width / 2, height - end / 2, d);
  const inner = Math.max(2, d - Math.max(2, Math.round(d * 0.1)) * 2);
  const face = { ...button, name: 'Home button face', role: 'body' as PartRole, x: button.x + Math.round((d - inner) / 2), y: button.y + Math.round((d - inner) / 2), width: inner, height: inner };
  const speaker = landscape
    ? rect('Speaker', 'detail', (end - slit.thick) / 2, (height - slit.long) / 2, slit.thick, slit.long, all(slit.thick / 2))
    : rect('Speaker', 'detail', (width - slit.long) / 2, (end - slit.thick) / 2, slit.long, slit.thick, all(slit.thick / 2));
  const camera = dot('Camera', 'detail', landscape ? end / 2 : width / 2, landscape ? height / 2 : end / 2, Math.max(2, Math.round(end * 0.12)));
  return {
    kind,
    width,
    height,
    screen: { x: bezel.left, y: bezel.top, width: sw, height: sh, radii: all(0) },
    bezel,
    parts: [rect('Body', 'body', 0, 0, width, height, all(r), 1), isPhone ? speaker : camera, button, face],
  };
}

function foldable(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const open = kind === 'fold-open';
  const short = Math.min(sw, sh);
  const edge = Math.max(2, Math.round(short * (open ? 0.008 : 0.014)));
  const glass = Math.max(3, Math.round(short * (open ? 0.024 : 0.034)));
  const b = edge + glass;
  const r = Math.round(short * (open ? 0.045 : 0.09));
  const tight = Math.round(r * 0.25);
  const hinge = open ? 0 : Math.max(3, Math.round(short * 0.035));
  const width = sw + b * 2 + hinge;
  const height = sh + b * 2;
  const d = Math.max(3, Math.round(short * (open ? 0.026 : 0.056)));
  const body: Radii = open ? all(r + b) : [tight + b, r + b, r + b, tight + b];
  const parts = [rect('Body', 'body', hinge, 0, width - hinge, height, body, 1), rect('Glass', 'glass', hinge + edge, edge, width - hinge - edge * 2, height - edge * 2, open ? all(r + glass) : [tight + glass, r + glass, r + glass, tight + glass])];
  if (!open) parts.unshift(rect('Hinge', 'detail', 0, Math.round(height * 0.012), hinge * 2, height - Math.round(height * 0.012) * 2, all(Math.round(hinge * 0.6)), 1));
  const over = [dot('Camera', 'glass', open ? b + sw * 0.75 : hinge + b + sw / 2, b + d * 1.3, d)];
  // The fold shows as a fine line down the middle.
  if (open) over.unshift(rect('Fold', 'fold', b + sw / 2 - Math.max(1, Math.round(sw * 0.0025)) / 2, b, Math.max(1, Math.round(sw * 0.0025)), sh));
  return {
    kind,
    width,
    height,
    screen: { x: hinge + b, y: b, width: sw, height: sh, radii: open ? all(r) : [tight, r, r, tight] },
    bezel: { top: b, right: b, bottom: b, left: b },
    parts,
    over,
  };
}

function slimTablet(sw: number, sh: number): DeviceGeometry {
  const short = Math.min(sw, sh);
  const edge = Math.max(2, Math.round(short * 0.006));
  const glass = Math.max(4, Math.round(short * 0.03));
  const b = edge + glass;
  const r = Math.round(short * 0.036);
  const width = sw + b * 2;
  const height = sh + b * 2;
  return {
    kind: 'tablet-slim',
    width,
    height,
    screen: { x: b, y: b, width: sw, height: sh, radii: all(r) },
    bezel: { top: b, right: b, bottom: b, left: b },
    parts: [rect('Body', 'body', 0, 0, width, height, all(r + b), 1), rect('Glass', 'glass', edge, edge, width - edge * 2, height - edge * 2, all(r + glass)), dot('Camera', 'lens', width / 2, edge + glass / 2, Math.max(3, Math.round(glass * 0.3)))],
  };
}

function slimLaptop(sw: number, sh: number): DeviceGeometry {
  const edge = Math.max(2, Math.round(sw * 0.003));
  const glass = Math.max(4, Math.round(sw * 0.011));
  const b = edge + glass;
  const chin = Math.round(b * 1.7);
  const r = Math.round(sw * 0.016);
  const lidWidth = sw + b * 2;
  const lidHeight = b + sh + chin;
  const width = Math.round(lidWidth * 1.14);
  const lidX = Math.round((width - lidWidth) / 2);
  const base = Math.max(6, Math.round(lidWidth * 0.017));
  const lip = Math.max(2, Math.round(base * 0.35));
  const notch = { width: Math.round(sw * 0.1), height: Math.max(3, Math.round(sw * 0.02)) };
  const q = Math.round(notch.height * 0.4);
  return {
    kind: 'laptop-slim',
    width,
    height: lidHeight + base,
    screen: { x: lidX + b, y: b, width: sw, height: sh, radii: [Math.round(r * 0.7), Math.round(r * 0.7), 0, 0] },
    bezel: { top: b, right: b, bottom: chin, left: b },
    parts: [
      rect('Lid', 'body', lidX, 0, lidWidth, lidHeight, [r + b, r + b, 0, 0], 1),
      rect('Glass', 'glass', lidX + edge, edge, lidWidth - edge * 2, lidHeight - edge, [r + glass, r + glass, 0, 0]),
      rect('Base', 'body', 0, lidHeight, width, base, [2, 2, Math.round(base * 0.7), Math.round(base * 0.7)], 1),
      rect('Lip', 'detail', (width - Math.round(lidWidth * 0.14)) / 2, lidHeight, Math.round(lidWidth * 0.14), lip, [0, 0, lip, lip]),
    ],
    over: [rect('Notch', 'glass', lidX + b + (sw - notch.width) / 2, b, notch.width, Math.min(notch.height, sh), [0, 0, q, q]), dot('Camera', 'lens', width / 2, b + Math.min(notch.height, sh) / 2, Math.max(1, Math.round(notch.height * 0.24)))],
  };
}

interface Display {
  edge: number;
  glass: number;
  /** Below the screen, as a share of the width; in the body colour when `solid`. */
  chin: number;
  solid: boolean;
  foot: 'plate' | 'blades';
  neck: number;
}

const DISPLAYS: { [kind: string]: Display } = {
  'monitor-wide': { edge: 0.002, glass: 0.006, chin: 0.01, solid: false, foot: 'plate', neck: 0.24 },
  desktop: { edge: 0.003, glass: 0.012, chin: 0.062, solid: true, foot: 'plate', neck: 0.15 },
  tv: { edge: 0.002, glass: 0.004, chin: 0.008, solid: false, foot: 'blades', neck: 0.07 },
};

function display(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const s = DISPLAYS[kind];
  const edge = Math.max(1, Math.round(sw * s.edge));
  const glass = Math.max(2, Math.round(sw * s.glass));
  const b = edge + glass;
  const chin = Math.max(b, Math.round(sw * s.chin) + edge);
  const width = sw + b * 2;
  const body = b + sh + chin;
  const r = Math.round(sw * (kind === 'tv' ? 0.004 : 0.01));
  const neck = Math.max(4, Math.round(body * s.neck));
  const foot = Math.max(3, Math.round(sw * 0.008));
  const glassHeight = s.solid ? glass * 2 + sh : body - edge * 2;
  const parts: Part[] = [];
  if (s.foot === 'plate') {
    const neckWidth = Math.round(width * (kind === 'desktop' ? 0.13 : 0.08));
    const footWidth = Math.round(width * (kind === 'desktop' ? 0.28 : 0.24));
    parts.push(rect('Neck', 'detail', (width - neckWidth) / 2, body, neckWidth, neck), rect('Foot', 'body', (width - footWidth) / 2, body + neck, footWidth, foot, [Math.round(foot / 2), Math.round(foot / 2), 1, 1], 1));
  } else {
    const leg = Math.max(2, Math.round(sw * 0.008));
    const blade = Math.max(4, Math.round(sw * 0.05));
    for (const side of [0.16, 0.84]) {
      const x = Math.round(width * side);
      parts.push(rect('Leg', 'detail', x - leg / 2, body, leg, neck), rect('Foot', 'detail', x - blade / 2, body + neck, blade, foot, all(Math.round(foot / 2))));
    }
  }
  parts.push(rect('Body', 'body', 0, 0, width, body, all(r), 1), rect('Glass', 'glass', edge, edge, width - edge * 2, glassHeight, s.solid ? [Math.max(0, r - edge), Math.max(0, r - edge), 0, 0] : all(Math.max(0, r - edge))));
  return {
    kind,
    width,
    height: body + neck + foot,
    screen: { x: b, y: b, width: sw, height: sh, radii: all(0) },
    bezel: { top: b, right: b, bottom: chin, left: b },
    parts,
  };
}

function watch(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const round = kind === 'watch-round';
  const short = Math.min(sw, sh);
  const edge = Math.max(2, Math.round(short * (round ? 0.05 : 0.035)));
  const glass = Math.max(3, Math.round(short * (round ? 0.05 : 0.075)));
  const b = edge + glass;
  const caseWidth = sw + b * 2;
  const caseHeight = sh + b * 2;
  const crown = Math.max(2, Math.round(short * 0.045));
  const strapLong = Math.round(short * 0.62);
  const strapWide = Math.round(caseWidth * (round ? 0.6 : 0.78));
  const tuck = Math.round(caseHeight * 0.14);
  const width = caseWidth + crown * 2;
  const r = round ? Math.floor(short / 2) : Math.round(short * 0.26);
  const strapX = Math.round((width - strapWide) / 2);
  const end = Math.round(strapWide * 0.1);
  const button = Math.max(4, Math.round(short * (round ? 0.12 : 0.24)));
  const parts: Part[] = [
    rect('Strap, top', 'detail', strapX, 0, strapWide, strapLong + tuck, [end, end, 0, 0], 1),
    rect('Strap, bottom', 'detail', strapX, strapLong + caseHeight - tuck, strapWide, strapLong + tuck, [0, 0, end, end], 1),
    rect('Crown', 'body', width - crown * 2, strapLong + caseHeight / 2 - button / 2, crown * 2, button, all(Math.round(crown * 0.5)), 1),
    rect('Case', 'body', crown, strapLong, caseWidth, caseHeight, all(r + b), 1),
    rect('Glass', 'glass', crown + edge, strapLong + edge, caseWidth - edge * 2, caseHeight - edge * 2, all(r + glass)),
  ];
  const y = strapLong + b;
  return { kind, width, height: caseHeight + strapLong * 2, screen: { x: crown + b, y, width: sw, height: sh, radii: all(r) }, bezel: { top: y, right: b, bottom: y, left: b }, parts };
}

function plainBrowser(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const tabs = kind === 'browser-tabs';
  const line = clamp(Math.round(sw * 0.028), 24, 52);
  const bar = tabs ? line * 2 : Math.round(line * 0.86);
  const r = Math.round(line * 0.32);
  const d = Math.round(line * 0.26);
  const gap = Math.round(d * 0.65);
  const inset = Math.round(line * 0.42);
  const row = tabs ? line * 0.52 : bar / 2;
  const parts: Part[] = [rect('Window', 'body', 0, 0, sw, bar + sh, all(r), 1)];
  const end = inset + d * 3 + gap * 2;
  if (tabs) {
    parts.push(rect('Toolbar', 'field', 0, line, sw, line));
    const tab = { x: end + inset, width: Math.round(line * 5.4), height: line - Math.round(line * 0.18) };
    if (tab.x + tab.width + inset <= sw) {
      const q = Math.round(line * 0.24);
      parts.push(rect('Tab', 'field', tab.x, line - tab.height, tab.width, tab.height, [q, q, 0, 0]));
      parts.push(rect('Tab title', 'detail', tab.x + line * 0.5, line - tab.height / 2 - line * 0.06, tab.width * 0.5, Math.max(2, line * 0.13), all(Math.max(1, Math.round(line * 0.065)))));
    }
    const from = inset + Math.round(line * 2.1);
    if (sw - from - inset >= line) {
      for (let i = 0; i < 3; i++) parts.push(dot(`Navigation ${i + 1}`, 'detail', inset + d / 2 + i * line * 0.62, line * 1.5, Math.round(d * 0.8)));
      const h = Math.round(line * 0.6);
      parts.push(rect('Address field', 'body', from, line * 1.5 - h / 2, sw - from - inset, h, all(Math.round(h / 2))));
    }
  }
  if (end + inset <= sw) for (let i = 0; i < 3; i++) parts.push(dot(`Button ${i + 1}`, 'detail', inset + d / 2 + i * (d + gap), row, d));
  return { kind, width: sw, height: bar + sh, screen: { x: 0, y: bar, width: sw, height: sh, radii: [0, 0, r, r] }, bezel: { top: bar, right: 0, bottom: 0, left: 0 }, parts, over: [rect('Edge', 'edge', 0, 0, sw, bar + sh, all(r), 1)] };
}

function printed(kind: DeviceKind, sw: number, sh: number): DeviceGeometry {
  const short = Math.min(sw, sh);
  if (kind === 'poster-frame') {
    const b = Math.max(3, Math.round(short * 0.03));
    const width = sw + b * 2;
    const height = sh + b * 2;
    const inner = Math.max(1, Math.round(b * 0.12));
    return { kind, width, height, screen: { x: b, y: b, width: sw, height: sh, radii: all(0) }, bezel: { top: b, right: b, bottom: b, left: b }, parts: [rect('Frame', 'body', 0, 0, width, height, all(1), 1), rect('Rebate', 'detail', b - inner, b - inner, sw + inner * 2, sh + inner * 2)] };
  }
  if (kind === 'book') {
    // Closed and seen a little from the right: the cover, then the edges of its pages and the back board.
    const pages = Math.max(3, Math.round(sw * 0.035));
    const board = Math.max(1, Math.round(sw * 0.006));
    const width = sw + pages + board;
    const groove = Math.max(1, Math.round(sw * 0.004));
    return {
      kind,
      width,
      height: sh,
      screen: { x: 0, y: 0, width: sw, height: sh, radii: [2, 0, 0, 2] },
      bezel: { top: 0, right: pages + board, bottom: 0, left: 0 },
      parts: [rect('Back board', 'body', sw - 1, 0, pages + board + 1, sh, [0, 2, 2, 0], 1), rect('Pages', 'paper', sw - 1, Math.round(sh * 0.012), pages + 1, sh - Math.round(sh * 0.012) * 2)],
      over: [rect('Groove', 'fold', Math.round(sw * 0.045), 0, groove, sh), rect('Edge', 'edge', 0, 0, sw, sh, [2, 0, 0, 2], 1)],
    };
  }
  if (kind === 'billboard') {
    const b = Math.max(3, Math.round(sw * 0.014));
    const width = sw + b * 2;
    const board = sh + b * 2;
    const post = Math.max(4, Math.round(sw * 0.032));
    const tall = Math.max(8, Math.round(sw * 0.24));
    const plate = Math.max(2, Math.round(sw * 0.008));
    const parts: Part[] = [];
    for (const k of [0.25, 0.75]) {
      const x = Math.round(width * k);
      parts.push(rect('Post', 'detail', x - post / 2, board, post, tall), rect('Plate', 'detail', x - post * 1.2, board + tall, Math.round(post * 2.4), plate, all(1)));
    }
    parts.push(rect('Board', 'body', 0, 0, width, board, all(2), 1));
    return { kind, width, height: board + tall + plate, screen: { x: b, y: b, width: sw, height: sh, radii: all(0) }, bezel: { top: b, right: b, bottom: b, left: b }, parts };
  }
  const r = kind === 'card' ? Math.round(short * 0.03) : 0;
  return { kind, width: sw, height: sh, screen: { x: 0, y: 0, width: sw, height: sh, radii: all(r) }, bezel: { top: 0, right: 0, bottom: 0, left: 0 }, parts: [rect(kind === 'card' ? 'Card' : 'Paper', 'paper', 0, 0, sw, sh, all(r))], over: [rect('Edge', 'edge', 0, 0, sw, sh, all(r), 1)] };
}

/** The shell for a screen of the given size. Every number is a whole pixel. */
export function deviceGeometry(kind: DeviceKind, screenWidth: number, screenHeight: number): DeviceGeometry {
  const sw = whole(screenWidth);
  const sh = whole(screenHeight);
  switch (kind) {
    case 'phone-pill':
    case 'phone-notch':
    case 'phone-punch':
      return glassPhone(kind, sw, sh);
    case 'phone-home':
    case 'tablet-home':
      return homeButton(kind, sw, sh);
    case 'fold-open':
    case 'fold-closed':
      return foldable(kind, sw, sh);
    case 'tablet':
      return tablet(sw, sh);
    case 'tablet-slim':
      return slimTablet(sw, sh);
    case 'laptop':
      return laptop(sw, sh);
    case 'laptop-slim':
      return slimLaptop(sw, sh);
    case 'monitor':
      return monitor(sw, sh);
    case 'monitor-wide':
    case 'desktop':
    case 'tv':
      return display(kind, sw, sh);
    case 'watch':
    case 'watch-round':
      return watch(kind, sw, sh);
    case 'browser':
      return browser(sw, sh);
    case 'browser-tabs':
    case 'browser-minimal':
      return plainBrowser(kind, sw, sh);
    case 'poster':
    case 'poster-frame':
    case 'book':
    case 'card':
    case 'billboard':
      return printed(kind, sw, sh);
    default:
      return phone(sw, sh);
  }
}

/** The picture shape a solid gets for a frame: its own shape, or the frame's as far as the device can follow it. A round
 * watch stays round whatever the frame. Upright, so a device that turns gets the shape it has before it is turned. */
export function solidShape(kind: DeviceKind, frameWidth: number, frameHeight: number, fit: FitMode): { aspect: number; turned: boolean } {
  const def = deviceDef(kind);
  const w = whole(frameWidth);
  const h = whole(frameHeight);
  const turned = def.turns && w > h;
  const own = def.sample.width / def.sample.height;
  if (fit === 'device') return { aspect: own, turned };
  const aspect = turned ? h / w : w / h;
  return { aspect: clamp(aspect, def.range[0], def.range[1]), turned };
}

export interface Fit extends Rect {
  scale: number;
}

/** Scales content to cover the screen, centred across and aligned to the top, so a long page shows its start. */
export function fitCover(content: Size, screen: Size): Fit {
  const scale = Math.max(screen.width / content.width, screen.height / content.height);
  const width = content.width * scale;
  const height = content.height * scale;
  return { scale, width, height, x: (screen.width - width) / 2, y: 0 };
}

/** Export scale for a snapshot: `want` when it fits, less when a side would pass `cap` pixels. */
export function snapshotScale(width: number, height: number, want = 2, cap = 4096): number {
  const longest = Math.max(width, height, 1);
  return Math.min(want, cap / longest);
}

export type ShellChoice = 'light' | 'dark' | 'white' | 'titanium' | 'gold' | 'rose' | 'red' | 'blue' | 'green' | 'purple' | 'custom';

export const SHELL_LIGHT = '#E6E8EC';
export const SHELL_DARK = '#1D2026';

export interface Finish {
  id: Exclude<ShellChoice, 'custom'>;
  label: string;
  hex: string;
  /** Anodised metal in the 3D views; otherwise painted. */
  metal: boolean;
}

/** Body colours. They are the person's content, not colours of the panel. */
export const FINISHES: ReadonlyArray<Finish> = [
  { id: 'dark', label: 'Black', hex: SHELL_DARK, metal: true },
  { id: 'light', label: 'Silver', hex: SHELL_LIGHT, metal: true },
  { id: 'white', label: 'White', hex: '#F7F6F3', metal: false },
  { id: 'titanium', label: 'Titanium', hex: '#A8A096', metal: true },
  { id: 'gold', label: 'Gold', hex: '#DCC49C', metal: true },
  { id: 'rose', label: 'Rose', hex: '#DDB5AE', metal: true },
  { id: 'red', label: 'Red', hex: '#A8232E', metal: true },
  { id: 'blue', label: 'Blue', hex: '#3D5A80', metal: true },
  { id: 'green', label: 'Green', hex: '#4F6355', metal: true },
  { id: 'purple', label: 'Purple', hex: '#7A6C8F', metal: true },
];

export function shellHex(choice: ShellChoice, custom: string): string {
  for (const f of FINISHES) if (f.id === choice) return f.hex;
  return hexToRgb(custom) ? custom : SHELL_DARK;
}

/** Whether the 3D views draw this colour as metal. Paper, windows and book cloth never are. */
export function shellIsMetal(choice: ShellChoice, kind: DeviceKind): boolean {
  const group = deviceDef(kind).group;
  if (group === 'browser' || kind === 'poster' || kind === 'poster-frame' || kind === 'book' || kind === 'card') return false;
  for (const f of FINISHES) if (f.id === choice) return f.metal;
  return true;
}

export interface ShellPalette {
  body: RGB;
  detail: RGB;
  field: RGB;
  line: RGB;
  glass: RGB;
  lens: RGB;
  paper: RGB;
}

const GLASS: RGB = { r: 0.055, g: 0.058, b: 0.066 };
const LENS: RGB = { r: 0.15, g: 0.165, b: 0.22 };
const PAPER: RGB = { r: 0.965, g: 0.96, b: 0.945 };

/** The colours of a shell, worked out from its body colour: details step towards the opposite end of the lightness scale. */
export function shellPalette(hex: string): ShellPalette {
  const parsed = hexToRgb(hex) || hexToRgb(SHELL_DARK) || { r: 0, g: 0, b: 0, a: 1 };
  const body: RGB = { r: parsed.r, g: parsed.g, b: parsed.b };
  const { h, s, l } = rgbToHsl(body);
  const dir = luminance(body) > 0.35 ? -1 : 1;
  const step = (amount: number): RGB => hslToRgb(h, s, clamp(l + dir * amount, 0, 1));
  return { body, detail: step(0.16), field: step(0.07), line: step(0.1), glass: GLASS, lens: LENS, paper: PAPER };
}

export function mockupName(kind: DeviceKind, frameName: string): string {
  return `Mockup / ${deviceDef(kind).label} / ${frameName}`;
}

/** Starting values for the custom shell and the backdrop. Canvas content, not UI colours. */
export const DEFAULT_CUSTOM_SHELL = '#6A4366';
export const DEFAULT_BACKDROP = '#F1F3F5';
