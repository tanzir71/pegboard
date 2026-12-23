import { describe, expect, it } from 'vitest';
import type { Raster } from './raster';
import tracer from 'imagetracerjs';
import { countPaths, fillColours } from './svg';
import { DEFAULT_TRACE, bestThreshold, cleanTraceSettings, createTraceJob, fitTolerance, levelPaper, monoThreshold, pathOmit, traceRaster, tracerOptions, type TraceSettings } from './trace';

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
const POSTER: TraceSettings = { ...DEFAULT_TRACE, colours: 8, detail: 70, smoothing: 30, blur: 1, closeGaps: true, dropBackground: false };
const LOGO: TraceSettings = { ...DEFAULT_TRACE, colours: 2, detail: 60, smoothing: 30, blur: 0, closeGaps: false, dropBackground: true };
const settings = (o: Partial<TraceSettings>): TraceSettings => ({ ...LOGO, ...o });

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
    const full = tracerOptions(POSTER);
    expect(full).toMatchObject({ numberofcolors: 8, pathomit: 6, ltres: 0.99, qtres: 0.99, blurradius: 1, strokewidth: 1, colorquantcycles: 1 });
    const small = tracerOptions(POSTER, 0.25);
    expect(small.pathomit).toBe(2);
    // The tracer compares squared distances, so a quarter of the size is a sixteenth of the tolerance.
    expect(small.ltres).toBe(0.06);
    expect(small.strokewidth).toBe(0.25);
    expect(tracerOptions(LOGO).strokewidth).toBe(0);
    expect(tracerOptions(LOGO).blurradius).toBe(0);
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

describe('tones, pixels and outlines', () => {
  const GREY = [120, 120, 120, 255];
  /** Each fill as [r, g, b]. */
  const fills = (svg: string) => fillColours(svg).map((c) => c.match(/\d+/g)!.map(Number));
  it('splits at the threshold in black and white, and drops the white', () => {
    const image = square(32, 8, WHITE, GREY);
    const dark = traceRaster(image, settings({ tone: 'mono', threshold: 128 }));
    expect(dark.paths).toBe(1);
    expect(fills(dark.svg)).toEqual([[0, 0, 0]]);
    // Below the grey, everything is paper.
    expect(traceRaster(image, settings({ tone: 'mono', threshold: 100 })).paths).toBe(0);
  });
  it('finds the split itself when asked to, for each picture', () => {
    // Pale lines on white, which a fixed middle threshold would lose.
    const pale: number[] = [190, 190, 190, 255];
    const image = square(32, 8, WHITE, pale);
    expect(traceRaster(image, settings({ tone: 'mono', threshold: 128 })).paths).toBe(0);
    expect(traceRaster(image, settings({ tone: 'mono', threshold: 128, auto: true })).paths).toBe(1);
    expect(monoThreshold(image, { evenPaper: false })).toBeGreaterThan(190);
  });
  it('reads writing on a page that lies half in shadow', () => {
    const size = 160;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Light falls off to the right; six strokes run down the page, each at half the brightness of its paper.
        const paper = 235 - (x / size) * 150;
        const stroke = y > 20 && y < 140 && x % 26 >= 11 && x % 26 < 14 && x < 156;
        const v = stroke ? paper * 0.5 : paper;
        data.set([v, v, v, 255], (y * size + x) * 4);
      }
    }
    const page = { data, width: size, height: size };
    const writing = settings({ tone: 'mono', threshold: 170, dropBackground: true, detail: 60 });
    const flat = traceRaster(page, { ...writing, evenPaper: true });
    expect(flat.paths).toBe(6);
    expect(traceRaster(page, writing).paths).not.toBe(6);
  });
  it('levels paper to one light grey and leaves see-through pixels out of it', () => {
    const data = new Uint8ClampedArray(40 * 40 * 4);
    for (let i = 0; i < 1600; i++) data.set(i % 40 < 20 ? [90, 90, 90, 255] : [0, 0, 0, 0], i * 4);
    levelPaper(data, 40, 40);
    for (let i = 0; i < 1600; i++) expect(data[i * 4]).toBe(i % 40 < 20 ? 235 : 0);
  });
  it('keeps the white of a mark on black', () => {
    const result = traceRaster(square(32, 8, BLACK, WHITE), settings({ tone: 'mono' }));
    expect(fills(result.svg)).toEqual([[255, 255, 255]]);
  });
  it('turns colours into greys', () => {
    const result = traceRaster(square(32, 8, WHITE, RED), settings({ tone: 'grey' }));
    expect(result.paths).toBeGreaterThan(0);
    for (const [r, g, b] of fills(result.svg)) expect([g, b]).toEqual([r, r]);
  });
  it('follows pixel edges exactly when asked to', () => {
    const { svg, points } = traceRaster(square(16, 4, WHITE, BLACK), settings({ pixel: true, detail: 100 }));
    const d = / d="([^"]+)"/.exec(svg)![1];
    const numbers = d.match(/-?[\d.]+/g)!.map(Number);
    expect(Math.min(...numbers)).toBe(4);
    expect(Math.max(...numbers)).toBe(12);
    expect(numbers.every(Number.isInteger)).toBe(true);
    expect(d).not.toMatch(/[QC]/);
    expect(points).toBeLessThanOrEqual(5);
  });
  it('draws outlines with no fill', () => {
    const { svg } = traceRaster(square(32, 8, WHITE, BLACK), settings({ outline: true }));
    expect(svg).toContain('fill="none"');
    expect(svg).toMatch(/ stroke="[^n"][^"]*"/);
  });
  it('fills a speck with what surrounds it instead of leaving a hole', () => {
    const image = square(32, 8, WHITE, BLACK);
    image.data.set(WHITE, (16 * 32 + 16) * 4); // one white pixel inside the black square
    expect(traceRaster(image, settings({ detail: 60 })).svg).toBe(traceRaster(square(32, 8, WHITE, BLACK), settings({ detail: 60 })).svg);
  });
  it('finds the split between two tones', () => {
    const at = bestThreshold(square(32, 8, WHITE, GREY).data);
    expect(at).toBeGreaterThan(120);
    expect(at).toBeLessThanOrEqual(255);
    expect(bestThreshold(square(8, 2, CLEAR, CLEAR).data)).toBe(128);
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
  it('falls back to the defaults', () => {
    expect(cleanTraceSettings(undefined)).toEqual(DEFAULT_TRACE);
    expect(cleanTraceSettings('logo')).toEqual(DEFAULT_TRACE);
  });
  it('keeps good values and holds the rest in range', () => {
    expect(cleanTraceSettings(LOGO)).toEqual(LOGO);
    expect(cleanTraceSettings({ colours: 400, detail: -3, smoothing: 'x', blur: 2.4, closeGaps: 'yes', dropBackground: true })).toEqual({
      ...DEFAULT_TRACE,
      colours: 32,
      detail: 0,
      smoothing: 35,
      blur: 2,
      closeGaps: true,
      dropBackground: true,
    });
  });
});

