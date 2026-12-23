// Device shells as plain geometry. Give a screen size, get the outer size, the screen rectangle, the bezels and a
// short list of rectangles and ellipses to draw. The sandbox turns the list into layers and the panel into an SVG
// preview, so both always agree. The shapes are generic outlines: no maker's design and no marks.
import { hexToRgb, hslToRgb, luminance, rgbToHsl, type RGB } from '@ofp/shared';
import type { Radii } from './svg';

export type DeviceKind = 'phone' | 'tablet' | 'laptop' | 'monitor' | 'browser';

/** frame: the screen takes the frame's own size. device: the screen keeps the device's proportions and the frame fills it. */
export type FitMode = 'frame' | 'device';

export interface DeviceDef {
  kind: DeviceKind;
  label: string;
  /** Screen proportions (width over height) when the device keeps its own shape, and a typical size for previews. */
  sample: { width: number; height: number };
  /** Phones and tablets turn to landscape when the frame is wider than it is tall. */
  turns: boolean;
}

export const DEVICES: ReadonlyArray<DeviceDef> = [
  { kind: 'phone', label: 'Phone', sample: { width: 360, height: 780 }, turns: true },
  { kind: 'tablet', label: 'Tablet', sample: { width: 768, height: 1024 }, turns: true },
  { kind: 'laptop', label: 'Laptop', sample: { width: 1440, height: 900 }, turns: false },
  { kind: 'monitor', label: 'Monitor', sample: { width: 1920, height: 1080 }, turns: false },
  { kind: 'browser', label: 'Browser', sample: { width: 1440, height: 900 }, turns: false },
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

/** body: the shell colour. detail: buttons, hinges and stands. field: the address field. */
export type PartRole = 'body' | 'detail' | 'field';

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
  };
}

/** The shell for a screen of the given size. Every number is a whole pixel. */
export function deviceGeometry(kind: DeviceKind, screenWidth: number, screenHeight: number): DeviceGeometry {
  const sw = whole(screenWidth);
  const sh = whole(screenHeight);
  if (kind === 'tablet') return tablet(sw, sh);
  if (kind === 'laptop') return laptop(sw, sh);
  if (kind === 'monitor') return monitor(sw, sh);
  if (kind === 'browser') return browser(sw, sh);
  return phone(sw, sh);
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

export type ShellChoice = 'light' | 'dark' | 'custom';

export const SHELL_LIGHT = '#E6E8EC';
export const SHELL_DARK = '#1D2026';

export function shellHex(choice: ShellChoice, custom: string): string {
  if (choice === 'light') return SHELL_LIGHT;
  if (choice === 'dark') return SHELL_DARK;
  return hexToRgb(custom) ? custom : SHELL_DARK;
}

export interface ShellPalette {
  body: RGB;
  detail: RGB;
  field: RGB;
  line: RGB;
}

/** The colours of a shell, worked out from its body colour: details step towards the opposite end of the lightness scale. */
export function shellPalette(hex: string): ShellPalette {
  const parsed = hexToRgb(hex) || hexToRgb(SHELL_DARK) || { r: 0, g: 0, b: 0, a: 1 };
  const body: RGB = { r: parsed.r, g: parsed.g, b: parsed.b };
  const { h, s, l } = rgbToHsl(body);
  const dir = luminance(body) > 0.35 ? -1 : 1;
  const step = (amount: number): RGB => hslToRgb(h, s, clamp(l + dir * amount, 0, 1));
  return { body, detail: step(0.16), field: step(0.07), line: step(0.1) };
}

export function mockupName(kind: DeviceKind, frameName: string): string {
  return `Mockup / ${deviceDef(kind).label} / ${frameName}`;
}

/** Starting values for the custom shell and the backdrop. Canvas content, not UI colours. */
export const DEFAULT_CUSTOM_SHELL = '#6A4366';
export const DEFAULT_BACKDROP = '#F1F3F5';
