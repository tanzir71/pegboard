// Tidies the SVG text a trace produces, and counts what is in it.

export interface FinishOptions {
  width: number;
  height: number;
  /** Keep the thin stroke in each shape's own colour that hides hairline gaps between neighbours. */
  stroke: boolean;
  /** Leave the shapes empty and show only their stroke. */
  outline?: boolean;
}

/**
 * Give the SVG a size and a viewBox, drop shapes that are fully transparent, drop attributes that say nothing,
 * and round coordinates to two decimals.
 */
export function finishSvg(svg: string, options: FinishOptions): string {
  let out = svg
    .replace(/<svg [^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width}" height="${options.height}" viewBox="0 0 ${options.width} ${options.height}">`)
    .replace(/<path [^>]*opacity="0" [^>]*\/>/g, '')
    .replace(/ opacity="1" /g, ' ');
  if (options.outline) out = out.replace(/ fill="[^"]*"/g, ' fill="none"');
  if (!options.stroke) out = out.replace(/ stroke="[^"]*" stroke-width="[^"]*"/g, '');
  return out.replace(/-?\d+\.\d{3,}/g, (match) => String(Math.round(parseFloat(match) * 100) / 100)).replace(/ Z "/g, ' Z"');
}

/** Lines with round ends, each as wide as it says, in one colour. */
export function lineSvg(lines: ReadonlyArray<{ d: string; width: number }>, options: { width: number; height: number; colour: string }): string {
  const paths = lines.map((l) => `<path fill="none" stroke="${options.colour}" stroke-width="${Math.max(0.1, Math.round(l.width * 100) / 100)}" stroke-linecap="round" stroke-linejoin="round" d="${l.d}" />`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width}" height="${options.height}" viewBox="0 0 ${options.width} ${options.height}">${paths.join('')}</svg>`;
}

export function countPaths(svg: string): number {
  const found = svg.match(/<path /g);
  return found ? found.length : 0;
}

/** Anchor points: every line or curve segment ends on one. */
export function countPoints(svg: string): number {
  const found = svg.match(/ [LQC] /g);
  return found ? found.length : 0;
}

/** The fill colours used, in order of first appearance. */
export function fillColours(svg: string): string[] {
  const seen: string[] = [];
  const pattern = /<path [^>]*fill="([^"]+)"/g;
  let match = pattern.exec(svg);
  while (match) {
    if (seen.indexOf(match[1]) === -1) seen.push(match[1]);
    match = pattern.exec(svg);
  }
  return seen;
}
