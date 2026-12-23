// Email, sandbox side: reads the selected frame and exports the layers the email needs as pictures.
// The HTML itself is written in the UI by lib/email.ts.
import { emit, pause } from '@ofp/sandbox';
import { exportScale } from '../lib/email';
import type { Snapshot } from '../lib/snapshot';
import { snapshotNode } from './snapshot.main';

const FRAMES = ['FRAME', 'COMPONENT', 'INSTANCE'];
const MAX_IMAGES = 150;

export interface EmailRead {
  /** Null when nothing usable is selected; `reason` then says why. */
  snapshot: Snapshot | null;
  reason: string;
  /** How many layers are selected. Only the first is read. */
  selected: number;
}

export interface EmailExportFile {
  id: string;
  /** PNG bytes. */
  bytes: Uint8Array;
  /** The scale it was exported at: 2, or less for very large layers. */
  scale: number;
}

export interface EmailExport {
  files: EmailExportFile[];
  /** Ids of layers that are gone or could not be exported. */
  failed: string[];
}

export const emailHandlers = {
  /** The first selected frame and everything visible inside it. Called on open and on every selection change. */
  'email.read': async (): Promise<EmailRead> => {
    const selection = figma.currentPage.selection;
    const node = selection[0];
    if (!node) return { snapshot: null, reason: '', selected: 0 };
    if (FRAMES.indexOf(node.type) === -1) return { snapshot: null, reason: 'Select a frame, component or instance to turn into an email.', selected: selection.length };
    return { snapshot: await snapshotNode(node), reason: '', selected: selection.length };
  },

  /** PNG at 2x for each layer id. Emits `email.progress` with { done, total } as it goes. */
  'email.export': async (params: { ids: string[] }): Promise<EmailExport> => {
    const ids = params.ids.filter((id, i) => params.ids.indexOf(id) === i);
    if (ids.length > MAX_IMAGES) throw new Error(`This frame needs ${ids.length} images. Flatten or simplify some layers so it needs ${MAX_IMAGES} or fewer.`);
    const files: EmailExportFile[] = [];
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      const node = await figma.getNodeByIdAsync(ids[i]);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') {
        failed.push(ids[i]);
      } else {
        const scene = node as SceneNode;
        const scale = exportScale(scene.width, scene.height);
        try {
          // The HTML gives the picture the layer's own size, so leave out shadows and strokes that reach past it.
          const bytes = await scene.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, useAbsoluteBounds: true });
          files.push({ id: ids[i], bytes, scale });
        } catch (_e) {
          failed.push(ids[i]);
        }
      }
      emit('email.progress', { done: i + 1, total: ids.length });
      await pause();
    }
    return { files, failed };
  },
};
