// Turns pixels into SVG paths with imagetracerjs. The work is cut into steps (one per colour) so a caller
// can let the panel redraw in between; traceRaster runs them all in one go.
import tracer, { type IndexedImage, type TracedPath, type TracerOptions } from 'imagetracerjs';
import { buildPalette, hardenAlpha } from './palette';
import type { Raster } from './raster';
import { countPaths, countPoints, finishSvg } from './svg';

export type TracePreset = 'logo' | 'poster' | 'detailed';

export interface TraceSettings {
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
}

export const TRACE_PRESETS: Record<TracePreset, TraceSettings> = {
  logo: { colours: 2, detail: 80, smoothing: 30, blur: 0, closeGaps: false, dropBackground: true },
  poster: { colours: 8, detail: 70, smoothing: 30, blur: 1, closeGaps: true, dropBackground: false },
  detailed: { colours: 24, detail: 95, smoothing: 15, blur: 0, closeGaps: true, dropBackground: false },
};

/** Images are shrunk to this long side before tracing. */
export const TRACE_MAX_SIDE = 1024;
/** Above this many paths Figma gets slow, so the panel asks before inserting. */
export const PATH_WARNING = 3000;

export function matchPreset(settings: TraceSettings): TracePreset | 'custom' {
  const names: TracePreset[] = ['logo', 'poster', 'detailed'];
  for (const name of names) {
    const p = TRACE_PRESETS[name];
    if (p.colours === settings.colours && p.detail === settings.detail && p.smoothing === settings.smoothing && p.blur === settings.blur && p.closeGaps === settings.closeGaps && p.dropBackground === settings.dropBackground) {
      return name;
    }
  }
  return 'custom';
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Shapes with an outline shorter than this many pixels are left out. */
export function pathOmit(detail: number): number {
  const t = (100 - clamp(detail, 0, 100)) / 100;
  return Math.round(t * t * 64);
}

/** How far, in pixels, a fitted line or curve may sit from the pixel outline. */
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
  const tolerance = Math.max(0.05, round2(fitTolerance(settings.smoothing) * s));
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
    strokewidth: settings.closeGaps ? Math.max(0.2, round2(s)) : 0,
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

/** The palette index that covers most of the image's outer edge. */
export function edgeIndex(indexed: IndexedImage, width: number, height: number): number {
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
  let best = 0;
  for (let i = 1; i < counts.length; i++) if (counts[i] > counts[best]) best = i;
  return best;
}

/** How many outlines are fitted with lines and curves in one step. */
const FIT_SLICE = 150;

export function createTraceJob(image: Raster, settings: TraceSettings, scale = 1): TraceJob {
  const options = tracerOptions(settings, scale);
  const layers: TracedPath[][] = [];
  let indexed: IndexedImage | null = null;
  let skip: boolean[] = [];
  let colour = 0;
  // The current colour's outlines, found but not yet fitted, and the ones fitted so far.
  let outlines: unknown[] | null = null;
  let fitted: TracedPath[] = [];

  const job: TraceJob = {
    total: clamp(Math.round(settings.colours), 2, 64) + 1,
    done: 0,
    step() {
      if (!indexed) {
        const hard = hardenAlpha(image.data);
        const palette = buildPalette(hard.data, options.numberofcolors || 2);
        options.pal = palette.colors;
        indexed = tracer.colorquantization({ width: image.width, height: image.height, data: hard.data }, options);
        skip = indexed.palette.map((_c, i) => i === palette.clearIndex);
        if (settings.dropBackground && indexed.palette.length > 0) skip[edgeIndex(indexed, image.width, image.height)] = true;
        job.total = indexed.palette.length + 1;
        job.done = 1;
        return indexed.palette.length > 0;
      }
      if (colour >= indexed.palette.length) return false;
      if (skip[colour]) {
        layers.push([]);
      } else if (!outlines) {
        // First half of a colour: find its outlines.
        outlines = tracer.internodes(tracer.pathscan(tracer.layeringstep(indexed, colour), options.pathomit), options);
        fitted = [];
        job.done = 1 + colour + 0.4;
        return true;
      } else {
        // Second half: fit lines and curves to the outlines, a slice at a time. Each outline is fitted on its own,
        // and holes point at their parent by position, so slicing gives the same list as one call.
        const part = tracer.batchtracepaths(outlines.slice(fitted.length, fitted.length + FIT_SLICE), options.ltres, options.qtres);
        for (const path of part) fitted.push(path);
        if (fitted.length < outlines.length) {
          job.done = 1 + colour + 0.4 + (0.6 * fitted.length) / outlines.length;
          return true;
        }
        layers.push(fitted);
        outlines = null;
      }
      colour++;
      job.done = 1 + colour;
      return colour < indexed.palette.length;
    },
    result() {
      while (job.step()) {
        // finish whatever is left
      }
      const palette = indexed ? indexed.palette : [];
      const raw = tracer.getsvgstring({ layers, palette, width: image.width, height: image.height }, options);
      const svg = finishSvg(raw, { width: image.width, height: image.height, stroke: settings.closeGaps });
      return {
        svg,
        width: image.width,
        height: image.height,
        paths: countPaths(svg),
        points: countPoints(svg),
        colours: layers.filter((layer) => layer.length > 0).length,
      };
    },
  };
  return job;
}

/** Trace in one go. Fine for small images and tests; use createTraceJob to keep a panel responsive. */
export function traceRaster(image: Raster, settings: TraceSettings, scale = 1): TraceResult {
  return createTraceJob(image, settings, scale).result();
}

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanTraceSettings(value: unknown): TraceSettings {
  const base = TRACE_PRESETS.poster;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<TraceSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(clamp(raw, lo, hi)) : fallback);
  return {
    colours: n(v.colours, 2, 32, base.colours),
    detail: n(v.detail, 0, 100, base.detail),
    smoothing: n(v.smoothing, 0, 100, base.smoothing),
    blur: n(v.blur, 0, 5, base.blur),
    closeGaps: typeof v.closeGaps === 'boolean' ? v.closeGaps : base.closeGaps,
    dropBackground: typeof v.dropBackground === 'boolean' ? v.dropBackground : base.dropBackground,
  };
}
