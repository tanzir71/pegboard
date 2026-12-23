// Compress, sandbox side: list the selection and hand over one PNG per call. All encoding happens in the UI.
import type { ExportedFile, LayerList } from '../lib/types';
import { exportLayer, selectedLayers } from './common.main';

/** One answer of `compress.exportMany`: the PNG, or why this layer could not be exported. */
export interface ManyExport {
  id: string;
  file?: ExportedFile;
  error?: string;
}

export const compressHandlers = {
  'compress.list': (): LayerList => selectedLayers('render'),
  /** One layer as PNG at the scale asked for, capped at 4096 px a side. */
  'compress.export': (p: { id: string; scale: number }): Promise<ExportedFile> => exportLayer({ id: p.id, format: 'PNG', scale: p.scale, bounds: 'render' }),

  /**
   * The same export for a few layers in one message, so a selection of small icons does not need a round trip each.
   * The UI keeps each call under a pixel budget. One layer failing does not fail the rest.
   */
  'compress.exportMany': async (p: { items: Array<{ id: string; scale: number }> }): Promise<ManyExport[]> => {
    const out: ManyExport[] = [];
    for (const item of p.items) {
      try {
        out.push({ id: item.id, file: await exportLayer({ id: item.id, format: 'PNG', scale: item.scale, bounds: 'render' }) });
      } catch (err) {
        out.push({ id: item.id, error: (err as Error).message });
      }
    }
    return out;
  },
};
