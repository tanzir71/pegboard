// Portfolio shots without their panel: screens in, a set of sized and numbered pictures for each site out.
import { client } from '../../client';
import { cutRows, kindOf, layoutsFor, planShots, rowActivity, siteOf, suggested, widestUse, type FrameStyle, type LayoutId, type Shot, type SiteId } from '../../lib/shots';
import { nameList } from '../../lib/saved';
import type { LayerInfo } from '../../lib/types';
import { asBytes } from '../bytes';
import { context, decode, newCanvas, nextFrame, pixelsOf } from '../canvas';
import { encodeUnder } from '../limit';
import { behindShot, colorsOf, drawShot, type Backdrop, type Behind, type Look, type Pictures } from '../shotart';
import type { JobInput, JobResult } from './job';

export interface ShotOptions {
  sites: SiteId[];
  /** Ticked layouts. Those the screens cannot fill are passed over, and when none is left the suggested ones are made. */
  layouts: LayoutId[];
  from: Partial<Record<LayoutId, number>>;
  frame: FrameStyle;
  shadow: boolean;
  backdrop: Backdrop;
}

export const SHOT_DEFAULTS: ShotOptions = { sites: ['dribbble'], layouts: [], from: {}, frame: 'none', shadow: true, backdrop: { kind: 'auto', index: 1 } };

export function shotOptions(stored: unknown): ShotOptions {
  const options = { ...SHOT_DEFAULTS, ...(typeof stored === 'object' && stored !== null ? (stored as Partial<ShotOptions>) : {}) };
  return options.sites.length > 0 ? options : { ...options, sites: SHOT_DEFAULTS.sites };
}

/** The settings without what belongs to one file: a layer of it, and which of its screens come first. */
export const portableShots = (options: ShotOptions): ShotOptions => ({ ...options, from: {}, backdrop: options.backdrop.kind === 'layer' ? SHOT_DEFAULTS.backdrop : options.backdrop });

/** The layouts to make for these screens: the ticked ones that fit, or the suggested ones. */
export function layoutsToMake(options: Pick<ShotOptions, 'sites' | 'layouts'>, screens: ReadonlyArray<LayerInfo>): LayoutId[] {
  const usable = layoutsFor(screens, options.sites).map((l) => l.id);
  const ticked = usable.filter((id) => options.layouts.indexOf(id) !== -1);
  return ticked.length > 0 ? ticked : suggested(screens, options.sites);
}

/** Width in px of a small copy of a screen: enough for the panel's preview on a sharp display. */
const PEEK = { phone: 380, window: 720, page: 420 };
/** A screen is never exported wider than this. Drawn larger, as in a close-up, it is enlarged a little. */
const WIDEST = 3400;

/** Small copies of screens by layer, shared by the tools that preview them. */
const peeks = new Map<string, HTMLCanvasElement>();
const peekKey = (layer: LayerInfo) => `${layer.id}:${layer.width}x${layer.height}`;

/** Copies that may be out of date. They are shown until a new one is there. */
const aged = new Set<string>();

/** The person went to the canvas, where any screen can change. */
export const agePeeks = (): void => peeks.forEach((_, key) => aged.add(key));

/** Copies on their way, so two lists that share a screen ask for it once. */
const coming = new Map<string, Promise<void>>();

async function loadPeek(layer: LayerInfo): Promise<void> {
  const key = peekKey(layer);
  aged.delete(key);
  try {
    const { bytes } = await client.call('layers.picture', { id: layer.id, width: PEEK[kindOf(layer)] });
    peeks.set(key, await decode(asBytes(bytes)));
  } catch (_err) {
    // The preview shows a grey screen instead. The export says what is wrong with it.
  }
}

export interface PeekOptions {
  /** Called whenever one more is ready. */
  each?: () => void;
  /** Return false when nobody waits for them any more: the rest of the list is not asked for. */
  wanted?: () => boolean;
  /** Reads every screen again. An export must not take its colours from a screen as it was before the last edit. */
  fresh?: boolean;
}

/** Small copies of screens, kept until the panel closes. */
export async function loadPeeks(layers: ReadonlyArray<LayerInfo>, options: PeekOptions = {}): Promise<Pictures> {
  const { each, wanted, fresh } = options;
  const queue = layers.filter((layer) => fresh || aged.has(peekKey(layer)) || !peeks.has(peekKey(layer)));
  const next = async (): Promise<void> => {
    for (let layer = queue.shift(); layer; layer = queue.shift()) {
      if (wanted && !wanted()) return;
      const key = peekKey(layer);
      // A copy on its way that was marked as old meanwhile shows the screen as it was before.
      let load = fresh || aged.has(key) ? undefined : coming.get(key);
      if (!load) {
        load = loadPeek(layer).finally(() => coming.delete(key));
        coming.set(key, load);
      }
      await load;
      if (each) each();
    }
  };
  // Figma draws one while the panel reads another.
  await Promise.all([next(), next(), next()]);
  return readyPeeks(layers);
}

/** The small copies that are ready now. */
export function readyPeeks(layers: ReadonlyArray<LayerInfo>): Pictures {
  const out: Pictures = new Map();
  for (const layer of layers) {
    const picture = peeks.get(peekKey(layer));
    if (picture) out.set(layer.id, picture);
  }
  return out;
}

