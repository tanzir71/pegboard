// Many frames into one file: PDF, PowerPoint, animated GIF or one long picture.
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../../client';
import { boardOf, type BoardLayout } from '../../lib/board';
import { startGif } from '../../lib/gif';
import { outName } from '../../lib/outname';
import { startPdf, type PageLinks, type PdfMode } from '../../lib/pdf';
import type { ShrinkRequest } from '../../lib/pdfimages';
import type { Bookmark, PageLink } from '../../lib/pdfparts';
import { buildPptx, type DeckSlide } from '../../lib/pptx';
import { PLACE_LIMIT, capScale, containRect } from '../../lib/scale';
import { mm, sameSize, sheetFor, type SheetSize } from '../../lib/sheet';
import type { LayerInfo } from '../../lib/types';
import type { FrameLinks } from '../../tools/frames.main';
import { asBytes } from '../bytes';
import { context, decode, encode, newCanvas, nextFrame, onWhite, pixelsOf, redraw, solidColor } from '../canvas';
import { pathGiver, type JobInput, type JobResult, type Steps } from './job';

export type CombineKind = 'pdf' | 'pptx' | 'gif' | 'image';

export interface PdfOptions {
  mode: PdfMode;
  /** JPEG quality of pictures, 1 to 100. */
  quality: number;
  /** Pixels kept for each px of the frame. */
  density: number;
  sheet: SheetSize;
  /** Largest file in MB, 0 for no limit. */
  limit: number;
  bookmarks: boolean;
  links: boolean;
  /** The password itself is never kept: a saved export lives in a file other people open. */
  locked: boolean;
  print: boolean;
  /** Bleed in mm. */
  bleed: number;
  /** The frames are drawn with the bleed already on them. */
  bleedIncluded: boolean;
  marks: boolean;
  author: string;
}

export interface GifOptions {
  /** Seconds a frame stays. */
  seconds: number;
  loop: boolean;
  width: number;
  dither: boolean;
  background: string;
}

export interface ImageOptions {
  layout: BoardLayout;
  gap: number;
  margin: number;
  columns: number;
  size: number;
  background: string;
  format: 'png' | 'jpg' | 'webp';
  quality: number;
}

export interface CombineOptions {
  kind: CombineKind;
  /** File name pattern. Empty takes the first frame's name. */
  name: string;
  /** One file for each section, or for each page when there are no sections. */
  split: boolean;
  pdf: PdfOptions;
  /** Pictures, or editable text over a picture. */
  pptx: { mode: 'image' | 'text' };
  gif: GifOptions;
  image: ImageOptions;
}

export const COMBINE_DEFAULTS: CombineOptions = {
  kind: 'pdf',
  name: '',
  split: false,
  pdf: { mode: 'smaller', quality: 80, density: 2, sheet: 'frame', limit: 0, bookmarks: true, links: true, locked: false, print: false, bleed: 3, bleedIncluded: false, marks: true, author: '' },
  pptx: { mode: 'text' },
  gif: { seconds: 2, loop: true, width: 1200, dither: true, background: '#FFFFFF' },
  image: { layout: 'column', gap: 0, margin: 0, columns: 0, size: 1600, background: '#FFFFFF', format: 'png', quality: 90 },
};

/** Settings kept by an older version, or by hand, completed with the defaults. */
export function combineOptions(stored: unknown): CombineOptions {
  const s = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<CombineOptions>;
  const d = COMBINE_DEFAULTS;
  return { ...d, ...s, pdf: { ...d.pdf, ...s.pdf }, pptx: { ...d.pptx, ...s.pptx }, gif: { ...d.gif, ...s.gif }, image: { ...d.image, ...s.image } };
}

/** Pictures of slides are exported at twice the frame size so they stay sharp on a projector. */
const SLIDE_SCALE = 2;

const png = async (id: string, scale: number) => decode(asBytes((await client.call('frames.export', { id, format: 'PNG', scale })).bytes));

