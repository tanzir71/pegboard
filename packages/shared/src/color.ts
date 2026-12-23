// Colour maths shared by the sandbox and the UI. Channels are 0 to 1 unless a name says otherwise.

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface RGBA extends RGB {
  a: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const to255 = (n: number) => Math.round(clamp01(n) * 255);
const hex2 = (n: number) => to255(n).toString(16).padStart(2, '0').toUpperCase();

/** "#RRGGBB", or "#RRGGBBAA" when alpha is below 1. */
export function rgbToHex(c: RGB | RGBA): string {
  const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  const a = 'a' in c ? c.a : 1;
  return a < 1 ? base + hex2(a) : base;
}

/** Accepts #RGB, #RGBA, #RRGGBB and #RRGGBBAA, with or without the hash. Returns null when it is not a hex colour. */
export function hexToRgb(input: string): RGBA | null {
  let h = input.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]+$/.test(h)) return null;
  if (h.length === 3 || h.length === 4) h = h.split('').map((ch) => ch + ch).join('');
  if (h.length !== 6 && h.length !== 8) return null;
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
}

export function rgbToCss(c: RGB | RGBA): string {
  const a = 'a' in c ? c.a : 1;
  if (a >= 1) return rgbToHex({ r: c.r, g: c.g, b: c.b });
  return `rgba(${to255(c.r)}, ${to255(c.g)}, ${to255(c.b)}, ${Math.round(a * 100) / 100})`;
}

export function rgbToHsl(c: RGB): { h: number; s: number; l: number } {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6 : 0);
  else if (max === c.g) h = (c.b - c.r) / d + 2;
  else h = (c.r - c.g) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0), g: f(8), b: f(4) };
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** WCAG 2 relative luminance. */
export function luminance(c: RGB): number {
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export interface WcagResult {
  ratio: number;
  /** Normal text. */
  aa: boolean;
  aaa: boolean;
  /** Large text: 24 px regular or about 18.66 px bold and up. */
  aaLarge: boolean;
  aaaLarge: boolean;
  /** Non-text UI parts and graphics (SC 1.4.11). */
  ui: boolean;
}

export function wcag(fg: RGB, bg: RGB): WcagResult {
  const ratio = contrastRatio(fg, bg);
  return { ratio, aa: ratio >= 4.5, aaa: ratio >= 7, aaLarge: ratio >= 3, aaaLarge: ratio >= 4.5, ui: ratio >= 3 };
}

/** Whether text of this size and weight counts as "large" under WCAG 2. */
export function isLargeText(fontSizePx: number, fontWeight: number): boolean {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
}

/**
 * APCA lightness contrast (Lc), following the public APCA-W3 0.0.98G-4g constants.
 * Positive for dark text on a light background, negative for light text on dark.
 */
export function apca(text: RGB, bg: RGB): number {
  const y = (c: RGB) => 0.2126729 * Math.pow(c.r, 2.4) + 0.7151522 * Math.pow(c.g, 2.4) + 0.072175 * Math.pow(c.b, 2.4);
  const soft = (v: number) => (v > 0.022 ? v : v + Math.pow(0.022 - v, 1.414));
  const yt = soft(y(text));
  const yb = soft(y(bg));
  if (Math.abs(yb - yt) < 0.0005) return 0;
  let lc: number;
  if (yb > yt) {
    const sapc = (Math.pow(yb, 0.56) - Math.pow(yt, 0.57)) * 1.14;
    lc = sapc < 0.1 ? 0 : sapc - 0.027;
  } else {
    const sapc = (Math.pow(yb, 0.65) - Math.pow(yt, 0.62)) * 1.14;
    lc = sapc > -0.1 ? 0 : sapc + 0.027;
  }
  return lc * 100;
}

/** Flatten a translucent colour over an opaque background. */
export function composite(fg: RGBA, bg: RGB): RGB {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
  };
}

export type VisionType = 'protanopia' | 'deuteranopia' | 'tritanopia' | 'achromatopsia';

// Linear-RGB simulation matrices for full dichromacy (Viénot, Brettel and Mollon 1999 for red and green;
// Brettel 1997 single-plane approximation for blue).
const VISION: Record<Exclude<VisionType, 'achromatopsia'>, number[]> = {
  protanopia: [0.11238, 0.88762, 0, 0.11238, 0.88762, 0, 0.00401, -0.00401, 1],
  deuteranopia: [0.29275, 0.70725, 0, 0.29275, 0.70725, 0, -0.02234, 0.02234, 1],
  tritanopia: [1.01277, 0.13548, -0.14826, -0.01243, 0.86812, 0.14431, 0.07589, 0.805, 0.11911],
};

/** Approximate how a colour appears with a colour-vision deficiency. */
export function simulateVision(c: RGB, type: VisionType): RGB {
  const r = linear(c.r);
  const g = linear(c.g);
  const b = linear(c.b);
  if (type === 'achromatopsia') {
    const y = gamma(0.2126 * r + 0.7152 * g + 0.0722 * b);
    return { r: y, g: y, b: y };
  }
  const m = VISION[type];
  return {
    r: clamp01(gamma(m[0] * r + m[1] * g + m[2] * b)),
    g: clamp01(gamma(m[3] * r + m[4] * g + m[5] * b)),
    b: clamp01(gamma(m[6] * r + m[7] * g + m[8] * b)),
  };
}

/** Nudge a foreground colour's lightness until it reaches the target ratio against bg. Returns null if no lightness can. */
export function suggestPassing(fg: RGB, bg: RGB, target: number): RGB | null {
  if (contrastRatio(fg, bg) >= target) return fg;
  const { h, s, l } = rgbToHsl(fg);
  const darker = luminance(bg) > 0.5;
  let best: RGB | null = null;
  for (let i = 1; i <= 100; i++) {
    const nl = darker ? l - (l * i) / 100 : l + ((1 - l) * i) / 100;
    const candidate = hslToRgb(h, s, clamp01(nl));
    if (contrastRatio(candidate, bg) >= target) {
      best = candidate;
      break;
    }
  }
  return best;
}