export async function loadBackdrop(backdrop: Backdrop, width: number): Promise<HTMLCanvasElement | null> {
  if (backdrop.kind !== 'layer') return null;
  return decode(asBytes((await client.call('layers.picture', { id: backdrop.id, width })).bytes));
}

/** Where a tall picture is cut, from a narrow copy of it. */
function cutsOf(shot: Shot, pictures: Pictures, look: Look, behind: Behind, most: number): number[] {
  if (shot.height <= most) return [];
  const width = 160;
  const canvas = newCanvas(width, (width * shot.height) / shot.width);
  drawShot(context(canvas), shot, pictures, look, behind, width / shot.width);
  return cutRows(shot.height, most, rowActivity(pixelsOf(canvas).data, canvas.width, canvas.height));
}

export async function runShots(input: JobInput<ShotOptions>): Promise<JobResult> {
  const { steps, options } = input;
  const look: Look = { frame: options.frame, shadow: options.shadow };
  const failed: string[] = [];
  const notes: string[] = [];
  const files: JobResult['files'] = [];
  const shots = planShots(input.layers, { ...options, layouts: layoutsToMake(options, input.layers) });
  const none = (): JobResult => ({ files: [], expected: shots.length, made: 0, failed, notes });
  if (shots.length === 0) return none();
  steps.start(shots.length, 'Looking at the screens');

  const colors = colorsOf(await loadPeeks(input.layers, { fresh: true, wanted: () => !steps.stopped() }));
  let layer: HTMLCanvasElement | null = null;
  try {
    layer = await loadBackdrop(options.backdrop, 2400);
  } catch (err) {
    notes.push(`The backdrop "${options.backdrop.kind === 'layer' ? options.backdrop.name : ''}" could not be used, so a colour is. ${(err as Error).message}`);
  }

  // Each screen is exported once, at the largest size it is drawn, and let go after the last picture that shows it.
  const full: Pictures = new Map();
  const broken = new Set<string>();
  const jpgs: string[] = [];
  /** Screens Figma could not export as large as they are shown. */
  const soft: string[] = [];
  let made = 0;
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    if (steps.stopped()) return none();
    steps.step(i, `${shot.site.label}, ${shot.cover ? 'cover' : shot.layout.label.toLowerCase()}`);
    try {
      for (const screen of shot.screens) {
        if (full.has(screen.id)) continue;
        if (broken.has(screen.id)) throw new Error(`"${screen.name}" could not be exported.`);
        const width = Math.min(WIDEST, Math.ceil(widestUse(shots, screen.id, options.frame)));
        try {
          const picture = await client.call('layers.picture', { id: screen.id, width });
          if (picture.width < width * 0.95) soft.push(screen.name);
          full.set(screen.id, await decode(asBytes(picture.bytes)));
        } catch (err) {
          broken.add(screen.id);
          throw err;
        }
        if (steps.stopped()) return none();
      }
      const behind = behindShot(options.backdrop, colors, shot, full, layer);
      const most = shot.site.tall ? Math.floor(shot.site.tall / shot.width) : Infinity;
      const cuts = cutsOf(shot, full, look, behind, most);
      const edges = [0, ...cuts, shot.height];
      for (let part = 0; part + 1 < edges.length; part++) {
        await nextFrame();
        const canvas = newCanvas(shot.width, edges[part + 1] - edges[part]);
        drawShot(context(canvas), shot, full, look, behind, 1, edges[part]);
        const { bytes, kind } = await encodeUnder(canvas, { limit: shot.site.bytes });
        if (kind === 'jpg') jpgs.push(`${shot.site.bytes / 1000000} MB`);
        files.push({ name: `${shot.path}${cuts.length > 0 ? `-${part + 1}` : ''}.${kind}`, data: bytes });
      }
      if (cuts.length > 0) notes.push(`"${shot.screens[0].name}" is cut in ${edges.length - 1} pieces that join without a gap.`);
      made++;
    } catch (err) {
      failed.push(`${shot.path.split('/').pop()}: ${(err as Error).message}`);
    }
    for (const id of Array.from(full.keys())) if (!shots.slice(i + 1).some((later) => later.screens.some((s) => s.id === id))) full.delete(id);
  }
  if (jpgs.length > 0) notes.push(`${jpgs.length === 1 ? 'One picture is a JPG' : `${jpgs.length} pictures are JPGs`}, because as PNG ${jpgs.length === 1 ? 'it' : 'they'} would pass the site's limit of ${jpgs[0]}.`);
  if (soft.length > 0) notes.push(`${nameList(soft.map((name) => `"${name}"`))} ${soft.length === 1 ? 'is' : 'are'} too long for Figma to export at this size, so ${soft.length === 1 ? 'it is' : 'they are'} a little soft. Splitting ${soft.length === 1 ? 'it' : 'them'} over two frames keeps the text sharp.`);
  return made === 0 ? none() : { files, expected: shots.length, made, failed, notes };
}

/** "Dribbble, Behance" */
export const siteNames = (options: ShotOptions): string => options.sites.map((id) => siteOf(id).label).join(', ');