/** Runs `one` for every frame, keeps going when one fails, and reports progress. */
async function each(layers: ReadonlyArray<LayerInfo>, steps: Steps, failed: string[], one: (layer: LayerInfo, index: number) => Promise<void>): Promise<void> {
  for (let i = 0; i < layers.length; i++) {
    if (steps.stopped()) return;
    steps.step(i, layers[i].name);
    try {
      await one(layers[i], i);
    } catch (err) {
      failed.push(`${layers[i].name}: ${(err as Error).message}`);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------------------------

/** A picture out of a PDF, drawn smaller and written as a JPEG. */
async function smallerPicture(picture: ShrinkRequest, quality: number): Promise<Uint8Array | null> {
  let source: HTMLCanvasElement;
  if (picture.kind === 'jpg') {
    source = await decode(picture.bytes);
  } else {
    source = newCanvas(picture.width, picture.height);
    const data = context(source).createImageData(picture.width, picture.height);
    for (let from = 0, to = 0; to < data.data.length; from += 3, to += 4) {
      data.data[to] = picture.bytes[from];
      data.data[to + 1] = picture.bytes[from + 1];
      data.data[to + 2] = picture.bytes[from + 2];
      data.data[to + 3] = 255;
    }
    context(source).putImageData(data, 0, 0);
  }
  await nextFrame();
  return encode(redraw(source, picture.toWidth, picture.toHeight, 'white'), 'jpg', quality / 100);
}

/** JPEGs of the frame's edges mirrored outwards, `bleed` px wide, so a cut that is a little off shows no white line. */
async function mirroredEdges(frame: HTMLCanvasElement, bleed: number) {
  const { width, height } = frame;
  const all = newCanvas(width + 2 * bleed, height + 2 * bleed);
  const ctx = context(all);
  for (const [sx, dx] of [[-1, 0], [1, 0], [-1, 2 * width]] as const) {
    for (const [sy, dy] of [[-1, 0], [1, 0], [-1, 2 * height]] as const) {
      ctx.setTransform(sx, 0, 0, sy, bleed + dx, bleed + dy);
      ctx.drawImage(frame, 0, 0);
    }
  }
  const cut = (x: number, y: number, w: number, h: number) => {
    const part = newCanvas(w, h);
    context(part).drawImage(all, -x, -y);
    return encode(onWhite(part), 'jpg', 0.92);
  };
  const [top, bottom, left, right] = await Promise.all([
    cut(0, 0, all.width, bleed),
    cut(0, bleed + height, all.width, bleed),
    cut(0, bleed, bleed, height),
    cut(bleed + width, bleed, bleed, height),
  ]);
  return { top, right, bottom, left };
}

interface PageData {
  layer: LayerInfo;
  /** Figma's PDF of the frame. For flattened pages it is only read for its links. */
  pdf?: Uint8Array;
  png?: Uint8Array;
  links: FrameLinks | null;
}

/** Links between frames as links between pages. A frame that is not in the file has no page. */
function pageLinks(links: FrameLinks | null, pageOf: (id: string | null | undefined) => number | null): PageLinks | null {
  if (!links) return null;
  const hotspots: PageLink[] = [];
  for (const { url, frame, ...area } of links.hotspots) {
    const page = pageOf(frame);
    if (url !== undefined) hotspots.push({ ...area, to: { url } });
    else if (page !== null) hotspots.push({ ...area, to: { page } });
  }
  return { jumps: links.jumps.map((jump) => ({ name: jump.name, page: pageOf(jump.frame) })), hotspots };
}

interface QualityStep {
  mode: PdfMode;
  quality: number;
  density: number;
}

/** Quality steps tried one after another until the file is under its limit. No step is better than the one before. */
export function qualityLadder(o: Pick<PdfOptions, 'mode' | 'quality' | 'density' | 'limit'>): QualityStep[] {
  const steps: QualityStep[] = [{ mode: o.mode, quality: o.quality, density: o.density }];
  if (!(o.limit > 0)) return steps;
  // Untouched pages have no quality of their own to start from.
  const most = o.mode === 'vector' ? { quality: 100, density: Infinity } : o;
  for (const [quality, density] of [[80, 2], [70, 1.5], [60, 1.25], [50, 1], [40, 0.75]]) {
    const step: QualityStep = { mode: o.mode === 'flat' ? 'flat' : 'smaller', quality: Math.min(quality, most.quality), density: Math.min(density, most.density) };
    const before = steps[steps.length - 1];
    if (step.mode !== before.mode || step.quality !== before.quality || step.density !== before.density) steps.push(step);
  }
  return steps;
}

export interface FrameGroup {
  /** The section or page, or '' for frames that are in none. */
  title: string;
  layers: LayerInfo[];
}

/** Pages and sections are told apart by their place in the file, because two of them can have the same name. */
const pageKey = (l: LayerInfo) => `${l.pageAt ?? ''}|${l.page}`;
const sectionKey = (l: LayerInfo) => (l.section ? l.sectionId || `${pageKey(l)}|${l.section}` : '');

/** Frames by section when there are any, by page when they come from several, and all together otherwise. */
export function groupsOf(layers: ReadonlyArray<LayerInfo>): { by: 'section' | 'page' | ''; groups: FrameGroup[] } {
  const by = layers.some((l) => l.section) ? 'section' : new Set(layers.map(pageKey)).size > 1 ? 'page' : '';
  const byKey = new Map<string, FrameGroup>();
  for (const layer of layers) {
    const key = by === 'section' ? sectionKey(layer) : by === 'page' ? pageKey(layer) : '';
    const group = byKey.get(key);
    if (group) group.layers.push(layer);
    else byKey.set(key, { title: by === 'section' ? layer.section || '' : by === 'page' ? layer.page : '', layers: [layer] });
  }
  const groups = Array.from(byKey.values());
  // Sections called "Flows" on two pages become "Flows, Web" and "Flows, Mobile".
  const twice = (g: FrameGroup) => by === 'section' && g.title !== '' && groups.some((other) => other.title === g.title && other.layers[0].page !== g.layers[0].page);
  return { by, groups: groups.map((g) => (twice(g) ? { ...g, title: `${g.title}, ${g.layers[0].page}` } : g)) };
}

/** An outline of the frame names, one level deeper where neighbours share a section or page. */
export function bookmarksFor(layers: ReadonlyArray<LayerInfo>): Bookmark[] {
  const home = new Map<string, FrameGroup>();
  for (const group of groupsOf(layers).groups) for (const layer of group.layers) home.set(layer.id, group);
  const out: Array<{ title: string; page: number; children: Bookmark[] }> = [];
  let open: FrameGroup | undefined;
  layers.forEach((layer, page) => {
    const group = home.get(layer.id);
    const mark = { title: layer.name, page, children: [] };
    if (!group || group.title === '') out.push(mark);
    else if (group === open) out[out.length - 1].children.push(mark);
    else out.push({ title: group.title, page, children: [mark] });
    open = group;
  });
  return out;
}

async function pdfBytes(pages: ReadonlyArray<PageData>, o: PdfOptions, step: { mode: PdfMode; quality: number; density: number }, title: string, password: string, stopped: () => boolean): Promise<Uint8Array> {
  const pdf = await startPdf({ title, author: o.author });
  const bleed = mm(o.bleed);
  for (let i = 0; i < pages.length; i++) {
    if (stopped()) return new Uint8Array(0);
    const { layer } = pages[i];
    if (step.mode === 'flat') {
      await nextFrame();
      const full = await decode(pages[i].png as Uint8Array);
      const width = Math.min(full.width, layer.width * step.density);
      const jpg = await encode(redraw(full, width, (width / layer.width) * layer.height, 'white'), 'jpg', step.quality / 100);
      // One px of the frame is one point on the page, whatever resolution the picture has.
      await pdf.add({ kind: 'jpg', bytes: jpg, width: layer.width, height: layer.height, linksFrom: o.links ? pages[i].pdf : undefined });
    } else {
      await pdf.add({ kind: 'pdf', bytes: pages[i].pdf as Uint8Array });
    }
    if (o.print) {
      const picture = !o.bleedIncluded && o.bleed > 0 && pages[i].png ? await decode(pages[i].png as Uint8Array) : null;
      const edge = picture ? Math.max(1, Math.round((bleed * picture.width) / layer.width)) : 0;
      await pdf.print(i, { bleed, included: o.bleedIncluded, marks: o.marks }, picture ? await mirroredEdges(picture, edge) : undefined);
    } else {
      pdf.fit(i, sheetFor(o.sheet, layer, pages[0].layer));
    }
  }
  if (step.mode === 'smaller') await pdf.shrink(step.density, (picture) => smallerPicture(picture, step.quality), stopped);
  const index = new Map(pages.map((p, i) => [p.layer.id, i]));
  const pageOf = (id: string | null | undefined) => (id ? (index.get(id) ?? null) : null);
  return pdf.finish({
    bookmarks: o.bookmarks && pages.length > 1 ? bookmarksFor(pages.map((p) => p.layer)) : undefined,
    links: o.links ? { pages: pages.map((p) => pageLinks(p.links, pageOf)), pageOfNode: pageOf } : 'none',
    password: o.locked ? password : undefined,
  });
}

async function combinePdf(input: JobInput<CombineOptions>, name: string, password: string): Promise<JobResult> {
  const { layers, steps } = input;
  const o = input.options.pdf;
  if (o.locked && password === '') throw new Error('Type the password for this PDF first.');
  const ids = layers.map((l) => l.id);
  const failed: string[] = [];
  const pages: PageData[] = [];
  const needsPicture = o.mode === 'flat' || (o.print && !o.bleedIncluded && o.bleed > 0);
  steps.start(layers.length);
  await each(layers, steps, failed, async (layer) => {
    const page: PageData = { layer, links: null };
    if (o.mode !== 'flat' || o.links) page.pdf = asBytes((await client.call('frames.export', { id: layer.id, format: 'PDF', scale: 1 })).bytes);
    if (needsPicture) page.png = asBytes((await client.call('frames.export', { id: layer.id, format: 'PNG', scale: o.mode === 'flat' ? o.density : 2 })).bytes);
    if (o.links) page.links = await client.call('frames.links', { id: layer.id, ids });
    pages.push(page);
  });
  if (steps.stopped() || pages.length === 0) return { files: [], expected: layers.length, made: 0, failed, notes: [] };
  const notes: string[] = [];
  const max = o.limit * 1000000;
  let bytes = new Uint8Array(0);
  const ladder = qualityLadder(o);
  for (let i = 0; i < ladder.length; i++) {
    steps.step(layers.length - 1, i === 0 ? 'Joining the pages' : 'Making it smaller');
    bytes = (await pdfBytes(pages, o, ladder[i], name, password, steps.stopped)) as Uint8Array<ArrayBuffer>;
    if (steps.stopped()) return { files: [], expected: layers.length, made: 0, failed, notes };
    if (max === 0 || bytes.length <= max) {
      if (i > 0) notes.push(`Pictures were made smaller to stay under ${o.limit} MB.`);
      break;
    }
    if (i === ladder.length - 1) notes.push(`Still ${formatBytes(bytes.length)}: over the ${o.limit} MB limit with the smallest pictures. ${o.mode === 'flat' ? 'Split the frames over two files.' : 'Flattened pages may come out smaller.'}`);
  }
  if (o.sheet === 'frame' && !o.print && pages.some((p) => !sameSize(p.layer, pages[0].layer))) notes.push('The pages have different sizes. LinkedIn wants them all the same.');
  return { files: [{ name: `${name}.pdf`, data: bytes }], expected: layers.length, made: pages.length, failed, notes };
}

// ---------------------------------------------------------------------------------------------
// PowerPoint
// ---------------------------------------------------------------------------------------------

async function combinePptx(input: JobInput<CombineOptions>, name: string): Promise<JobResult> {
  const { layers, steps, options } = input;
  const slides: DeckSlide[] = [];
  const failed: string[] = [];
  let texts = 0;
  let kept = 0;
  steps.start(layers.length);
  await each(layers, steps, failed, async (layer) => {
    const slide = await client.call('slides.export', { id: layer.id, mode: options.pptx.mode, scale: SLIDE_SCALE });
    slides.push({ name: layer.name, width: slide.frameWidth, height: slide.frameHeight, image: asBytes(slide.bytes), texts: slide.texts });
    texts += slide.texts.length;
    kept += slide.keptAsPixels;
  });
  if (steps.stopped() || slides.length === 0) return { files: [], expected: layers.length, made: 0, failed, notes: [] };
  await nextFrame();
  const notes: string[] = [];
  if (texts > 0) notes.push(`${pluralize(texts, 'text box', 'text boxes')} can be edited.`);
  if (kept > 0) notes.push(`${pluralize(kept, 'text layer')} stayed in the picture.`);
  const data = buildPptx({ title: name, author: options.pdf.author, slides });
  return { files: [{ name: `${name}.pptx`, data }], expected: layers.length, made: slides.length, failed, notes };
}

// ---------------------------------------------------------------------------------------------
// GIF and picture
// ---------------------------------------------------------------------------------------------

async function combineGif(input: JobInput<CombineOptions>, name: string): Promise<JobResult> {
  const { layers, steps } = input;
  const o = input.options.gif;
  const failed: string[] = [];
  const first = layers[0];
  const k = capScale(first.width, first.height, o.width / first.width, PLACE_LIMIT);
  const width = Math.round(first.width * k);
  const height = Math.round(first.height * k);
  const gif = startGif({ width, height, plays: o.loop ? 0 : 1, dither: o.dither });
  let made = 0;
  steps.start(layers.length);
  await each(layers, steps, failed, async (layer) => {
    const spot = containRect(layer.width, layer.height, width, height);
    const picture = await png(layer.id, spot.width / layer.width);
    const canvas = newCanvas(width, height);
    const ctx = context(canvas);
    ctx.fillStyle = solidColor(o.background);
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(picture, spot.x, spot.y, spot.width, spot.height);
    await nextFrame();
    gif.add(pixelsOf(canvas).data, o.seconds * 1000);
    made++;
  });
  if (steps.stopped() || made === 0) return { files: [], expected: layers.length, made: 0, failed, notes: [] };
  return { files: [{ name: `${name}.gif`, data: gif.finish() }], expected: layers.length, made, failed, notes: [] };
}

async function combineImage(input: JobInput<CombineOptions>, name: string): Promise<JobResult> {
  const { layers, steps } = input;
  const o = input.options.image;
  const failed: string[] = [];
  const board = boardOf(layers, o);
  const canvas = newCanvas(board.width, board.height);
  const ctx = context(canvas);
  ctx.fillStyle = solidColor(o.background);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let made = 0;
  steps.start(layers.length);
  await each(layers, steps, failed, async (layer, i) => {
    const tile = board.tiles[i];
    ctx.drawImage(await png(layer.id, tile.width / layer.width), tile.x, tile.y, tile.width, tile.height);
    made++;
  });
  if (steps.stopped() || made === 0) return { files: [], expected: layers.length, made: 0, failed, notes: [] };
  const data = await encode(canvas, o.format, o.quality / 100);
  const notes = board.reduced ? [`Scaled down to ${board.width} \u00d7 ${board.height} px, the largest picture most apps open.`] : [];
  return { files: [{ name: `${name}.${o.format}`, data }], expected: layers.length, made, failed, notes };
}

/** Makes the one file, or one for each section. The password is only used for a locked PDF. */
export async function runCombine(input: JobInput<CombineOptions>, password = ''): Promise<JobResult> {
  const { layers, options, steps } = input;
  const { groups } = groupsOf(layers);
  if (!options.split || groups.length < 2) return runOne(input, options.name, password);
  const all: JobResult = { files: [], expected: layers.length, made: 0, failed: [], notes: [] };
  // Each file needs a name of its own, so the section's name joins a pattern that has nothing to tell them apart.
  const pattern = options.name.trim() === '' ? '{group}' : /\{(section|page|name)\}/.test(options.name) ? options.name : `${options.name} {group}`;
  const free = pathGiver();
  let before = 0;
  steps.start(layers.length);
  for (const group of groups) {
    if (steps.stopped()) return { ...all, files: [], made: 0 };
    const offset = before;
    // Every file reports its own progress from 0, and the panel shows all of them as one.
    const part: Steps = { start: () => undefined, step: (done, label) => steps.step(offset + done, label), stopped: steps.stopped };
    const one = await runOne({ ...input, layers: group.layers, steps: part }, pattern.split('{group}').join(group.title || 'Other frames'), password);
    before += group.layers.length;
    for (const file of one.files) all.files.push({ ...file, name: free(file.name) });
    all.made += one.made;
    all.failed.push(...one.failed);
    for (const note of one.notes) if (all.notes.indexOf(note) === -1) all.notes.push(note);
  }
  return all;
}

function runOne(input: JobInput<CombineOptions>, pattern: string, password: string): Promise<JobResult> {
  const { layers, options } = input;
  const first = layers[0];
  const name = outName(pattern, { name: first.name, page: first.page, section: first.section || first.page, file: input.fileName, count: layers.length, run: input.run, now: new Date() });
  if (options.kind === 'pptx') return combinePptx(input, name);
  if (options.kind === 'gif') return combineGif(input, name);
  if (options.kind === 'image') return combineImage(input, name);
  return combinePdf(input, name, password);
}
