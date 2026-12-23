import { describe, expect, it } from 'vitest';
import type { Raster } from './raster';
import tracer from 'imagetracerjs';
import { countPaths, fillColours } from './svg';
import { TRACE_PRESETS, cleanTraceSettings, createTraceJob, fitTolerance, matchPreset, pathOmit, traceRaster, tracerOptions, type TraceSettings } from './trace';

/** A size by size image of one colour with a centred square of another. */
function square(size: number, inset: number, bg: number[], fg: number[]): Raster {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = x >= inset && x < size - inset && y >= inset && y < size - inset;
      data.set(inside ? fg : bg, (y * size + x) * 4);
    }
  }
  return { data, width: size, height: size };
}

const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];
const RED = [255, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];
const settings = (o: Partial<TraceSettings>): TraceSettings => ({ ...TRACE_PRESETS.logo, ...o });

describe('settings', () => {
  it('maps detail to the shortest outline that is kept', () => {
    expect(pathOmit(100)).toBe(0);
    expect(pathOmit(50)).toBe(16);
    expect(pathOmit(0)).toBe(64);
    expect(pathOmit(500)).toBe(0);
  });
  it('maps smoothing to a fit tolerance in pixels', () => {
    expect(fitTolerance(0)).toBe(0.1);
    expect(fitTolerance(100)).toBe(10);
    expect(fitTolerance(30)).toBe(0.99);
    expect(fitTolerance(60)).toBeGreaterThan(fitTolerance(30));
  });
  it('builds tracer options, scaled down for a preview', () => {
    const full = tracerOptions(TRACE_PRESETS.poster);
    expect(full).toMatchObject({ numberofcolors: 8, pathomit: 6, ltres: 0.99, qtres: 0.99, blurradius: 1, strokewidth: 1, colorquantcycles: 1 });
    const small = tracerOptions(TRACE_PRESETS.poster, 0.25);
    expect(small.pathomit).toBe(2);
    expect(small.ltres).toBe(0.25);
    expect(small.strokewidth).toBe(0.25);
    expect(tracerOptions(TRACE_PRESETS.logo).strokewidth).toBe(0);
    expect(tracerOptions(TRACE_PRESETS.logo).blurradius).toBe(0);
  });
  it('recognises presets', () => {
    expect(matchPreset(TRACE_PRESETS.logo)).toBe('logo');
    expect(matchPreset(TRACE_PRESETS.detailed)).toBe('detailed');
    expect(matchPreset({ ...TRACE_PRESETS.poster, colours: 9 })).toBe('custom');
  });
});

describe('traceRaster', () => {
  it('traces a black square on white as one black shape when the background is left out', () => {
    const result = traceRaster(square(16, 4, WHITE, BLACK), settings({ dropBackground: true }));
    expect(result.paths).toBe(1);
    expect(result.colours).toBe(1);
    expect(fillColours(result.svg)).toEqual(['rgb(0,0,0)']);
    expect(result.points).toBeGreaterThanOrEqual(4);
    expect(result.svg).toContain('viewBox="0 0 16 16"');
    expect(result.svg).not.toContain('stroke');
  });
  it('keeps the background as a second shape when asked to', () => {
    const result = traceRaster(square(16, 4, WHITE, BLACK), settings({ dropBackground: false }));
    expect(result.paths).toBe(2);
    expect(fillColours(result.svg).sort()).toEqual(['rgb(0,0,0)', 'rgb(255,255,255)']);
  });
  it('never draws the transparent part of an image', () => {
    const result = traceRaster(square(16, 4, CLEAR, RED), settings({ dropBackground: false, closeGaps: true }));
    expect(result.paths).toBe(1);
    expect(fillColours(result.svg)).toEqual(['rgb(255,0,0)']);
    expect(result.svg).not.toContain('opacity="0"');
    expect(result.svg).toContain('stroke="rgb(255,0,0)"');
  });
  it('puts the square where it was drawn', () => {
    const result = traceRaster(square(16, 4, WHITE, BLACK), settings({ smoothing: 0 }));
    const numbers = (result.svg.match(/d="([^"]+)"/) as RegExpMatchArray)[1].match(/-?\d+(\.\d+)?/g) as string[];
    const values = numbers.map(Number);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(3.5);
    expect(Math.max(...values)).toBeLessThanOrEqual(12.5);
  });
  it('leaves out shapes smaller than the detail setting allows', () => {
    const image = square(32, 8, WHITE, BLACK);
    image.data.set(BLACK, (1 * 32 + 1) * 4); // a single stray pixel
    expect(traceRaster(image, settings({ detail: 100 })).paths).toBe(2);
    expect(traceRaster(image, settings({ detail: 60 })).paths).toBe(1);
  });
});

describe('createTraceJob', () => {
  it('reports progress that only moves forward, ends complete and matches the one-shot result', () => {
    const image = square(16, 4, WHITE, BLACK);
    const job = createTraceJob(image, settings({ dropBackground: false }));
    const seen: number[] = [];
    do seen.push(job.done);
    while (job.step());
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]);
    // One step to read the colours, then two per colour: find the outlines, fit them.
    expect(seen.length).toBe(5);
    expect(job.done).toBe(job.total);
    expect(job.total).toBe(3);
    expect(job.result().svg).toBe(traceRaster(image, settings({ dropBackground: false })).svg);
  });
  it('gives the same vectors when a colour has more shapes than fit in one step', () => {
    // A 40 by 40 board of 2 px squares: 200 black squares, more than one slice of 150.
    const size = 80;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) data.set((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 && x % 4 < 2 && y % 4 < 2 ? BLACK : WHITE, (y * size + x) * 4);
    }
    const image: Raster = { data, width: size, height: size };
    const s = settings({ detail: 100, dropBackground: true });
    const job = createTraceJob(image, s);
    let steps = 0;
    while (job.step()) steps++;
    const result = job.result();
    expect(result.paths).toBe(200);
    // Read colours, skip the white background, find the black outlines, then fit them in two slices.
    expect(steps).toBe(4);
    // The same trace done by the library in a single call, as a reference.
    const options = tracerOptions(s);
    expect(result.paths).toBe(countPaths(tracer.imagedataToSVG({ width: size, height: size, data }, { ...options, pal: [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }] })) - 1);
  });
});

describe('cleanTraceSettings', () => {
  it('falls back to the posterised preset', () => {
    expect(cleanTraceSettings(undefined)).toEqual(TRACE_PRESETS.poster);
    expect(cleanTraceSettings('logo')).toEqual(TRACE_PRESETS.poster);
  });
  it('keeps good values and holds the rest in range', () => {
    expect(cleanTraceSettings(TRACE_PRESETS.logo)).toEqual(TRACE_PRESETS.logo);
    expect(cleanTraceSettings({ colours: 400, detail: -3, smoothing: 'x', blur: 2.4, closeGaps: 'yes', dropBackground: true })).toEqual({
      colours: 32,
      detail: 0,
      smoothing: 30,
      blur: 2,
      closeGaps: true,
      dropBackground: true,
    });
  });
});
