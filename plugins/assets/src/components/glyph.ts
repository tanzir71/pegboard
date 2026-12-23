// SVG text helpers for the icon panels: the bundled starter icons and the stroke width option.

/** Sets drawn with a 2 px stroke on a 24 grid. Only these take the stroke option, so a set's own default is never changed. */
export const STROKE_SETS: ReadonlyArray<string> = ['lucide', 'tabler', 'feather'];
export const DEFAULT_STROKE = 2;
export const MIN_STROKE = 1;
export const MAX_STROKE = 3;

export function takesStroke(prefix: string): boolean {
  return STROKE_SETS.indexOf(prefix) !== -1;
}

export function clampStroke(width: number): number {
  if (!isFinite(width)) return DEFAULT_STROKE;
  return Math.min(MAX_STROKE, Math.max(MIN_STROKE, Math.round(width * 100) / 100));
}

/** The same SVG with every stroke-width attribute set to `width`. An SVG with no stroke comes back unchanged. */
export function withStroke(svg: string, width: number): string {
  return svg.replace(/(\sstroke-width=)"[^"]*"/g, `$1"${clampStroke(width)}"`);
}

/**
 * A whole SVG from a bundled icon body. With no height it is 1em tall and keeps currentColor, like a preview from
 * the icon service. With a height it is sized in px, and with a colour that colour replaces currentColor.
 */
export function bodySvg(body: string, grid: number, options: { height?: number; color?: string } = {}): string {
  const size = options.height !== undefined ? String(options.height) : '1em';
  const inner = options.color ? body.replace(/currentColor/g, options.color) : body;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${grid} ${grid}">${inner}</svg>`;
}

/** "3 icons" style counts for nouns that are passed in both forms. */
export function countOf(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
