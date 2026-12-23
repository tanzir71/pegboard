// PDF, sandbox side: list the selected frames with their canvas position, and export one as PDF or PNG per call.
// Pages use the frame's own box, so a drop shadow on a frame does not grow its page.
import type { ExportedFile, LayerList } from '../lib/types';
import { exportLayer, selectedLayers } from './common.main';

export const pdfHandlers = {
  'pdf.list': (): LayerList => selectedLayers('box'),
  'pdf.export': (p: { id: string; format: 'PDF' | 'PNG'; scale: number }): Promise<ExportedFile> => exportLayer({ id: p.id, format: p.format, scale: p.scale, bounds: 'box' }),
};
