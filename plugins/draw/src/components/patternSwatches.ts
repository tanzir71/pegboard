// The small tiles the pattern grid is made of. Each is drawn by the pattern tool itself, at one size that reads well
// in a swatch, and in currentColor so it follows the panel theme and tints when selected.
import { f } from '../lib/geometry';
import { PATTERNS, buildTile, markSvg, type PatternKind } from '../lib/patterns';

const SIZES: Partial<Record<PatternKind, { tile: number; mark?: number; stroke?: number }>> = {
  dots: { tile: 9, mark: 4 },
  grid: { tile: 11, stroke: 1 },
  lines: { tile: 7 },
  diagonal: { tile: 9 },
  zigzag: { tile: 12, mark: 5 },
  checker: { tile: 14 },
  triangles: { tile: 11, mark: 8 },
  hexagons: { tile: 13, stroke: 1.25 },
};

/** A swatch that fills its box. The pattern id carries the kind, because all ten share one page. */
export function swatchSvg(kind: PatternKind): string {
  const size = SIZES[kind];
  const tile = buildTile({ kind, tile: size?.tile ?? 12, mark: size?.mark ?? 7, stroke: size?.stroke ?? 1.5, rotation: 0, fg: '', bg: null });
  const id = `draw-swatch-${kind}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">` +
    `<defs><pattern id="${id}" width="${f(tile.w)}" height="${f(tile.h)}" patternUnits="userSpaceOnUse">${tile.marks.map((m) => markSvg(m, 'currentColor')).join('')}</pattern></defs>` +
    `<rect width="100%" height="100%" fill="url(#${id})"/></svg>`
  );
}

export const SWATCHES = PATTERNS.map((p) => ({ kind: p.kind, label: p.label, svg: swatchSvg(p.kind) }));
