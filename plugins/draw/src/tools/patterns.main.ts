// Patterns, sandbox side: inserts a pattern as a frame of vectors, or applies one tile as a repeating image fill.
import { finish, paint, svgFrame } from '../canvas';

export const patternsHandlers = {
  /** A frame filled with the pattern's marks, one vector each. The frame's own fill is the background. */
  'patterns.insert': (p: { svg: string; name: string; width: number; height: number; background: string | null }): { marks: number } => {
    const frame = svgFrame(p.svg);
    frame.name = p.name;
    frame.resize(Math.max(1, p.width), Math.max(1, p.height));
    frame.clipsContent = true;
    frame.fills = p.background ? [paint(p.background)] : [];
    finish(frame);
    return { marks: frame.children.length };
  },

  /**
   * Apply one rasterised tile as a TILE image fill. With layers selected their fills are replaced;
   * with nothing selected a new rectangle of the given size is made.
   */
  'patterns.applyTile': (p: { bytes: Uint8Array; scale: number; name: string; width: number; height: number }): { applied: number; skipped: number; created: boolean } => {
    let image: Image;
    try {
      image = figma.createImage(p.bytes);
    } catch (_err) {
      throw new Error('Figma could not read the tile image. Try a smaller tile.');
    }
    const fill: ImagePaint = { type: 'IMAGE', imageHash: image.hash, scaleMode: 'TILE', scalingFactor: 1 / Math.max(1, p.scale) };
    const selection = figma.currentPage.selection;
    if (selection.length === 0) {
      const rect = figma.createRectangle();
      rect.name = p.name;
      rect.resize(Math.max(1, p.width), Math.max(1, p.height));
      rect.fills = [fill];
      finish(rect);
      return { applied: 1, skipped: 0, created: true };
    }
    let applied = 0;
    let skipped = 0;
    for (const node of selection) {
      // Groups and a few other layers have no fill of their own.
      if (!('fills' in node)) {
        skipped++;
        continue;
      }
      try {
        node.fills = [fill];
        applied++;
      } catch (_err) {
        skipped++;
      }
    }
    if (applied > 0) figma.commitUndo();
    return { applied, skipped, created: false };
  },
};