describe('layers, white and centre lines', () => {
  const nested = square(48, 10, WHITE, RED);
  for (let y = 18; y < 30; y++) for (let x = 18; x < 30; x++) nested.data.set(BLACK, (y * 48 + x) * 4);
  const base = settings({ dropBackground: false, colours: 3, closeGaps: false });
  /** How many shapes have a hole in them. */
  const holes = (svg: string) => (svg.match(/<path [^>]*>/g) || []).filter((p) => (p.match(/M /g) || []).length > 1).length;

  it('cut shapes out around each other, or fill them in under the ones on top', () => {
    const cut = traceRaster(nested, base);
    const stacked = traceRaster(nested, { ...base, stacked: true });
    expect([cut.paths, stacked.paths]).toEqual([3, 3]);
    expect(holes(cut.svg)).toBe(2);
    expect(holes(stacked.svg)).toBe(0);
    // The largest colour lies at the bottom.
    expect(fillColours(stacked.svg)).toEqual(['rgb(255,255,255)', 'rgb(255,0,0)', 'rgb(0,0,0)']);
    expect(stacked.svg).not.toContain('stroke');
  });
  it('leave out white, and a hole where white was', () => {
    const result = traceRaster(nested, { ...base, stacked: true, dropWhite: true });
    expect(fillColours(result.svg)).toEqual(['rgb(255,0,0)', 'rgb(0,0,0)']);
    expect(result.swatches.filter((s) => s.as === '').map((s) => s.found)).toEqual(['#FFFFFF']);
  });
  it('draw the same shapes in other colours, or without one', () => {
    const first = traceRaster(nested, base);
    expect(first.swatches.map((s) => s.found).sort()).toEqual(['#000000', '#FF0000', '#FFFFFF']);
    const edited = first.swatches.map((s) => (s.found === '#FF0000' ? { ...s, as: '#0A7F5A' } : s.found === '#000000' ? { ...s, as: '' } : s));
    const second = traceRaster(nested, base, 1, edited);
    expect(fillColours(second.svg).sort()).toEqual(['rgb(10,127,90)', 'rgb(255,255,255)']);
    expect(second.swatches).toEqual(edited);
    const shape = (svg: string, colour: string) => (svg.match(new RegExp(`fill="${colour.replace(/[()]/g, '.')}"[^>]* d="([^"]*)"`)) || [])[1];
    expect(shape(second.svg, 'rgb(10,127,90)')).toBe(shape(first.svg, 'rgb(255,0,0)'));
    // Handing the colours back unchanged changes nothing.
    expect(traceRaster(nested, base, 1, first.swatches).svg).toBe(first.svg);
  });
  it('draw one stroke down the middle of a line', () => {
    const page = square(60, 0, BLACK, WHITE);
    for (let y = 27; y < 33; y++) for (let x = 8; x < 52; x++) page.data.set(BLACK, (y * 60 + x) * 4);
    const drawn = traceRaster(page, settings({ tone: 'mono', auto: true, centre: true }));
    expect(drawn.paths).toBe(1);
    expect(drawn.svg).toMatch(/fill="none" stroke="#000000" stroke-width="[4-7][.\d]*" stroke-linecap="round"/);
    const even = traceRaster(page, settings({ tone: 'mono', auto: true, centre: true, line: 2 }));
    expect(even.svg).toContain('stroke-width="2"');
    // White on black is drawn in white.
    for (let i = 0; i < page.data.length; i += 4) for (let c = 0; c < 3; c++) page.data[i + c] = 255 - page.data[i + c];
    expect(traceRaster(page, settings({ tone: 'mono', auto: true, centre: true })).svg).toContain('stroke="#FFFFFF"');
  });
});
