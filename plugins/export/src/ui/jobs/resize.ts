// Resizing without its panel: designs in, each of them in every chosen size out.
import { client } from '../../client';
import { edgesOf } from '../../lib/edges';
import { CENTRE, howToResize, lay, resizedPath, sizesOf, uniquePaths, type Focus, type ResizeMode } from '../../lib/resize';
import type { Preset } from '../../lib/sizes';
import type { LayerInfo } from '../../lib/types';
import { asBytes } from '../bytes';
import { context, decode, newCanvas, nextFrame, pixelsOf } from '../canvas';
import { encodeUnder, type Picture } from '../limit';
import { drawResized, planResized, type Room } from '../resizeart';
import { colorsOf } from '../shotart';
import type { JobInput, JobResult } from './job';
import { loadBackdrop, loadPeeks } from './shots';

export interface ResizeOptions {
  sizes: string[];
  mode: ResizeMode;
  /** What to keep in view, by focusKey. */
  focus: Record<string, Focus>;
  room: Room;
  /** 'best' is a PNG, or a JPG where a PNG would be too large. */
  format: 'best' | Picture;
}

export const RESIZE_DEFAULTS: ResizeOptions = {
  sizes: ['ig-portrait', 'ig-story', 'x-wide', 'li-link', 'og', 'yt-thumb'],
  mode: 'auto',
  focus: {},
  room: { kind: 'edges' },
  format: 'best',
};

export function resizeOptions(stored: unknown): ResizeOptions {
  return { ...RESIZE_DEFAULTS, ...(typeof stored === 'object' && stored !== null ? (stored as Partial<ResizeOptions>) : {}) };
}

/** The settings without what belongs to one file: a layer of it, and what to keep in view of its designs. */
export const portableResize = (options: ResizeOptions): ResizeOptions => ({ ...options, focus: {}, room: options.room.kind === 'layer' ? RESIZE_DEFAULTS.room : options.room });

/** The focus of a design in one size, or in every size that has none of its own. */
export const focusKey = (layer: string, size?: string): string => (size ? `${layer}|${size}` : layer);
export const focusOf = (focus: Record<string, Focus>, layer: string, size: string): Focus => focus[focusKey(layer, size)] || focus[focusKey(layer)] || CENTRE;

export interface ResizeStep {
  layer: LayerInfo;
  preset: Preset;
  /** Path without its extension. */
  path: string;
}

export function planResize(layers: ReadonlyArray<LayerInfo>, options: ResizeOptions): ResizeStep[] {
  const sizes = sizesOf(options.sizes);
  const groups = sizes.length > 8 && new Set(sizes.map((s) => s.group)).size > 1;
  const steps = layers.flatMap((layer) => sizes.map((preset) => ({ layer, preset, path: resizedPath(layer.name, preset, { designs: layers.length > 1, groups }) })));
  const paths = uniquePaths(steps.map((s) => s.path.toLowerCase()));
  return steps.map((step, i) => ({ ...step, path: paths[i] }));
}

/** A design is never exported wider than this. */
const WIDEST = 8000;
/** A picture shrunk by more than this is drawn again by Figma, so the text of a small banner stays sharp. */
const SHRINK = 1.5;

export async function runResize(input: JobInput<ResizeOptions>): Promise<JobResult> {
  const { steps, options } = input;
  const plan = planResize(input.layers, options);
  const failed: string[] = [];
  const notes: string[] = [];
  const files: JobResult['files'] = [];
  const none = (): JobResult => ({ files: [], expected: plan.length, made: 0, failed, notes });
  if (plan.length === 0) return none();
  steps.start(plan.length, 'Looking at the designs');

  const peeks = await loadPeeks(input.layers, { fresh: true, wanted: () => !steps.stopped() });
  let layer: HTMLCanvasElement | null = null;
  if (options.room.kind === 'layer') {
    const { name } = options.room;
    layer = await loadBackdrop(options.room, 2400).catch((err: Error) => {
      notes.push(`"${name}" could not be used behind the designs, so a colour is. ${err.message}`);
      return null;
    });
  }

  const jpgs: string[] = [];
  const over: string[] = [];
  let made = 0;
  let done = 0;
  for (const design of input.layers) {
    const wanted = plan.filter((step) => step.layer === design);
    const drawn: HTMLCanvasElement[] = [];
    const draw = async (width: number): Promise<HTMLCanvasElement> => {
      const ready = drawn.find((p) => p.width >= width && p.width <= width * SHRINK);
      if (ready) return ready;
      const picture = await decode(asBytes((await client.call('layers.picture', { id: design.id, width })).bytes));
      drawn.push(picture);
      return picture;
    };
    const peek = peeks.get(design.id);
    const small = peek ? pixelsOf(peek) : null;
    const edges = small ? edgesOf(small.data, small.width, small.height) : { top: null, right: null, bottom: null, left: null };
    const need = (preset: Preset) => Math.min(WIDEST, Math.ceil(lay(howToResize(options.mode, design, preset, edges), design, preset).width));
    try {
      steps.step(done, design.name);
      await draw(Math.max(...wanted.map(({ preset }) => need(preset))));
    } catch (err) {
      failed.push(`${design.name}: ${(err as Error).message}`);
      done += wanted.length;
      continue;
    }
    const colors = peek ? colorsOf(new Map([[design.id, peek]])) : colorsOf(new Map());
    for (const { preset, path } of wanted) {
      if (steps.stopped()) return none();
      steps.step(done++, `${design.name}, ${preset.label}`);
      await nextFrame();
      try {
        const picture = await draw(need(preset));
        const resized = planResized({ design, target: preset, mode: options.mode, focus: focusOf(options.focus, design.id, preset.id), edges, room: options.room, colors, picture, layer });
        const canvas = newCanvas(preset.width, preset.height);
        drawResized(context(canvas), resized, picture);
        const file = await encodeUnder(canvas, { limit: preset.bytes, opaque: preset.opaque, png: preset.png, format: options.format === 'best' ? 'png' : options.format });
        if (file.kind === 'jpg' && options.format !== 'jpg') jpgs.push(preset.label);
        if (file.over) over.push(`${preset.group}, ${preset.label}`);
        files.push({ name: `${path}.${file.kind}`, data: file.bytes });
        made++;
      } catch (err) {
        failed.push(`${design.name}, ${preset.label}: ${(err as Error).message}`);
      }
    }
  }
  if (jpgs.length > 0) notes.push(`${jpgs.length === 1 ? 'One picture is a JPG' : `${jpgs.length} pictures are JPGs`}, because a PNG would be larger than the site takes.`);
  if (over.length > 0) notes.push(`Still over the size limit: ${over.slice(0, 3).join('; ')}${over.length > 3 ? ` and ${over.length - 3} more` : ''}.`);
  return made === 0 ? none() : { files, expected: plan.length, made, failed, notes };
}
