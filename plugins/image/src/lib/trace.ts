// Turns pixels into SVG paths with imagetracerjs. The work is cut into steps (one per colour) so a caller
// can let the panel redraw in between; traceRaster runs them all in one go.
import tracer, { type IndexedImage, type TracedPath, type TracerOptions } from 'imagetracerjs';
import { centreLines, linePath, type CentreLine } from './centre';
import { createFilter, createPass } from './filters';
import { buildPalette, hardenAlpha, type PaletteColor } from './palette';
import { runPass } from './pass';
import { hexToBytes, luma, type Raster } from './raster';
import { mergeSpecks } from './regions';
import { countPaths, countPoints, finishSvg, lineSvg } from './svg';

export type Tone = 'colour' | 'grey' | 'mono';

export interface TraceSettings {
  /** Full colour, shades of grey, or black and white split at the threshold. */
  tone: Tone;
  /** 0 to 255. Black and white only: anything darker becomes black. */
  threshold: number;
  /** Find the threshold from each picture instead. Black and white only. */
  auto: boolean;
  /** Lift shadows and stains off the paper before the split, so a photographed page works. Black and white only. */
  evenPaper: boolean;
  /** Visible colours, 2 to 32. A transparent background does not count. */
  colours: number;
  /** 0 to 100. Higher keeps smaller shapes. */
  detail: number;
  /** 0 to 100. Higher lets lines and curves stray further from the pixels. */
  smoothing: number;
  /** Blur radius before tracing, 0 to 5 px. */
  blur: number;
  /** Stroke each shape in its own colour so no hairline shows between neighbours. */
  closeGaps: boolean;
  /** Leave out the colour that fills most of the image's edge. */
  dropBackground: boolean;
  /** Follow the pixels exactly, with square corners. For pixel art. */
  pixel: boolean;
  /** Draw outlines instead of filled shapes. */
  outline: boolean;
  /** Draw one line along the middle of every stroke. Black and white only. */
  centre: boolean;
  /** Width of those lines, 1 to 24 px, or 0 to give each the width it was drawn with. */
  line: number;
  /** Fill every shape in under the ones on top of it, instead of cutting it out around them. */
  stacked: boolean;
  /** Leave out white and near-white. */
  dropWhite: boolean;
}

/** One colour of a trace, and what it is drawn in. */
export interface TraceSwatch {
  /** "#RRGGBB", as found in the picture. */
  found: string;
  /** "#RRGGBB", or '' when it is left out. */
  as: string;
}

export const DEFAULT_TRACE: TraceSettings = { tone: 'colour', threshold: 128, auto: false, evenPaper: false, colours: 8, detail: 45, smoothing: 35, blur: 2, closeGaps: true, dropBackground: false, pixel: false, outline: false, centre: false, line: 0, stacked: false, dropWhite: false };

/** Images are shrunk to this long side before tracing. */
export const TRACE_MAX_SIDE = 1024;
/** Images smaller than this are enlarged first, or a small icon's circles come out as polygons. */
export const TRACE_MIN_SIDE = 384;
/** Square pixels only read as pixels when there are not too many of them. */
export const PIXEL_MAX_SIDE = 160;
/** Above this many paths Figma gets slow, so the panel asks before inserting. */
export const PATH_WARNING = 3000;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Shapes with an outline shorter than this many pixels are left out. */
export function pathOmit(detail: number): number {
  const t = (100 - clamp(detail, 0, 100)) / 100;
  return Math.round(t * t * 64);
}

/** How far a fitted line or curve may sit from the pixel outline, as a squared distance in pixels: that is what the tracer compares. */
export function fitTolerance(smoothing: number): number {
  const t = clamp(smoothing, 0, 100) / 100;
  return round2(0.1 + t * t * 9.9);
}

export type FullTracerOptions = TracerOptions & { ltres: number; qtres: number; pathomit: number; strokewidth: number };

/**
 * imagetracerjs options for these settings. `scale` is the size of the traced copy relative to the working image
 * (below 1 for the quick preview), so that pixel thresholds mean the same thing at both sizes.
 */
