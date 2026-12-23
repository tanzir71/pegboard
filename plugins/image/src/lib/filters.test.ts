import { describe, expect, it } from 'vitest';
import { FILTER_SPECS, GROUPS, applyFilter, applyStack, cleanStack, contrastSlope, createFilter, createPass, hueMatrix, moveFilter, numberOf, paramsOf, summarise, textOf, type Filter, type FilterKind, type ParamValue } from './filters';
import { linearToByte, byteToLinear, luma } from './raster';

/** RGBA bytes from a list of [r, g, b] or [r, g, b, a] pixels. */
const px = (list: number[][]) => Uint8ClampedArray.from(list.reduce<number[]>((all, p) => all.concat(p.length === 3 ? [...p, 255] : p), []));
const grey = (values: number[]) => px(values.map((v) => [v, v, v]));
/** The red channel of every pixel. */
const reds = (data: Uint8ClampedArray) => Array.from(data).filter((_v, i) => i % 4 === 0);
const make = (kind: FilterKind, values: Record<string, ParamValue> = {}, on = true): Filter => ({ ...createFilter(kind, 1), on, values: { ...createFilter(kind, 1).values, ...values } });
const one = (kind: FilterKind, values: Record<string, ParamValue>, pixel: number[]) => Array.from(applyFilter(px([pixel]), 1, 1, make(kind, values)));

