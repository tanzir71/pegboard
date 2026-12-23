// Sandbox helpers every tool in this suite shares: describe the selection and export one layer per call.
// One layer per call keeps each bridge message small and lets the UI show progress between calls.
import { focusNodes } from '@ofp/sandbox';
import { pngSize } from '../lib/image';
import { capScale, exportSize } from '../lib/scale';
import type { Bounds, ExportedFile, LayerInfo, LayerList } from '../lib/types';

export type Exportable = SceneNode & ExportMixin;

/** Marks the frames that Place in Portfolio shots and Resize makes. */
export const PLACED = 'placed';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The box an export covers. `render` includes shadows and outside strokes, as Figma's own export does. */
export function rectOf(node: SceneNode, bounds: Bounds): Rect | null {
  if (bounds === 'render' && 'absoluteRenderBounds' in node) return node.absoluteRenderBounds;
  if ('absoluteBoundingBox' in node && node.absoluteBoundingBox) return node.absoluteBoundingBox;
  return null;
}

function canExport(node: SceneNode, bounds: Bounds): boolean {
  if (!('exportAsync' in node) || !node.visible) return false;
  const rect = rectOf(node, bounds);
  return !!rect && rect.width > 0 && rect.height > 0;
}

function info(node: SceneNode, bounds: Bounds): LayerInfo {
  const rect = rectOf(node, bounds) as Rect;
  return { id: node.id, name: node.name, width: round2(rect.width), height: round2(rect.height), x: round2(rect.x), y: round2(rect.y), page: figma.currentPage.name };
}

/** The selected layers that can be exported, in layer order. */
export function selectedLayers(bounds: Bounds): LayerList {
  const selection = figma.currentPage.selection;
  const layers: LayerInfo[] = [];
  let skipped = 0;
  for (const node of selection) {
    if (canExport(node, bounds)) layers.push(info(node, bounds));
    else skipped++;
  }
  return { layers, skipped, p3: figma.root.documentColorProfile === 'DISPLAY_P3' };
}

/** Look a layer up again by id. The selection may have changed since the UI listed it. */
export async function findLayer(id: string): Promise<Exportable> {
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.removed || node.type === 'DOCUMENT' || node.type === 'PAGE' || !('exportAsync' in node)) {
    throw new Error('That layer is no longer in the file. Select it again.');
  }
  return node as Exportable;
}

export interface ExportRequest {
  id: string;
  format: 'PNG' | 'SVG' | 'PDF';
  /** For PNG. Lowered when the picture would be larger than most apps can open. */
  scale?: number;
  /** For PNG: an exact output width in px instead of a scale. */
  width?: number;
  bounds: Bounds;
}

/** Export one layer. PNG is always sRGB, because everything the UI encodes from it (JPG, WebP, a smaller PNG) carries no colour profile. */
export async function exportLayer(req: ExportRequest): Promise<ExportedFile> {
  const node = await findLayer(req.id);
  return exportNode(node, req);
}

/** Seconds one layer may take. A layer Figma never finishes would otherwise hold up the whole set. */
const PATIENCE = 90;

/** The answer, or an error when it takes longer than PATIENCE. The export itself cannot be stopped, only left behind. */
function inTime(work: Promise<Uint8Array>, name: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SlowError(`"${name}" was still exporting after ${PATIENCE} seconds, so it was left out. Large blurs and pictures are the usual cause.`)), PATIENCE * 1000);
    work.then(
      (bytes) => {
        clearTimeout(timer);
        resolve(bytes);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

class SlowError extends Error {}

export async function exportNode(node: Exportable, req: Omit<ExportRequest, 'id'>): Promise<ExportedFile> {
  const rect = rectOf(node, req.bounds);
  if (!node.visible || !rect || !(rect.width > 0) || !(rect.height > 0)) throw new Error(`"${node.name}" has nothing visible to export.`);
  const useAbsoluteBounds = req.bounds === 'box';
  try {
    if (req.format !== 'PNG') {
      const bytes = await inTime(node.exportAsync({ format: req.format, useAbsoluteBounds }), node.name);
      return { bytes, name: node.name, size: bytes.length, width: round2(rect.width), height: round2(rect.height), scale: 1 };
    }
    const wanted = req.width && req.width > 0 ? req.width / rect.width : req.scale && req.scale > 0 ? req.scale : 1;
    const scale = capScale(rect.width, rect.height, wanted);
    // An exact width keeps icons pixel-true. A capped export falls back to a scale.
    const constraint: ExportSettingsConstraints = req.width && req.width > 0 && scale === wanted ? { type: 'WIDTH', value: Math.round(req.width) } : { type: 'SCALE', value: scale };
    const bytes = await inTime(node.exportAsync({ format: 'PNG', useAbsoluteBounds, constraint, colorProfile: 'SRGB' }), node.name);
    const real = pngSize(bytes) || exportSize(rect.width, rect.height, scale);
    return { bytes, name: node.name, size: bytes.length, width: real.width, height: real.height, scale };
  } catch (err) {
    if (err instanceof SlowError) throw err;
    throw new Error(`Figma could not export "${node.name}". Check that it has something visible in it.`);
  }
}

/** A small picture of a layer for its row in a panel. */
export interface Thumbnail {
  id: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}

export const commonHandlers = {
  /** Select listed layers on the canvas when their row is clicked. */
  'layers.focus': (p: { ids: string[] }): Promise<number> => focusNodes(p.ids),

  /** One layer as a PNG of an exact width. */
  'layers.picture': (p: { id: string; width: number }): Promise<ExportedFile> => exportLayer({ id: p.id, format: 'PNG', width: p.width, bounds: 'box' }),

  /**
   * Small PNGs of the listed layers, the longer side `size` px. A layer that cannot be drawn is left out:
   * its row still works, it just shows an icon instead of a picture.
   */
  'layers.thumbs': async (p: { ids: string[]; size: number }): Promise<Thumbnail[]> => {
    const size = Math.max(8, Math.min(256, Math.round(p.size)));
    const out: Thumbnail[] = [];
    for (const id of p.ids) {
      try {
        const node = await figma.getNodeByIdAsync(id);
        if (!node || node.removed || node.type === 'DOCUMENT' || node.type === 'PAGE' || !('exportAsync' in node)) continue;
        const rect = rectOf(node, 'box');
        if (!rect || !(rect.width > 0) || !(rect.height > 0)) continue;
        const constraint: ExportSettingsConstraints = { type: rect.width >= rect.height ? 'WIDTH' : 'HEIGHT', value: size };
        const bytes = await node.exportAsync({ format: 'PNG', useAbsoluteBounds: true, constraint, colorProfile: 'SRGB' });
        const real = pngSize(bytes);
        out.push({ id, bytes, width: real ? real.width : size, height: real ? real.height : size });
      } catch (_err) {
        // No picture for this one.
      }
    }
    return out;
  },
};
