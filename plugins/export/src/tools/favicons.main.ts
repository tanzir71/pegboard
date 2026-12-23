// Favicons, sandbox side: describe the selected layer and export it at one icon size per call, plus once as SVG.
import type { ExportedFile, LayerInfo } from '../lib/types';
import { exportLayer, findLayer, rectOf, selectedLayers } from './common.main';

export interface FaviconSource {
  /** The first selected layer that can be exported, or null. */
  layer: LayerInfo | null;
  /** How many layers are selected, so the panel can say when only the first is used. */
  count: number;
}

export const faviconsHandlers = {
  'favicons.read': (): FaviconSource => {
    const list = selectedLayers('box');
    return { layer: list.layers[0] || null, count: figma.currentPage.selection.length };
  },

  /** The layer as a PNG whose longer side is `size` px, rendered by Figma at that size rather than scaled afterwards. */
  'favicons.export': async (p: { id: string; size: number }): Promise<ExportedFile> => {
    const node = await findLayer(p.id);
    const rect = rectOf(node, 'box');
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) throw new Error(`"${node.name}" has no area to export.`);
    const width = rect.width >= rect.height ? p.size : Math.max(1, Math.round((p.size * rect.width) / rect.height));
    return exportLayer({ id: p.id, format: 'PNG', width, bounds: 'box' });
  },

  'favicons.svg': (p: { id: string }): Promise<ExportedFile> => exportLayer({ id: p.id, format: 'SVG', bounds: 'box' }),
};