describe('filter list', () => {
  it('offers every adjustment and effect once', () => {
    const kinds = FILTER_SPECS.map((s) => s.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    // The first ones are stored in people's files and settings: they stay, under the same names.
    const first: FilterKind[] = ['brightness', 'contrast', 'saturation', 'hue', 'exposure', 'temperature', 'greyscale', 'sepia', 'invert', 'threshold', 'posterise', 'pixelate', 'blur', 'sharpen', 'duotone', 'gradientmap', 'dither', 'halftone', 'grain', 'vignette', 'shift', 'scanlines'];
    for (const kind of first) expect(kinds).toContain(kind);
    for (const group of GROUPS) expect(FILTER_SPECS.filter((s) => s.group === group).length, group).toBeGreaterThan(4);
  });
  it('creates a filter with its defaults', () => {
    expect(createFilter('pixelate', 7)).toEqual({ id: 7, kind: 'pixelate', on: true, values: { size: 8 } });
    expect(createFilter('duotone', 1).values).toEqual({ amount: 100, dark: '#2B1C27', light: '#EBCE87' });
  });
  it('reads settings safely', () => {
    expect(numberOf(make('blur', { radius: 500 }), 'radius')).toBe(96);
    expect(numberOf(make('blur', { radius: 'x' }), 'radius')).toBe(4);
    expect(textOf(make('dither', { method: 'nope' }), 'method')).toBe('floyd');
    expect(textOf(make('duotone', { dark: 'red' }), 'dark')).toBe('#2B1C27');
    expect(textOf(make('duotone', { dark: '#102030' }), 'dark')).toBe('#102030');
  });
  it('summarises each filter in a few characters', () => {
    expect(summarise(make('brightness', { amount: 12 }))).toBe('+12');
    expect(summarise(make('contrast', { amount: -5 }))).toBe('-5');
    expect(summarise(make('hue', { degrees: 30 }))).toBe('+30°');
    expect(summarise(make('exposure', { stops: 0.5 }))).toBe('+0.5 EV');
    expect(summarise(make('invert'))).toBe('');
    expect(summarise(make('posterise'))).toBe('4 levels');
    expect(summarise(make('dither'))).toBe('2 greys');
    expect(summarise(make('dither', { tones: 'colour', levels: 3 }))).toBe('27 colours');
    expect(summarise(make('halftone'))).toBe('8 px · 45°');
  });
  it('reorders without changing the original list', () => {
    const list = [createFilter('invert', 1), createFilter('blur', 2), createFilter('sepia', 3)];
    expect(moveFilter(list, 2, -1).map((f) => f.id)).toEqual([1, 3, 2]);
    expect(moveFilter(list, 0, 1).map((f) => f.id)).toEqual([2, 1, 3]);
    expect(moveFilter(list, 0, -1)).toBe(list);
    expect(moveFilter(list, 2, 1)).toBe(list);
    expect(list.map((f) => f.id)).toEqual([1, 2, 3]);
  });
  it('cleans a stored stack', () => {
    const cleaned = cleanStack([{ id: 9, kind: 'blur', on: false, values: { radius: 99 } }, { kind: 'gone' }, null, { id: 9, kind: 'invert' }]);
    expect(cleaned).toEqual([
      { id: 1, kind: 'blur', on: false, values: { radius: 96 } },
      { id: 2, kind: 'invert', on: true, values: {} },
    ]);
    expect(cleanStack('nope')).toEqual([]);
  });
});

describe('later effects', () => {
  const ramp = grey([0, 64, 128, 191, 255]);
  it('mixes a duotone in by its amount', () => {
    const at = (amount: number) => one('duotone', { amount, dark: '#000080', light: '#FFFF00' }, [255, 255, 255]);
    expect(at(0)).toEqual([255, 255, 255, 255]);
    expect(at(100)).toEqual([255, 255, 0, 255]);
    expect(at(50)[2]).toBeGreaterThan(120);
    expect(at(50)[2]).toBeLessThan(135);
  });
  it('maps greys onto a ramp of colours, end to end', () => {
    const out = applyFilter(ramp, 5, 1, make('gradientmap', { count: 3, c1: '#000000', c2: '#FF0000', c3: '#FFFFFF' }));
    expect(Array.from(out.slice(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(out.slice(16, 19))).toEqual([255, 255, 255]);
    expect(out[8]).toBeGreaterThan(245);
    expect(out[9]).toBeLessThan(10);
  });
  it('sees colours through a lens: red light passes a red one and not a blue one', () => {
    const through = (lens: string) => one('greyscale', { amount: 100, lens }, [220, 40, 40])[0];
    expect(through('red')).toBeGreaterThan(through('none') + 40);
    expect(through('blue')).toBeLessThan(through('none'));
  });
  it('adds the same grain every time, about the same brightness', () => {
    const flat = grey(Array(4096).fill(128));
    const a = applyFilter(flat, 64, 64, make('grain', { amount: 50, size: 1 }));
    expect(Array.from(a)).toEqual(Array.from(applyFilter(flat, 64, 64, make('grain', { amount: 50, size: 1 }))));
    const r = reds(a);
    expect(Math.abs(r.reduce((s, v) => s + v, 0) / r.length - 128)).toBeLessThan(3);
    expect(new Set(r).size).toBeGreaterThan(20);
    expect(Array.from(applyFilter(flat, 64, 64, make('grain', { amount: 0 })))).toEqual(Array.from(flat));
  });
  it('darkens the corners and leaves the middle', () => {
    const out = applyFilter(grey(Array(33 * 33).fill(200)), 33, 33, make('vignette', { amount: 60, start: 40 }));
    expect(out[(16 * 33 + 16) * 4]).toBe(200);
    expect(out[0]).toBeLessThan(120);
  });
  it('pulls red and blue apart and keeps green', () => {
    const line = grey([0, 0, 0, 0, 255, 0, 0, 0, 0]);
    const out = applyFilter(line, 9, 1, make('shift', { distance: 2 }));
    const at = (c: number) => Array.from({ length: 9 }, (_v, x) => out[x * 4 + c]).indexOf(255);
    expect(at(1)).toBe(4);
    expect([at(0), at(2)].sort()).toEqual([2, 6]);
  });
  it('darkens every other band for scan lines', () => {
    const r = reds(applyFilter(grey(Array(8).fill(200)), 1, 8, make('scanlines', { amount: 50, size: 4 })));
    expect(Math.max(...r)).toBe(200);
    expect(Math.min(...r)).toBeLessThan(140);
    expect(r.slice(0, 4)).toEqual(r.slice(4));
  });
  it('shows only the settings that are in use', () => {
    const keys = (f: Filter) => paramsOf(f).map((p) => p.key);
    expect(keys(make('gradientmap', { count: 3 }))).not.toContain('c4');
    expect(keys(make('gradientmap', { count: 5 }))).toContain('c5');
    expect(keys(make('halftone', { inks: 'cmyk' }))).not.toContain('ink');
  });
});

describe('adjustments', () => {
  it('brightness shifts every channel and clamps', () => {
    expect(one('brightness', { amount: 20 }, [100, 150, 250])).toEqual([151, 201, 255, 255]);
    expect(one('brightness', { amount: -100 }, [100, 150, 250])).toEqual([0, 0, 0, 255]);
    expect(one('brightness', { amount: 0 }, [100, 150, 250])).toEqual([100, 150, 250, 255]);
  });
  it('contrast pivots around mid grey', () => {
    expect(contrastSlope(0)).toBeCloseTo(1, 9);
    expect(contrastSlope(-100)).toBeCloseTo(0, 9);
    expect(contrastSlope(50)).toBeCloseTo(Math.tan((3 * Math.PI) / 8), 9);
    expect(one('contrast', { amount: 0 }, [10, 128, 240])).toEqual([10, 128, 240, 255]);
    const more = one('contrast', { amount: 50 }, [100, 128, 200]);
    expect(more[0]).toBe(Math.round((100 - 127.5) * contrastSlope(50) + 127.5));
    expect(more[0]).toBeLessThan(100);
    expect(more[1]).toBeGreaterThanOrEqual(128);
    expect(more[1]).toBeLessThanOrEqual(129);
    expect(more[2]).toBe(255);
    expect(one('contrast', { amount: -100 }, [0, 90, 255]).slice(0, 3)).toEqual([128, 128, 128]);
  });
  it('saturation at -100 leaves only luma', () => {
    const out = one('saturation', { amount: -100 }, [200, 100, 50]);
    const l = Math.round(luma(200, 100, 50));
    expect(out).toEqual([l, l, l, 255]);
    expect(one('saturation', { amount: 0 }, [200, 100, 50])).toEqual([200, 100, 50, 255]);
    const boosted = one('saturation', { amount: 100 }, [200, 100, 50]);
    expect(boosted[0]).toBeGreaterThan(200);
    expect(boosted[2]).toBeLessThan(50);
  });
  it('hue rotation keeps greys and luma, and returns after a full turn', () => {
    expect(hueMatrix(0).map((v) => Math.round(v * 1000) / 1000)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(one('hue', { degrees: 90 }, [120, 120, 120])).toEqual([120, 120, 120, 255]);
    const turned = one('hue', { degrees: 120 }, [200, 60, 60]);
    expect(turned[1]).toBeGreaterThan(turned[0]);
    expect(Math.abs(luma(turned[0], turned[1], turned[2]) - luma(200, 60, 60))).toBeLessThan(3);
    expect(one('hue', { degrees: 180 }, [200, 60, 60])).toEqual(one('hue', { degrees: -180 }, [200, 60, 60]));
  });
  it('exposure works in linear light: one stop doubles it', () => {
    const expected = Math.round(linearToByte(byteToLinear(100) * 2));
    expect(one('exposure', { stops: 1 }, [100, 100, 100])).toEqual([expected, expected, expected, 255]);
    expect(expected).toBe(138);
    expect(one('exposure', { stops: 0 }, [100, 37, 250])).toEqual([100, 37, 250, 255]);
    expect(one('exposure', { stops: -1 }, [138, 138, 138])[0]).toBe(100);
  });
  it('temperature warms by lifting red and lowering blue', () => {
    expect(one('temperature', { amount: 100 }, [100, 100, 100])).toEqual([125, 100, 75, 255]);
    expect(one('temperature', { amount: -100 }, [100, 100, 100])).toEqual([75, 100, 125, 255]);
  });
});

describe('effects', () => {
  it('greyscale and sepia follow their matrices', () => {
    const l = Math.round(luma(200, 100, 50));
    expect(one('greyscale', { amount: 100 }, [200, 100, 50])).toEqual([l, l, l, 255]);
    expect(one('greyscale', { amount: 0 }, [200, 100, 50])).toEqual([200, 100, 50, 255]);
    expect(one('sepia', { amount: 100 }, [255, 255, 255])).toEqual([255, 255, 239, 255]);
    expect(one('sepia', { amount: 100 }, [100, 100, 100])).toEqual([135, 120, 94, 255]);
  });
  it('invert flips colour and keeps alpha', () => {
    expect(Array.from(applyFilter(px([[10, 20, 30, 77]]), 1, 1, make('invert')))).toEqual([245, 235, 225, 77]);
  });
  it('threshold splits on luma', () => {
    const out = applyFilter(grey([100, 200, 127, 128]), 4, 1, make('threshold', { level: 50 }));
    expect(reds(out)).toEqual([0, 255, 0, 255]);
    expect(reds(applyFilter(grey([0, 255]), 2, 1, make('threshold', { level: 0 })))).toEqual([255, 255]);
  });
  it('posterise snaps to evenly spaced levels', () => {
    expect(reds(applyFilter(grey([0, 100, 200, 255]), 4, 1, make('posterise', { levels: 2 })))).toEqual([0, 0, 255, 255]);
    expect(reds(applyFilter(grey([0, 100, 200, 255]), 4, 1, make('posterise', { levels: 4 })))).toEqual([0, 85, 170, 255]);
  });
  it('pixelate averages each block', () => {
    const out = applyFilter(grey([0, 255, 100, 100, 0, 255, 100, 100]), 4, 2, make('pixelate', { size: 2 }));
    expect(reds(out)).toEqual([128, 128, 100, 100, 128, 128, 100, 100]);
  });
  it('pixelate ignores the colour of transparent pixels', () => {
    const out = applyFilter(px([[255, 0, 0, 255], [0, 255, 0, 0]]), 2, 1, make('pixelate', { size: 2 }));
    expect(Array.from(out)).toEqual([255, 0, 0, 128, 255, 0, 0, 128]);
  });
  it('box blur averages neighbours and repeats the edge', () => {
    expect(reds(applyFilter(grey([0, 255, 0]), 3, 1, make('blur', { radius: 1 })))).toEqual([85, 85, 85]);
    const spot = new Array(25).fill(0);
    spot[12] = 255;
    const out = reds(applyFilter(grey(spot), 5, 5, make('blur', { radius: 1 })));
    expect(out[12]).toBe(28);
    expect(out[6]).toBe(28);
    expect(out[0]).toBe(0);
    expect(out.reduce((a, b) => a + b, 0)).toBe(28 * 9);
    expect(reds(applyFilter(grey([40, 40, 40, 40]), 2, 2, make('blur', { radius: 3 })))).toEqual([40, 40, 40, 40]);
  });
  it('sharpen leaves flat areas alone and overshoots at an edge', () => {
    expect(reds(applyFilter(grey([90, 90, 90, 90, 90, 90, 90, 90, 90]), 3, 3, make('sharpen', { amount: 100 })))).toEqual(new Array(9).fill(90));
    const out = reds(applyFilter(grey([100, 100, 200, 200]), 4, 1, make('sharpen', { amount: 50 })));
    expect(out).toEqual([100, 50, 250, 200]);
  });
  it('duotone maps dark to one colour and light to the other', () => {
    const f = make('duotone', { dark: '#000080', light: '#FFFF00' });
    expect(Array.from(applyFilter(px([[0, 0, 0], [255, 255, 255], [128, 128, 128]]), 3, 1, f))).toEqual([0, 0, 128, 255, 255, 255, 0, 255, 128, 128, 64, 255]);
  });
});

describe('scale', () => {
  it('shrinks pixel sizes for a preview and skips what would be invisible', () => {
    const data = grey([0, 255, 0, 255]);
    expect(createPass(data.slice(), 4, 1, make('blur', { radius: 4 }), 0.1).units).toBe(0);
    expect(createPass(data.slice(), 4, 1, make('pixelate', { size: 8 }), 0.1).units).toBe(0);
    expect(reds(applyFilter(data, 4, 1, make('pixelate', { size: 8 }), 0.25))).toEqual([128, 128, 128, 128]);
    expect(reds(applyFilter(data, 4, 1, make('blur', { radius: 4 }), 0.1))).toEqual([0, 255, 0, 255]);
  });
});

describe('stack', () => {
  const image = grey([100, 200]);
  it('applies filters in order', () => {
    const invertThenThreshold = applyStack(image, 2, 1, [make('invert'), make('threshold', { level: 50 })]);
    const thresholdThenInvert = applyStack(image, 2, 1, [make('threshold', { level: 50 }), make('invert')]);
    expect(reds(invertThenThreshold)).toEqual([255, 0]);
    expect(reds(thresholdThenInvert)).toEqual([255, 0]);
    const a = applyStack(image, 2, 1, [make('brightness', { amount: 40 }), make('posterise', { levels: 2 })]);
    const b = applyStack(image, 2, 1, [make('posterise', { levels: 2 }), make('brightness', { amount: 40 })]);
    expect(reds(a)).toEqual([255, 255]);
    expect(reds(b)).toEqual([102, 255]);
  });
  it('skips filters that are switched off and never changes its input', () => {
    expect(reds(applyStack(image, 2, 1, [make('invert', {}, false)]))).toEqual([100, 200]);
    applyStack(image, 2, 1, [make('invert')]);
    expect(reds(image)).toEqual([100, 200]);
  });
  it('gives the same pixels when run in slices', () => {
    const size = 24;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : (i * 37 + (i >> 3) * 11) % 256;
    for (const kind of ['blur', 'sharpen', 'pixelate', 'dither', 'halftone', 'contrast'] as FilterKind[]) {
      const whole = applyFilter(data, size, size, make(kind));
      const sliced = data.slice();
      const pass = createPass(sliced, size, size, make(kind));
      for (let u = 0; u < pass.units; u += 5) pass.step(u, Math.min(pass.units, u + 5));
      expect(Array.from(sliced)).toEqual(Array.from(whole));
    }
  });
});
