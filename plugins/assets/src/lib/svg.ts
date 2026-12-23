// SVG text helpers. String work only, so they behave the same in tests, in the UI and in the sandbox.

// Elements that can run code, load something from elsewhere or restyle the page the SVG is placed in.
const BLOCKED = 'script|foreignObject|iframe|object|embed|style|link|audio|video|animate|animateTransform|animateMotion|set|handler|listener';

/**
 * Cleans SVG text from the network before it is shown inline or handed to Figma.
 * Returns null when the text is not an SVG document at all (an error page, for example).
 */
export function sanitizeSvg(input: string): string | null {
  let svg = input
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
  if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>$/i.test(svg)) return null;
  // Whole blocked elements first, then any stray opening or closing tag of the same names.
  svg = svg.replace(new RegExp(`<(${BLOCKED})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '');
  svg = svg.replace(new RegExp(`<\\/?(?:${BLOCKED})\\b[^>]*>`, 'gi'), '');
  // Links become plain groups so nothing in a preview can navigate.
  svg = svg.replace(/<a\b[^>]*>/gi, '<g>').replace(/<\/a\s*>/gi, '</g>');
  // Inline event handlers.
  svg = svg.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // References may only point inside the same document.
  svg = svg.replace(/\s(?:xlink:href|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (match: string, dq?: string, sq?: string) => {
    const target = (dq !== undefined ? dq : sq || '').trim();
    return target.charAt(0) === '#' ? match : '';
  });
  svg = svg.replace(/javascript:/gi, '');
  return svg;
}

/** Drops the <metadata> block some generators add. Figma has no use for it. */
export function stripMetadata(svg: string): string {
  return svg.replace(/<metadata\b[\s\S]*?<\/metadata\s*>/gi, '');
}

/** A data URI an <img> can load. Keeps the SVG out of the page's own DOM, so ids inside it cannot clash. */
export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export type Radii = [number, number, number, number];

const n = (v: number) => String(Math.round(v * 100) / 100);

/** A path for a rectangle whose corners (top left, top right, bottom right, bottom left) each have their own radius. */
export function roundedRectPath(x: number, y: number, width: number, height: number, radii: Radii = [0, 0, 0, 0]): string {
  const max = Math.max(0, Math.min(width, height) / 2);
  const [tl, tr, br, bl] = radii.map((r) => Math.min(max, Math.max(0, r)));
  const corner = (r: number, dx: number, dy: number) => (r > 0 ? ` a${n(r)} ${n(r)} 0 0 1 ${n(dx)} ${n(dy)}` : '');
  return (
    `M${n(x + tl)} ${n(y)}` +
    ` h${n(width - tl - tr)}` +
    corner(tr, tr, tr) +
    ` v${n(height - tr - br)}` +
    corner(br, -br, br) +
    ` h${n(-(width - br - bl))}` +
    corner(bl, -bl, -bl) +
    ` v${n(-(height - bl - tl))}` +
    corner(tl, tl, -tl) +
    ' Z'
  );
}
