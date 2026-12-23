// Reads colour and number text from token files into plain values. Channels are 0 to 1.
import { hexToRgb, hslToRgb, type RGBA } from '@ofp/shared';
import { oklchToRgb } from './oklch';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

const KEYWORDS = new Map<string, RGBA>([
  ['transparent', { r: 0, g: 0, b: 0, a: 0 }],
  ['black', { r: 0, g: 0, b: 0, a: 1 }],
  ['white', { r: 1, g: 1, b: 1, a: 1 }],
]);

const NUMBER = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([a-z%]*)$/i;

/** One channel: "50%" is half of `whole`, "128" is 128, "none" is 0. Null when it is not a number. */
function channel(text: string, whole: number): number | null {
  if (text === 'none') return 0;
  const m = NUMBER.exec(text);
  if (!m || (m[2] !== '' && m[2] !== '%')) return null;
  const n = parseFloat(m[1]);
  return m[2] === '%' ? (n / 100) * whole : n;
}

/** A hue in degrees, 0 to 360. Accepts deg, turn, rad and grad. */
function hue(text: string): number | null {
  if (text === 'none') return 0;
  const m = NUMBER.exec(text);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = m[2].toLowerCase();
  let deg: number;
  if (unit === '' || unit === 'deg') deg = n;
  else if (unit === 'turn') deg = n * 360;
  else if (unit === 'rad') deg = (n * 180) / Math.PI;
  else if (unit === 'grad') deg = n * 0.9;
  else return null;
  return ((deg % 360) + 360) % 360;
}

/**
 * "#6A4366", "rgb(106 67 102 / 0.5)", "rgba(106, 67, 102, 0.5)", "hsl(306 23% 34%)" and "oklch(45% 0.09 330)".
 * Returns null for anything else, so plain words are never mistaken for colours.
 */
export function parseColor(input: string): RGBA | null {
  const text = input.trim().toLowerCase();
  if (text.charAt(0) === '#') return hexToRgb(text);
  const keyword = KEYWORDS.get(text);
  if (keyword) return { r: keyword.r, g: keyword.g, b: keyword.b, a: keyword.a };
  const fn = /^(rgba?|hsla?|oklch)\(\s*([^()]*?)\s*\)$/.exec(text);
  if (!fn) return null;
  const halves = fn[2].split('/');
  if (halves.length > 2) return null;
  const args = halves[0].split(/[\s,]+/).filter(Boolean);
  let alpha: number | null = 1;
  if (halves.length === 2) alpha = channel(halves[1].trim(), 1);
  else if (args.length === 4) alpha = channel(args.pop() as string, 1);
  if (alpha === null || args.length !== 3) return null;
  const a = clamp01(alpha);

  if (fn[1].indexOf('rgb') === 0) {
    const r = channel(args[0], 255);
    const g = channel(args[1], 255);
    const b = channel(args[2], 255);
    if (r === null || g === null || b === null) return null;
    return { r: clamp01(r / 255), g: clamp01(g / 255), b: clamp01(b / 255), a };
  }
  if (fn[1].indexOf('hsl') === 0) {
    const h = hue(args[0]);
    // Saturation and lightness are percentages whether or not the sign is written.
    const s = channel(args[1].replace('%', ''), 1);
    const l = channel(args[2].replace('%', ''), 1);
    if (h === null || s === null || l === null) return null;
    const rgb = hslToRgb(h, clamp01(s / 100), clamp01(l / 100));
    return { r: clamp01(rgb.r), g: clamp01(rgb.g), b: clamp01(rgb.b), a };
  }
  const l = channel(args[0], 1);
  // In oklch() 100% chroma means 0.4.
  const c = channel(args[1], 0.4);
  const h = hue(args[2]);
  if (l === null || c === null || h === null) return null;
  const rgb = oklchToRgb({ l: clamp01(l), c: Math.max(0, c), h });
  return { r: rgb.r, g: rgb.g, b: rgb.b, a };
}

export type ParsedNumber =
  /** `percent` is true when the text carried a % sign; the value is then the number in front of it. */
  | { ok: true; value: number; percent: boolean }
  /** A number with a unit that has no fixed pixel size, such as em or ms. */
  | { ok: false; unit: string };

/** "16px" is 16, "1.5rem" is 24 (16 px base), "0.4" is 0.4, "50%" is 50 with `percent` set. Null when it is not a number. */
export function parseNumber(input: string): ParsedNumber | null {
  const m = NUMBER.exec(input.trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!isFinite(n)) return null;
  const unit = m[2].toLowerCase();
  if (unit === '' || unit === 'px') return { ok: true, value: n, percent: false };
  if (unit === 'rem') return { ok: true, value: n * 16, percent: false };
  if (unit === '%') return { ok: true, value: n, percent: true };
  return { ok: false, unit };
}
