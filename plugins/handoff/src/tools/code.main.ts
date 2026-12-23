// Code, sandbox side: reads the selected layer into a snapshot, then the artwork and pictures in it.
// The UI writes the code from both.
import { emit, pause } from '@ofp/sandbox';
import { exportScale } from '../lib/email';
import type { WantedPicture } from '../lib/markup';
import type { CodeAssets } from '../lib/pictures';
import { round2 } from '../lib/snapshot';
import { hasPicture } from './find.main';
import { snapshotSelection, type SelectionSnapshot } from './snapshot.main';

const MAX_PICTURES = 300;

async function layer(id: string): Promise<SceneNode | null> {
  const node = await figma.getNodeByIdAsync(id);
  return !node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT' ? null : (node as SceneNode);
}

/** PNG of a layer without the shadows that reach past it, so it has exactly the layer's own size. */
const drawn = (node: SceneNode, scale: number) => node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, useAbsoluteBounds: true });

export const codeHandlers = {
  /** The first selected layer and everything visible inside it. `snapshot` is null when nothing is selected. */
  'code.read': (): Promise<SelectionSnapshot> => snapshotSelection(),

  /** The artwork as SVG, the pictures as files, and the layer itself as one picture. Emits `code.progress` with { done, total }. */
  'code.assets': async (params: { id: string; wanted: WantedPicture[] }): Promise<CodeAssets> => {
    const out: CodeAssets = { art: [], images: [], layer: null, failed: 0 };
    const wanted = params.wanted.slice(0, MAX_PICTURES);
    out.failed = params.wanted.length - wanted.length;
    for (let i = 0; i < wanted.length; i++) {
      const want = wanted[i];
      try {
        const image = want.hash ? figma.getImageByHash(want.hash) : null;
        if (image) {
          const size = await image.getSizeAsync();
          out.images.push({ key: want.key, name: want.name, width: size.width, height: size.height, bytes: await image.getBytesAsync() });
        } else {
          const node = await layer(want.id);
          if (!node || !hasPicture(node)) {
            out.failed++;
          } else if (want.kind === 'svg') {
            const svg = await node.exportAsync({ format: 'SVG_STRING' });
            const box = node.absoluteBoundingBox;
            const seen = 'absoluteRenderBounds' in node ? node.absoluteRenderBounds : null;
            const offset = box && seen ? { dx: round2(box.x - seen.x), dy: round2(box.y - seen.y) } : {};
            out.art.push(Object.assign({ id: want.id, name: want.name, svg }, offset));
          } else {
            const scale = exportScale(want.width, want.height);
            out.images.push({ key: want.key, name: want.name, width: round2(want.width * scale), height: round2(want.height * scale), bytes: await drawn(node, scale) });
          }
        }
      } catch (_e) {
        out.failed++;
      }
      emit('code.progress', { done: i + 1, total: wanted.length + 1 });
      await pause();
    }
    const node = await layer(params.id);
    if (node) {
      try {
        const box = node.absoluteBoundingBox;
        const seen = ('absoluteRenderBounds' in node ? node.absoluteRenderBounds : null) || box;
        if (box && seen) {
          const scale = Math.min(2, 1600 / Math.max(seen.width, seen.height, 1));
          const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale } });
          out.layer = { x: round2(seen.x - box.x), y: round2(seen.y - box.y), width: round2(seen.width), height: round2(seen.height), bytes };
        }
      } catch (_e) {
        // Without it there is only nothing to compare with.
      }
    }
    return out;
  },
};
