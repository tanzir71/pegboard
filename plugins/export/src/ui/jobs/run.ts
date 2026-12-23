// Runs a saved export from start to finish: finds its frames again, puts them in order and hands them to its tool.
import { pluralize } from '@ofp/shared';
import { client } from '../../client';
import { framesOf, lostFrames, lostNote, seenOf, type Ran, type SavedExport, type SavedTool } from '../../lib/saved';
import { sizesOf } from '../../lib/resize';
import type { Bounds, LayerInfo, LayerList } from '../../lib/types';
import { batchChoice, batchOptions, runBatch } from './batch';
import { combineOptions, runCombine } from './combine';
import { sizeOf, type JobResult, type Steps } from './job';
import { resizeOptions, runResize } from './resize';
import { runShots, shotOptions, siteNames } from './shots';

/** Batch export draws shadows, so it measures them too, and takes each variant of a component set by itself. */
const HOW: Record<SavedTool, { bounds: Bounds; variants: boolean }> = {
  combine: { bounds: 'box', variants: false },
  shots: { bounds: 'box', variants: false },
  resize: { bounds: 'box', variants: false },
  batch: { bounds: 'render', variants: true },
};

export interface Found {
  list: LayerList;
  /** The frames the next run exports, in order. */
  layers: LayerInfo[];
}

export async function findFrames(entry: SavedExport): Promise<Found> {
  const list = await client.call('frames.list', { scope: entry.scope, ...HOW[entry.tool] });
  return { list, layers: framesOf(list.layers, entry) };
}

export function needsPassword(entry: SavedExport): boolean {
  if (entry.tool !== 'combine') return false;
  const options = combineOptions(entry.options);
  return options.kind === 'pdf' && options.pdf.locked;
}

/** "PDF", "PNG, WebP at 1x, 2x". */
export function describeJob(entry: SavedExport): string {
  if (entry.tool === 'combine') {
    const { kind, image } = combineOptions(entry.options);
    return { pdf: 'PDF', pptx: 'PowerPoint', gif: 'GIF', image: `One ${image.format.toUpperCase()}` }[kind];
  }
  if (entry.tool === 'shots') return `Shots for ${siteNames(shotOptions(entry.options))}`;
  if (entry.tool === 'resize') return pluralize(sizesOf(resizeOptions(entry.options).sizes).length, 'size');
  const choice = batchChoice(batchOptions(entry.options));
  return `${choice.formats.map((f) => (f === 'webp' ? 'WebP' : f.toUpperCase())).join(', ')} at ${choice.scales.map((s) => `${s}x`).join(', ')}`;
}

/** Gives the files, and what to keep about the run once they are saved. */
export async function runSaved(entry: SavedExport, fileName: string, steps: Steps, password: string): Promise<{ result: JobResult; ran: Ran }> {
  steps.start(1, 'Looking for its frames');
  const { layers, list } = await findFrames(entry);
  const ran = (result: JobResult): Ran => ({ id: entry.id, seen: seenOf(layers), missing: list.missing || [], lastRun: { at: Date.now(), files: result.files.length, size: sizeOf(result.files) } });
  if (steps.stopped()) {
    const none: JobResult = { files: [], expected: layers.length, made: 0, failed: [], notes: [] };
    return { result: none, ran: ran(none) };
  }
  if (layers.length === 0) throw new Error(`"${entry.name}" finds no frames any more.`);
  const input = { layers, fileName, run: entry.runs + 1, steps };
  const result =
    entry.tool === 'combine'
      ? await runCombine({ ...input, options: combineOptions(entry.options) }, password)
      : entry.tool === 'shots'
        ? await runShots({ ...input, options: shotOptions(entry.options) })
        : entry.tool === 'resize'
          ? await runResize({ ...input, options: resizeOptions(entry.options) })
          : await runBatch({ ...input, options: batchOptions(entry.options) });
  const lost = lostFrames(entry, layers);
  if (lost.length > 0) result.notes.push(lostNote(lost));
  return { result, ran: ran(result) };
}
