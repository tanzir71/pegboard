// Batch export without its panel: every layer in every size and format, named by a pattern.
import { client } from '../../client';
import { isRaster, planFiles, type BatchFormat, type NameCase, type Plan } from '../../lib/paths';
import { dateText } from '../../lib/outname';
import type { LayerInfo } from '../../lib/types';
import { asBytes } from '../bytes';
import { decode, encode, nextFrame, onWhite } from '../canvas';
import { BATCH_PRESETS, nameOptionsFor, variantsFor, type BatchChoice, type BatchPreset } from '../logic';
import type { JobInput, JobResult } from './job';

export interface BatchOptions {
  preset: BatchPreset;
  /** The last mix put together by hand. */
  custom: BatchChoice;
  pattern: string;
  nameCase: NameCase;
  folders: boolean;
  /** JPG and WebP quality, 1 to 100. */
  quality: number;
}

export const BATCH_DEFAULTS: BatchOptions = { preset: 'ios', custom: { scales: [1, 2], formats: ['png'], naming: 'suffix' }, pattern: '{name}', nameCase: 'keep', folders: true, quality: 85 };

export const batchOptions = (stored: unknown): BatchOptions => ({ ...BATCH_DEFAULTS, ...(typeof stored === 'object' && stored !== null ? (stored as Partial<BatchOptions>) : {}) });

export const batchChoice = (options: BatchOptions): BatchChoice => (options.preset === 'custom' ? options.custom : BATCH_PRESETS[options.preset]);

/** Every file the export will write. `fileName` is the Figma file, for {file}. */
export function planBatch(layers: ReadonlyArray<LayerInfo>, options: BatchOptions, fileName: string): Plan {
  const choice = batchChoice(options);
  return planFiles(layers, variantsFor(choice, options.pattern), nameOptionsFor(choice, { pattern: options.pattern, nameCase: options.nameCase, folders: options.folders, file: fileName, date: dateText(new Date()) }));
}

const SANDBOX_FORMAT: Record<BatchFormat, 'PNG' | 'SVG' | 'PDF'> = { png: 'PNG', jpg: 'PNG', webp: 'PNG', svg: 'SVG', pdf: 'PDF' };

export interface BatchProblem {
  layerId: string;
  text: string;
}

export async function runBatch(input: JobInput<BatchOptions>): Promise<JobResult & { problems: BatchProblem[] }> {
  const { steps, options } = input;
  const plan = planBatch(input.layers, options, input.fileName);
  const files: JobResult['files'] = [];
  const problems: BatchProblem[] = [];
  // One PNG per layer and scale is enough for PNG, JPG and WebP at that scale.
  let cacheLayer = '';
  let cache = new Map<number, Uint8Array>();
  steps.start(plan.files.length);
  for (let i = 0; i < plan.files.length; i++) {
    if (steps.stopped()) return { files: [], expected: plan.files.length, made: 0, failed: [], notes: [], problems };
    const file = plan.files[i];
    steps.step(i, file.path);
    try {
      if (file.layerId !== cacheLayer) {
        cacheLayer = file.layerId;
        cache = new Map();
      }
      let bytes: Uint8Array;
      if (isRaster(file.format)) {
        let png = cache.get(file.scale);
        if (!png) {
          png = asBytes((await client.call('batch.export', { id: file.layerId, format: 'PNG', scale: file.scale })).bytes);
          cache.set(file.scale, png);
        }
        if (file.format === 'png') {
          bytes = png;
        } else {
          await nextFrame();
          const canvas = await decode(png);
          bytes = await encode(file.format === 'jpg' ? onWhite(canvas) : canvas, file.format, options.quality / 100);
        }
      } else {
        bytes = asBytes((await client.call('batch.export', { id: file.layerId, format: SANDBOX_FORMAT[file.format], scale: 1 })).bytes);
      }
      files.push({ name: file.path, data: bytes });
    } catch (err) {
      problems.push({ layerId: file.layerId, text: `${file.path}: ${(err as Error).message}` });
    }
  }
  return { files, expected: plan.files.length, made: files.length, failed: problems.map((p) => p.text), notes: [], problems };
}
