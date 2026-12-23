// Chart colours: tested palettes, ramps of one hue and the quiet colours of axes and text.
// Each palette holds eight hues in a fixed order. The order keeps neighbours apart for people with red-green colour
// blindness, so colours are taken from the front and never repeated: a ninth series is grey.
import { contrastRatio, hexToRgb, rgbToHex, type RGB } from '@ofp/shared';

export type ChartTheme = 'light' | 'dark';

export interface PaletteSet {
  id: string;
  label: string;
  light: string[];
  dark: string[];
}

/** The colour style or variable of the file that a colour came from. */
export interface ColorLink {
  kind: 'style' | 'variable';
  id: string;
}

/** Which colours a chart takes: a tested set, steps of one colour, or a list of the person's own. */
export type PaletteChoice = { kind: 'set'; id: string } | { kind: 'one'; color: string } | { kind: 'own'; name: string; colors: string[]; links?: Record<string, ColorLink> };

// Colours here are content drawn on the canvas, not plugin UI. Every list was run through a checker for lightness,
// chroma, contrast and the distance between neighbours, normal and under simulated colour blindness, on both grounds.
export const PALETTE_SETS: PaletteSet[] = [
  { id: 'clear', label: 'Clear', light: ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17', '#6A4CE2', '#EC4647'], dark: ['#338CED', '#E76624', '#00A888', '#D28E05', '#E24D8B', '#0AAC23', '#9887EF', '#EB6263'] },
  { id: 'canvas', label: 'Canvas', light: ['#0097F8', '#F233B4', '#E6A313', '#8F4BED', '#11AE5B', '#3B5EB2', '#E94211', '#0DB5B5'], dark: ['#0A92EF', '#E837AE', '#C98D07', '#975AF3', '#1CA859', '#5376C9', '#E74B22', '#05A7A7'] },
  { id: 'harbour', label: 'Harbour', light: ['#0E5E93', '#419E7A', '#CE3400', '#01ACBA', '#D98241', '#648AC9', '#D9A455', '#A84E7C'], dark: ['#0972B3', '#43A47F', '#C34222', '#0AA3B0', '#D38144', '#5E8BD5', '#CB8B15', '#B65F8B'] },
  { id: 'orchard', label: 'Orchard', light: ['#27772F', '#8E4088', '#B59D41', '#CB4745', '#08949A', '#E48233', '#6E67BD', '#89B559'], dark: ['#49874C', '#A55A9F', '#B99B06', '#CA5651', '#059CA2', '#D3772D', '#7B75C8', '#7BA44E'] },
  { id: 'clay', label: 'Clay', light: ['#B75131', '#149C9C', '#64579F', '#65A267', '#8C3B66', '#D5A140', '#127AA1', '#D0834B'], dark: ['#C36143', '#26A9A9', '#7B6AC4', '#5FA663', '#A75B81', '#C29238', '#1F85AC', '#CA8555'] },
  { id: 'print', label: 'Print', light: ['#2E51AA', '#E02A26', '#01806A', '#E77F3E', '#06A8D3', '#D3A121', '#873A82', '#5E862B'], dark: ['#4C71C9', '#F95C4F', '#2CA38A', '#D67537', '#009FC8', '#C59400', '#A3589D', '#74A03F'] },
  { id: 'berry', label: 'Berry', light: ['#AB2368', '#799A2D', '#346AAC', '#E09036', '#259ED6', '#F17074', '#7A4ABA', '#26B094'], dark: ['#C3447F', '#799833', '#4B7EBF', '#CC812B', '#2A98CD', '#E0666B', '#8D61CD', '#26A68C'] },
  { id: 'sorbet', label: 'Sorbet', light: ['#3FB1EA', '#C4A93A', '#D36DA0', '#83C575', '#9F85E5', '#ED9C55', '#25AEA1', '#EE6A64'], dark: ['#34A0D5', '#B49923', '#C06091', '#6EAC61', '#967ED8', '#D18643', '#04A396', '#E0615B'] },
  { id: 'midnight', label: 'Midnight', light: ['#52479F', '#E57F4F', '#00A0BA', '#AB3A5D', '#2378C2', '#D4AC32', '#B774C7', '#339C6D'], dark: ['#6B66B4', '#D47548', '#18A1BB', '#C05371', '#3985CD', '#B9951B', '#B171BF', '#3D9D70'] },
];

export const MAX_COLORS = 8;

export interface Chrome {
  background: string;
  text: string;
  muted: string;
  grid: string;
  axis: string;
  /** What is left over: a ninth series, "Other", totals and everything that is not the point. */
  rest: string;
}

export const CHROME: Record<ChartTheme, Chrome> = {
  light: { background: '#FFFFFF', text: '#1E1E1E', muted: '#6B6B6B', grid: '#E9E9E9', axis: '#BFBFBF', rest: '#ABABAB' },
  dark: { background: '#1E1E1E', text: '#F2F2F2', muted: '#A6A6A6', grid: '#343434', axis: '#5A5A5A', rest: '#7A7A7A' },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- OKLCH, for steps that look evenly spaced ----

interface Lch {
  l: number;
  c: number;
  h: number;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

export function toLch(hex: string): Lch {
  const c = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
  const r = toLinear(c.r);
  const g = toLinear(c.g);
  const b = toLinear(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.sqrt(a * a + bb * bb), h: Math.atan2(bb, a) };
}

function lchToRgb(k: Lch): RGB {
  const a = k.c * Math.cos(k.h);
  const b = k.c * Math.sin(k.h);
  const l = Math.pow(k.l + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(k.l - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(k.l - 0.0894841775 * a - 1.291485548 * b, 3);
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

/** The nearest colour a screen can show, by taking colour away rather than changing the hue. */
export function fromLch(k: Lch): string {
  let c = k.c;
  for (let i = 0; i < 60; i++) {
    const rgb = lchToRgb({ l: k.l, c, h: k.h });
    if (rgb.r >= -0.001 && rgb.g >= -0.001 && rgb.b >= -0.001 && rgb.r <= 1.001 && rgb.g <= 1.001 && rgb.b <= 1.001) {
      return rgbToHex({ r: toGamma(clamp(rgb.r, 0, 1)), g: toGamma(clamp(rgb.g, 0, 1)), b: toGamma(clamp(rgb.b, 0, 1)) });
    }
    c *= 0.94;
  }
  return rgbToHex({ r: k.l, g: k.l, b: k.l });
}

/** How much of something, 0 to 1, as one hue: near the ground for little, far from it for a lot. */
export function ramp(color: string, t: number, theme: ChartTheme): string {
  const base = toLch(color);
  const at = clamp(t, 0, 1);
  const l = theme === 'light' ? 0.945 - 0.5 * at : 0.3 + 0.5 * at;
  // Colour is strongest in the middle of the lightness range and fades toward the ground.
  const c = Math.max(0.02, base.c) * (0.2 + 0.85 * Math.sin(Math.PI * (0.12 + 0.62 * at)));
  return fromLch({ l, c: Math.min(base.c, c), h: base.h });
}

/** Two sides of a middle: one hue below, another above, and a grey in between that reads as nothing. */
export function diverge(low: string, high: string, t: number, theme: ChartTheme): string {
  const at = clamp(t, -1, 1);
  if (Math.abs(at) < 0.02) return theme === 'light' ? '#EFEFEF' : '#383838';
  return ramp(at < 0 ? low : high, 0.12 + 0.88 * Math.abs(at), theme);
}

/** `count` steps of one colour for things with an order, strongest first. The faintest still shows on the ground. */
export function steps(color: string, count: number, theme: ChartTheme): string[] {
  const base = toLch(color);
  if (count <= 1) return [color.toUpperCase()];
  const from = theme === 'light' ? 0.44 : 0.8;
  const to = theme === 'light' ? 0.755 : 0.44;
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(fromLch({ l: from + ((to - from) * i) / (count - 1), c: Math.max(base.c * 0.9, Math.min(base.c, 0.04)), h: base.h }));
  return out;
}

/** The colours of a choice, before anything is known about how many the chart needs. */
export function choiceColors(choice: PaletteChoice, theme: ChartTheme): string[] {
  if (choice.kind === 'one') return steps(choice.color, 5, theme);
  if (choice.kind === 'own') return choice.colors.length > 0 ? choice.colors : PALETTE_SETS[0][theme];
  const set = PALETTE_SETS.filter((p) => p.id === choice.id)[0] || PALETTE_SETS[0];
  return set[theme];
}

/** One colour each for `count` things. What the palette cannot tell apart comes out grey. */
export function assignColors(choice: PaletteChoice, count: number, theme: ChartTheme): string[] {
  const list = choice.kind === 'one' ? steps(choice.color, Math.max(1, Math.min(MAX_COLORS, count)), theme) : choiceColors(choice, theme);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(i < list.length ? list[i] : CHROME[theme].rest);
  return out;
}

/** How many colours a choice holds before it runs out. */
export const paletteSize = (choice: PaletteChoice): number => (choice.kind === 'own' && choice.colors.length > 0 ? choice.colors.length : MAX_COLORS);

const LIGHT_TEXT = '#FFFFFF';
const DARK_TEXT = '#1E1E1E';

/** White text where it has enough contrast on the fill, dark text everywhere else. */
export function textOn(fill: string): string {
  const rgb = hexToRgb(fill);
  if (!rgb) return DARK_TEXT;
  const white = contrastRatio(hexToRgb(LIGHT_TEXT) as RGB, rgb);
  const dark = contrastRatio(hexToRgb(DARK_TEXT) as RGB, rgb);
  return white >= 3.6 || white > dark ? LIGHT_TEXT : DARK_TEXT;
}

/** The colour laid over a ground at some opacity, for text that sits on a tint. */
export function over(color: string, ground: string, opacity: number): string {
  const a = hexToRgb(color) || { r: 0, g: 0, b: 0 };
  const b = hexToRgb(ground) || { r: 1, g: 1, b: 1 };
  const mix = (x: number, y: number) => x * opacity + y * (1 - opacity);
  return rgbToHex({ r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b) });
}

/** The palette colour furthest around the wheel from the first one: the other side of a middle. */
export function opposite(colors: ReadonlyArray<string>): string {
  const first = toLch(colors[0]);
  let best = colors[0];
  let far = -1;
  for (const c of colors) {
    const k = toLch(c);
    const turn = Math.abs(Math.atan2(Math.sin(k.h - first.h), Math.cos(k.h - first.h)));
    if (k.c > 0.05 && turn > far) {
      far = turn;
      best = c;
    }
  }
  if (far > 1.2) return best;
  // A palette of one hue has no other side, so take it from the wheel.
  return fromLch({ l: first.l, c: Math.max(0.12, first.c), h: first.h + Math.PI * 0.85 });
}

export const contrast = (a: string, b: string): number => contrastRatio(hexToRgb(a) as RGB, hexToRgb(b) as RGB);
