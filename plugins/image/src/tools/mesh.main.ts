// Mesh gradients, sandbox side: reports the selection's size and places the rendered gradient.
import { placeOnPage } from '@ofp/sandbox';
import { leadersFirst, sameFills } from '../sandbox/partners';
import { sizeOf } from '../sandbox/pixels';

export interface MeshTarget {
  name: string;
  /** Size of the first selected layer in px. */
  width: number;
  height: number;
  /** How many layers are selected. */
  count: number;
}

export interface MeshApplied {
  /** Layers whose fill is now the gradient, or 1 for a new rectangle. */
  applied: number;
  /** Selected layers that cannot take an image fill. */
  skipped: number;
  /** Id of the new rectangle. Empty in 'fill' mode. */
  createdId: string;
}

export const meshHandlers = {
  /** The first selected layer's name and size, so the gradient can be rendered in its proportions. Null when nothing is selected. */
  'mesh.target': (): MeshTarget | null => {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) return null;
    const size = sizeOf(selection[0]);
    return { name: selection[0].name, width: size.width, height: size.height, count: selection.length };
  },

  /**
   * Place a rendered gradient (PNG bytes, at most 4096 px a side). 'fill' makes it the only fill of every selected layer
   * that can take one; 'rect' makes a new rectangle of `width` by `height` px on the page and selects it.
   */
  'mesh.apply': async (p: { bytes: Uint8Array; mode: 'fill' | 'rect'; width: number; height: number }): Promise<MeshApplied> => {
    const selection = figma.currentPage.selection.slice();
    if (p.mode === 'fill' && selection.length === 0) throw new Error('Select a layer to fill, or apply as a new rectangle.');
    const image = figma.createImage(p.bytes);
    const paint: ImagePaint = { type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' };
    const result: MeshApplied = { applied: 0, skipped: 0, createdId: '' };

    if (p.mode === 'rect') {
      const rect = figma.createRectangle();
      rect.name = 'Mesh gradient';
      rect.resize(Math.min(4096, Math.max(1, p.width)), Math.min(4096, Math.max(1, p.height)));
      rect.fills = [paint];
      placeOnPage(rect);
      figma.currentPage.selection = [rect];
      result.applied = 1;
      result.createdId = rect.id;
    } else {
      for (const { node, leaders } of await leadersFirst(selection)) {
        const size = sizeOf(node);
        // A line has fills as far as Figma is concerned, but no area to show them on.
        if (!('fills' in node) || !(size.width > 0) || !(size.height > 0)) {
          result.skipped++;
          continue;
        }
        if (leaders.some((leader) => sameFills(leader, node))) {
          result.applied++;
          continue;
        }
        try {
          node.fills = [paint];
          result.applied++;
        } catch (_e) {
          // Some layers have fills but refuse an image, a section for one.
          result.skipped++;
        }
      }
      if (result.applied === 0) throw new Error('None of the selected layers can take a fill. Select a shape or a frame, or apply as a new rectangle.');
    }

    figma.commitUndo();
    return result;
  },
};
