// Batch export, sandbox side: list the selection and export one layer in one format per call.
// The plugin API exports PNG, JPG, SVG and PDF. The UI makes JPG and WebP from the PNG so it can set their quality.
import type { ExportedFile, LayerList } from '../lib/types';
import { exportLayer, selectedLayers } from './common.main';

export const batchHandlers = {
  'batch.list': (): LayerList => selectedLayers('render'),
  'batch.export': (p: { id: string; format: 'PNG' | 'SVG' | 'PDF'; scale: number }): Promise<ExportedFile> =>
    exportLayer({ id: p.id, format: p.format, scale: p.scale, bounds: 'render' }),
};
