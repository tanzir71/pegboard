// Noise, sandbox side: lays a tile over the selected layers, as a new rectangle or as an extra fill.
import { insideInstance, pause } from '@ofp/sandbox';
import type { NoiseBlend } from '../lib/noise';
import { leadersFirst, partners, sameFills } from '../sandbox/partners';
import { anchorFor, copyCorners, coverFrame, insertAfter, pageTransform, sizeOf } from '../sandbox/pixels';

// On a noise rectangle: the layer it covers. Applying again replaces it instead of stacking another.
const COVER_KEY = 'pegboard-noise-for';
// On a layer that was given a noise fill: that fill's image hash, for the same reason.
const FILL_KEY = 'pegboard-noise-fill';

const BLENDS: NoiseBlend[] = ['OVERLAY', 'SOFT_LIGHT', 'MULTIPLY', 'SCREEN'];

export interface NoiseApplied {
  /** Layers that got the texture. */
  applied: number;
  /** Earlier textures from this tool that were replaced. */
  replaced: number;
  /** Layers left alone because they cannot take a fill (only in 'fill' mode) or have no area. */
  skipped: number;
}

export const noiseHandlers = {
  /**
   * Cover every selected layer with the tile. 'layer' adds a rectangle named Noise with a tiled image fill,
   * the blend mode and the opacity: inside frames and components (so it is clipped with them), above other layers.
   * 'fill' adds the tile as one more fill on the layer itself, which follows the layer's shape.
   * `density` 2 draws the tile at half size, for sharper grain when exporting at 2x.
   */
  'noise.apply': async (p: { bytes: Uint8Array; blend: NoiseBlend; opacity: number; mode: 'layer' | 'fill'; density: number }): Promise<NoiseApplied> => {
    const selection = figma.currentPage.selection.slice();
    if (selection.length === 0) throw new Error('Select at least one layer to cover.');
    const blend: NoiseBlend = BLENDS.indexOf(p.blend) === -1 ? 'OVERLAY' : p.blend;
    const opacity = Math.min(1, Math.max(0, p.opacity));
    const image = figma.createImage(p.bytes);
    const tile: ImagePaint = { type: 'IMAGE', imageHash: image.hash, scaleMode: 'TILE', scalingFactor: p.density === 2 ? 0.5 : 1 };
    const result: NoiseApplied = { applied: 0, replaced: 0, skipped: 0 };

    const covers = partners(COVER_KEY);
    const targets = p.mode === 'fill' ? { nodes: selection, lost: 0 } : await covers.owners(selection);
    result.skipped = targets.lost;

    let since = 0;
    for (const { node, leaders } of await leadersFirst(targets.nodes)) {
      if (++since % 50 === 0) await pause();
      const size = sizeOf(node);
      if (!(size.width > 0) || !(size.height > 0)) {
        result.skipped++;
        continue;
      }

      if (p.mode === 'fill') {
        if (!('fills' in node) || node.fills === figma.mixed) {
          result.skipped++;
          continue;
        }
        if (leaders.some((leader) => sameFills(leader, node))) {
          // An instance whose main component just got the texture shows it too.
          result.applied++;
          continue;
        }
        const old = node.getPluginData(FILL_KEY);
        const current = node.fills as ReadonlyArray<Paint>;
        const fills = current.filter((f) => !(old && f.type === 'IMAGE' && f.imageHash === old));
        if (fills.length !== current.length) result.replaced++;
        fills.push(Object.assign({}, tile, { blendMode: blend, opacity }));
        node.fills = fills;
        node.setPluginData(FILL_KEY, image.hash);
        result.applied++;
        continue;
      }

      const found = await covers.find(node, true);
      result.applied++;
      result.replaced += found.own.length;
      if (covers.arrived(found.inherited)) {
        covers.clear(found.own);
        continue;
      }
      result.replaced += found.inherited.length;
      covers.clear(found.own.concat(found.inherited));

      const rect = figma.createRectangle();
      rect.name = 'Noise';
      rect.fills = [tile];
      rect.blendMode = blend;
      rect.opacity = opacity;
      rect.resize(Math.max(0.01, size.width), Math.max(0.01, size.height));
      if ((node.type === 'FRAME' || node.type === 'COMPONENT') && !insideInstance(node)) {
        coverFrame(node, rect, 'top', covers.lists);
      } else {
        insertAfter(rect, anchorFor(node, 'over'), pageTransform(node), false, covers.lists);
        copyCorners(node, rect);
      }
      covers.join(node, rect);
    }

    figma.commitUndo();
    return result;
  },
};
