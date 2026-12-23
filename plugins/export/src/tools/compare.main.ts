// Compare, sandbox side: export the selected frames as PNG, and place a finished diff picture beside a frame.
import { pageOf } from '@ofp/sandbox';
import { pngSize } from '../lib/image';
import { MAX_SIDE } from '../lib/scale';
import { overlaps } from '../lib/slidetext';
import type { ExportedFile, LayerList } from '../lib/types';
import { exportLayer, findLayer, rectOf, selectedLayers } from './common.main';

/** Plugin data key on a placed diff. Its value is the id of the frame the diff belongs to. */
const DIFF_FOR = 'diffFor';
const GAP = 40;

export const compareHandlers = {
  'compare.read': (): LayerList => selectedLayers('box'),

  /** A frame as PNG: at an exact width to match a screenshot, or at a scale. Capped at 4096 px a side. */
  'compare.export': (p: { id: string; width?: number; scale?: number }): Promise<ExportedFile> => exportLayer({ id: p.id, format: 'PNG', width: p.width, scale: p.scale, bounds: 'box' }),

  /** Two frames ready to compare: the design at 1x, and the build drawn at exactly the design's pixel width. */
  'compare.pair': async (p: { design: string; build: string }): Promise<{ design: ExportedFile; build: ExportedFile }> => {
    const design = await exportLayer({ id: p.design, format: 'PNG', scale: 1, bounds: 'box' });
    const build = await exportLayer({ id: p.build, format: 'PNG', width: design.width, bounds: 'box' });
    return { design, build };
  },

  /** Put the diff on the canvas to the right of its frame, at the frame's width. A diff placed earlier for the same frame is replaced. */
  'compare.place': async (p: { id: string; bytes: Uint8Array }): Promise<{ id: string; replaced: boolean }> => {
    const frame = await findLayer(p.id);
    const box = rectOf(frame, 'box');
    if (!box) throw new Error(`"${frame.name}" has no position on the canvas.`);
    const size = pngSize(p.bytes);
    if (!size) throw new Error('The diff picture is not a PNG.');
    if (size.width > MAX_SIDE || size.height > MAX_SIDE) throw new Error('Figma cannot place pictures larger than 4096 px a side.');

    const page = pageOf(frame);
    if (page && page !== figma.currentPage) await figma.setCurrentPageAsync(page);

    let replaced = false;
    for (const child of figma.currentPage.children.slice()) {
      if (child.getPluginData(DIFF_FOR) === frame.id) {
        child.remove();
        replaced = true;
      }
    }

    const width = box.width;
    const height = (box.width * size.height) / size.width;
    // Start right of the frame and step past anything already there.
    let x = box.x + box.width + GAP;
    const y = box.y;
    for (let guard = 0; guard < 200; guard++) {
      let moved = false;
      for (const child of figma.currentPage.children) {
        const other = 'absoluteBoundingBox' in child ? child.absoluteBoundingBox : null;
        if (other && overlaps({ x, y, width, height }, other)) {
          x = other.x + other.width + GAP;
          moved = true;
        }
      }
      if (!moved) break;
    }

    const image = figma.createImage(p.bytes);
    const rect = figma.createRectangle();
    rect.name = `${frame.name} · diff`;
    rect.resize(width, height);
    rect.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
    rect.x = x;
    rect.y = y;
    rect.setPluginData(DIFF_FOR, frame.id);
    figma.currentPage.selection = [rect];
    figma.viewport.scrollAndZoomIntoView([frame, rect]);
    figma.commitUndo();
    return { id: rect.id, replaced };
  },
};