export function tracerOptions(settings: TraceSettings, scale = 1): FullTracerOptions {
  const s = clamp(scale, 0.01, 1);
  const tolerance = Math.max(0.05, round2(fitTolerance(settings.smoothing) * s * s));
  const blur = clamp(Math.round(settings.blur * s), 0, 5);
  return {
    ltres: tolerance,
    qtres: tolerance,
    pathomit: Math.round(pathOmit(settings.detail) * s),
    rightangleenhance: true,
    colorsampling: 0,
    numberofcolors: clamp(Math.round(settings.colours), 2, 64),
    mincolorratio: 0,
    // The palette is settled before the tracer sees it, so one pass that only assigns pixels is enough.
    colorquantcycles: 1,
    layering: 0,
    strokewidth: settings.outline ? Math.max(0.5, round2(2 * s)) : settings.closeGaps && !settings.stacked ? Math.max(0.2, round2(s)) : 0,
    linefilter: false,
    scale: 1,
    roundcoords: -1,
    viewbox: false,
    desc: false,
    blurradius: settings.blur > 0 ? Math.max(1, blur) : 0,
    blurdelta: 64,
  };
}

export interface TraceResult {
  svg: string;
  width: number;
  height: number;
  paths: number;
  points: number;
  /** Colours that ended up with at least one shape. */
  colours: number;
  /** Every colour the picture was split into. Hand them back, edited, to draw the same trace in other colours. */
  swatches: TraceSwatch[];
}

export interface TraceJob {
  /** Progress is done / total. The total is one for reading the colours plus one per colour, known exactly after the first step. */
  total: number;
  /** Can sit between whole numbers while a colour with many shapes is being worked on. */
  done: number;
  /** Do the next piece of work. Returns false once nothing is left. */
  step(): boolean;
  result(): TraceResult;
}

