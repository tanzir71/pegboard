// The favicon set: which files to make, the web manifest, the <link> tags and the maskable icon's safe zone.
import { escapeHtml, hexToRgb, rgbToHex } from '@ofp/shared';

/** Sizes held inside favicon.ico. */
export const ICO_SIZES = [16, 32, 48] as const;
export const APPLE_SIZE = 180;
export const ANDROID_SIZES = [192, 512] as const;
export const MASKABLE_SIZE = 512;
/** Every PNG size the sandbox is asked for. */
export const EXPORT_SIZES = [16, 32, 48, 180, 192, 512] as const;

export const FILES = {
  ico: 'favicon.ico',
  svg: 'favicon.svg',
  apple: 'apple-touch-icon.png',
  icon192: 'icon-192.png',
  icon512: 'icon-512.png',
  maskable: 'icon-maskable-512.png',
  manifest: 'site.webmanifest',
  tags: 'favicon-tags.html',
} as const;

export interface FaviconOptions {
  name: string;
  shortName: string;
  /** "#RRGGBB". The browser toolbar colour. */
  themeColor: string;
  /** "#RRGGBB". Behind the maskable and Apple icons, and the splash screen. */
  backgroundColor: string;
  /** Where the files will be served from: "/" or "/assets/icons/". */
  path: string;
  /** Whether favicon.svg is part of the set. */
  svg: boolean;
}

/** "#RRGGBB" from anything a person might type, or the fallback when it is not a colour. Alpha is dropped. */
export function normalizeHex(input: string, fallback: string): string {
  const rgb = hexToRgb(input);
  return rgb ? rgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b }) : fallback;
}

/** A URL prefix that always ends in a slash. Relative paths get a leading slash; full URLs are kept. */
export function normalizePath(path: string): string {
  let p = path.trim().replace(/\\/g, '/');
  if (p === '') return '/';
  if (!/^([a-z][a-z0-9+.-]*:)?\/\//i.test(p) && p[0] !== '/' && p[0] !== '.') p = `/${p}`;
  return p.endsWith('/') ? p : `${p}/`;
}

/** The tags to paste into <head>. The .ico comes first with a size so browsers that read SVG prefer the SVG. */
export function linkTags(options: FaviconOptions): string {
  const base = escapeHtml(normalizePath(options.path));
  const lines = [`<link rel="icon" href="${base}${FILES.ico}" sizes="32x32">`];
  if (options.svg) lines.push(`<link rel="icon" href="${base}${FILES.svg}" type="image/svg+xml">`);
  lines.push(`<link rel="apple-touch-icon" href="${base}${FILES.apple}">`);
  lines.push(`<link rel="manifest" href="${base}${FILES.manifest}">`);
  lines.push(`<meta name="theme-color" content="${escapeHtml(normalizeHex(options.themeColor, '#FFFFFF'))}">`);
  return lines.join('\n');
}

export function shortNameFor(name: string, shortName: string): string {
  const s = shortName.trim();
  if (s) return s;
  // Home screens cut labels at about twelve characters.
  return name.trim().slice(0, 12).trim();
}

export function webManifest(options: FaviconOptions): string {
  const base = normalizePath(options.path);
  const name = options.name.trim() || 'App';
  const manifest = {
    name,
    short_name: shortNameFor(name, options.shortName),
    icons: [
      { src: `${base}${FILES.icon192}`, sizes: '192x192', type: 'image/png' },
      { src: `${base}${FILES.icon512}`, sizes: '512x512', type: 'image/png' },
      { src: `${base}${FILES.maskable}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    theme_color: normalizeHex(options.themeColor, '#FFFFFF'),
    background_color: normalizeHex(options.backgroundColor, '#FFFFFF'),
    display: 'standalone',
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export const MASKABLE_PADDING = { min: 10, max: 30, initial: 20 } as const;

/**
 * Where the artwork goes on a maskable icon. Launchers crop the icon to their own shape and only promise to keep a
 * centred circle 80% of the width, so the artwork is inset by `paddingPercent` on every side.
 */
export function maskableLayout(size: number, paddingPercent: number): { inset: number; inner: number } {
  const pct = Math.min(45, Math.max(0, paddingPercent));
  const inset = Math.round((size * pct) / 100);
  return { inset, inner: size - inset * 2 };
}

/** True when square artwork inset by this padding sits wholly inside the safe circle, corners included. */
export function insideSafeZone(paddingPercent: number): boolean {
  const half = 50 - Math.min(45, Math.max(0, paddingPercent));
  return Math.sqrt(2) * half <= 40 + 1e-9;
}

export type SvgCheck = { ok: true } | { ok: false; reason: string };

export const SVG_MAX_BYTES = 100 * 1024;

/** Whether an exported SVG makes a good favicon.svg: square, pure vector and small. */
export function checkSvg(svg: string, width: number, height: number): SvgCheck {
  if (!/<svg[\s>]/i.test(svg)) return { ok: false, reason: 'Figma did not return an SVG for this layer' };
  if (Math.abs(width - height) > 0.5) return { ok: false, reason: 'the layer is not square' };
  if (/<image[\s>]/i.test(svg)) return { ok: false, reason: 'the layer holds a bitmap, which an SVG icon would only wrap' };
  if (/<foreignObject[\s>]/i.test(svg)) return { ok: false, reason: 'the layer uses content browsers will not draw in an icon' };
  if (svg.length > SVG_MAX_BYTES) return { ok: false, reason: 'the SVG is larger than 100 KB' };
  return { ok: true };
}

/** Square within half a pixel, which is how Figma rounds. */
export function isSquare(width: number, height: number): boolean {
  return Math.abs(width - height) <= 0.5;
}