/** How much of the image's outer edge each colour covers, 0 to 1. */
export function edgeShares(indexed: IndexedImage, width: number, height: number): number[] {
  const counts: number[] = indexed.palette.map(() => 0);
  const tally = (x: number, y: number) => {
    const index = indexed.array[y + 1][x + 1];
    if (index >= 0) counts[index]++;
  };
  for (let x = 0; x < width; x++) {
    tally(x, 0);
    tally(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tally(0, y);
    tally(width - 1, y);
  }
  const all = Math.max(1, counts.reduce((a, b) => a + b, 0));
  return counts.map((n) => n / all);
}

const hexOf = (c: PaletteColor) => `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const isWhite = (c: PaletteColor) => Math.min(c.r, c.g, c.b) >= 224 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) <= 20;

const BLACK: PaletteColor = { r: 0, g: 0, b: 0, a: 255 };
const WHITE: PaletteColor = { r: 255, g: 255, b: 255, a: 255 };

/** The brightness that best splits an image into dark and light (Otsu's method), 0 to 255. See-through pixels do not count. */
export function bestThreshold(data: Uint8ClampedArray): number {
  const counts = new Float64Array(256);
  let total = 0;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const l = Math.round(luma(data[i], data[i + 1], data[i + 2]));
    counts[l]++;
    total++;
    sum += l;
  }
  let best = -1;
  let from = 128;
  let to = 128;
  let dark = 0;
  let darkSum = 0;
  for (let t = 0; t < 255; t++) {
    dark += counts[t];
    darkSum += t * counts[t];
    if (dark === 0) continue;
    if (dark === total) break;
    const gap = darkSum / dark - (sum - darkSum) / (total - dark);
    const score = dark * (total - dark) * gap * gap;
    if (score > best * (1 + 1e-9)) {
      best = score;
      from = t;
    }
    if (score >= best * (1 - 1e-9)) to = t;
  }
  // Between two flat tones every split is as good; take the middle one.
  return best < 0 ? 128 : Math.round((from + to) / 2) + 1;
}

/**
 * Divide every grey by the average around it, so paper comes out the same light grey whether it lies in light or in shadow.
 * Expects r, g and b to be equal. Solid dark shapes larger than the averaged area come out hollow, so it is for lines and writing.
 */
export function levelPaper(data: Uint8ClampedArray, width: number, height: number): void {
  const radius = Math.max(2, Math.round(Math.max(width, height) / 16));
  // Running totals of brightness and of solid pixels, one row and column larger than the picture.
  const row = width + 1;
  const sums = new Float64Array(row * (height + 1));
  const solid = new Float64Array(row * (height + 1));
  for (let y = 0; y < height; y++) {
    let sum = 0;
    let count = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] >= 128) {
        sum += data[i];
        count++;
      }
      const at = (y + 1) * row + x + 1;
      sums[at] = sums[at - row] + sum;
      solid[at] = solid[at - row] + count;
    }
  }
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius) * row;
    const bottom = Math.min(height, y + radius + 1) * row;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue;
      const left = Math.max(0, x - radius);
      const right = Math.min(width, x + radius + 1);
      const count = solid[bottom + right] - solid[bottom + left] - solid[top + right] + solid[top + left];
      const mean = (sums[bottom + right] - sums[bottom + left] - sums[top + right] + sums[top + left]) / count;
      data[i] = data[i + 1] = data[i + 2] = mean < 1 ? 0 : (data[i] / mean) * 235;
    }
  }
}

/** The threshold Auto settles on for a picture. */
export function monoThreshold(image: Raster, settings: Pick<TraceSettings, 'evenPaper'>): number {
  const { data } = hardenAlpha(image.data);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = luma(data[i], data[i + 1], data[i + 2]);
  if (settings.evenPaper) levelPaper(data, image.width, image.height);
  return bestThreshold(data);
}

/** The pixels and colours the tracer gets: hard edges, and grey or black and white when asked for. */
function prepare(image: Raster, settings: TraceSettings, options: FullTracerOptions, swatches?: ReadonlyArray<TraceSwatch>): { data: Uint8ClampedArray; palette: PaletteColor[]; clearIndex: number } {
  const hard = hardenAlpha(image.data);
  const { data } = hard;
  const split = () => {
    if (!swatches) {
      const { colors, clearIndex } = buildPalette(data, options.numberofcolors || 2);
      return { data, palette: colors, clearIndex };
    }
    const palette: PaletteColor[] = swatches.map((s) => {
      const [r, g, b] = hexToBytes(s.found);
      return { r, g, b, a: 255 };
    });
    if (hard.clear > 0) palette.push({ r: 0, g: 0, b: 0, a: 0 });
    return { data, palette, clearIndex: hard.clear > 0 ? swatches.length : -1 };
  };
  if (settings.tone === 'colour') return split();
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = luma(data[i], data[i + 1], data[i + 2]);
  if (settings.tone === 'grey') return split();
  // Blurring after the split would only make new greys, so it happens here and not in the tracer.
  const radius = options.blurradius || 0;
  options.blurradius = 0;
  if (settings.evenPaper) levelPaper(data, image.width, image.height);
  if (radius > 0) {
    const blur = createFilter('blur', 1);
    runPass(createPass(data, image.width, image.height, { ...blur, values: { radius } }));
  }
  const threshold = settings.auto ? bestThreshold(data) : settings.threshold;
  for (let i = 0; i < data.length; i += 4) {
    const clear = data[i + 3] < 128;
    data[i] = data[i + 1] = data[i + 2] = !clear && data[i] >= threshold ? 255 : 0;
    data[i + 3] = clear ? 0 : 255;
  }
  const palette = [BLACK, WHITE];
  if (hard.clear > 0) palette.push({ r: 0, g: 0, b: 0, a: 0 });
  return { data, palette, clearIndex: hard.clear > 0 ? 2 : -1 };
}

interface ScanPath {
  points: Array<{ x: number; y: number }>;
  boundingbox: number[];
  holechildren: number[];
  isholepath: boolean;
}

/** An outline exactly along the pixel edges, with one straight line per side. */
export function squarePath(path: ScanPath): TracedPath {
  const { points } = path;
  const corners = points.filter((p, i) => {
    const before = points[(i + points.length - 1) % points.length];
    const after = points[(i + 1) % points.length];
    return !((before.x === p.x && p.x === after.x) || (before.y === p.y && p.y === after.y));
  });
  const segments = corners.map((p, i) => {
    const next = corners[(i + 1) % corners.length];
    return { type: 'L' as const, x1: p.x, y1: p.y, x2: next.x, y2: next.y };
  });
  return { segments, boundingbox: path.boundingbox, holechildren: path.holechildren, isholepath: path.isholepath };
}

/** How many outlines are fitted with lines and curves in one step. */
const FIT_SLICE = 150;

/** How many pixels each colour covers. */
function areas(indexed: IndexedImage): number[] {
  const counts: number[] = indexed.palette.map(() => 0);
  for (const row of indexed.array) for (const index of row) if (index >= 0) counts[index]++;
  return counts;
}

/** The picture with every pixel that lies on or above layer `rank` given that layer's colour, so it runs on under the rest. */
function fillUnder(indexed: IndexedImage, ranks: number[], colour: number): IndexedImage {
  const from = ranks[colour];
  return { palette: indexed.palette, array: indexed.array.map((row) => row.map((index) => (index >= 0 && ranks[index] >= from ? colour : -1))) };
}

/**
 * `swatches` are the colours of an earlier trace, for the same split into colours with some of them changed or left out.
 * Without them the colours are found in the picture.
 */
export function createTraceJob(image: Raster, settings: TraceSettings, scale = 1, swatches?: ReadonlyArray<TraceSwatch>): TraceJob {
  const options = tracerOptions(settings, scale);
  const layers: TracedPath[][] = [];
  const centred = settings.centre && settings.tone === 'mono';
  let lines: CentreLine[] | null = null;
  /** The colours in the order they are drawn, first at the bottom. */
  let order: number[] = [];
  /** Each colour's place in that order, or -1 when it is left out. */
  let ranks: number[] = [];
  let inks: PaletteColor[] = [];
  let clearIndex = -1;
  let indexed: IndexedImage | null = null;
  let skip: boolean[] = [];
  let turn = 0;
  // The current colour's outlines, found but not yet fitted, and the ones fitted so far.
  let outlines: unknown[] | null = null;
  let fitted: TracedPath[] = [];

  const job: TraceJob = {
    total: (settings.tone === 'mono' ? 2 : clamp(Math.round(settings.colours), 2, 64)) + 1,
    done: 0,
    step() {
      if (!indexed) {
        const ready = prepare(image, settings, options, settings.tone === 'mono' ? undefined : swatches);
        clearIndex = ready.clearIndex;
        options.pal = ready.palette;
        indexed = tracer.colorquantization({ width: image.width, height: image.height, data: ready.data }, options);
        mergeSpecks(indexed, options.pathomit);
        skip = indexed.palette.map((_c, i) => i === ready.clearIndex);
        inks = indexed.palette.slice();
        if ((settings.dropBackground || centred) && indexed.palette.length > 0) {
          // In black and white the paper is white. Only a picture framed in black from edge to edge is white on black.
          const edge = edgeShares(indexed, image.width, image.height);
          const drop = settings.tone === 'mono' ? (edge[0] > 0.9 ? 0 : 1) : edge.indexOf(Math.max(...edge));
          skip[drop] = true;
        }
        if (settings.dropWhite && !centred) indexed.palette.forEach((c, i) => (skip[i] = skip[i] || (c.a > 0 && isWhite(c))));
        if (swatches) {
          swatches.forEach((s, i) => {
            if (i === clearIndex || i >= inks.length) return;
            skip[i] = s.as === '';
            const [r, g, b] = hexToBytes(s.as || s.found);
            inks[i] = { r, g, b, a: 255 };
          });
        }
        order = indexed.palette.map((_c, i) => i);
        if (settings.stacked) {
          const size = areas(indexed);
          order.sort((a, b) => size[b] - size[a] || a - b);
        }
        ranks = [];
        order.forEach((c, i) => (ranks[c] = skip[c] ? -1 : i));
        job.total = indexed.palette.length + 1;
        job.done = 1;
        return indexed.palette.length > 0;
      }
      if (centred) {
        if (lines) return false;
        const ink = skip.indexOf(false);
        const mask = new Uint8Array(image.width * image.height);
        if (ink >= 0) for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) if (indexed.array[y + 1][x + 1] === ink) mask[y * image.width + x] = 1;
        lines = centreLines(mask, image.width, image.height, { shortest: Math.max(2, options.pathomit / 2), tolerance: Math.sqrt(options.ltres) });
        job.done = job.total;
        return false;
      }
      if (turn >= order.length) return false;
      const colour = order[turn];
      if (skip[colour]) {
        layers.push([]);
      } else if (!outlines) {
        // First half of a colour: find its outlines.
        const found = tracer.pathscan(tracer.layeringstep(settings.stacked ? fillUnder(indexed, ranks, colour) : indexed, colour), options.pathomit);
        outlines = settings.pixel ? found : tracer.internodes(found, options);
        fitted = [];
        job.done = 1 + turn + 0.4;
        return true;
      } else {
        // Second half: fit lines and curves to the outlines, a slice at a time. Each outline is fitted on its own,
        // and holes point at their parent by position, so slicing gives the same list as one call.
        const slice = outlines.slice(fitted.length, fitted.length + FIT_SLICE);
        const part = settings.pixel ? (slice as ScanPath[]).map(squarePath) : tracer.batchtracepaths(slice, options.ltres, options.qtres);
        for (const path of part) fitted.push(path);
        if (fitted.length < outlines.length) {
          job.done = 1 + turn + 0.4 + (0.6 * fitted.length) / outlines.length;
          return true;
        }
        layers.push(fitted);
        outlines = null;
      }
      turn++;
      job.done = 1 + turn;
      return turn < order.length;
    },
    result() {
      while (job.step()) {
        // finish whatever is left
      }
      const size = { width: image.width, height: image.height };
      const found = (indexed ? indexed.palette : [])
        .map((c, i) => ({ found: swatches && swatches[i] && settings.tone !== 'mono' ? swatches[i].found : hexOf(c), as: skip[i] ? '' : hexOf(inks[i]) }))
        .filter((_s, i) => i !== clearIndex);
      let svg: string;
      let used: number;
      if (centred) {
        const ink = skip.indexOf(false);
        const list = lines || [];
        svg = lineSvg(list.map((l) => ({ d: linePath(l), width: settings.line > 0 ? settings.line * scale : l.width })), { ...size, colour: ink < 0 ? '#000000' : hexOf(inks[ink]) });
        used = list.length > 0 ? 1 : 0;
      } else {
        const raw = tracer.getsvgstring({ layers, palette: order.map((i) => inks[i]), ...size }, options);
        svg = finishSvg(raw, { ...size, stroke: (settings.closeGaps && !settings.stacked) || settings.outline, outline: settings.outline });
        used = layers.filter((layer) => layer.length > 0).length;
      }
      return { svg, ...size, paths: countPaths(svg), points: countPoints(svg), colours: used, swatches: found };
    },
  };
  return job;
}

/** Trace in one go. Fine for small images and tests; use createTraceJob to keep a panel responsive. */
export function traceRaster(image: Raster, settings: TraceSettings, scale = 1, swatches?: ReadonlyArray<TraceSwatch>): TraceResult {
  return createTraceJob(image, settings, scale, swatches).result();
}

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanTraceSettings(value: unknown): TraceSettings {
  const base = DEFAULT_TRACE;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<TraceSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(clamp(raw, lo, hi)) : fallback);
  return {
    tone: v.tone === 'grey' || v.tone === 'mono' ? v.tone : 'colour',
    threshold: n(v.threshold, 1, 255, base.threshold),
    auto: v.auto === true,
    evenPaper: v.evenPaper === true,
    colours: n(v.colours, 2, 32, base.colours),
    detail: n(v.detail, 0, 100, base.detail),
    smoothing: n(v.smoothing, 0, 100, base.smoothing),
    blur: n(v.blur, 0, 5, base.blur),
    closeGaps: typeof v.closeGaps === 'boolean' ? v.closeGaps : base.closeGaps,
    dropBackground: typeof v.dropBackground === 'boolean' ? v.dropBackground : base.dropBackground,
    pixel: v.pixel === true,
    outline: v.outline === true && v.centre !== true,
    centre: v.centre === true,
    line: n(v.line, 0, 24, base.line),
    stacked: v.stacked === true,
    dropWhite: v.dropWhite === true,
  };
}
