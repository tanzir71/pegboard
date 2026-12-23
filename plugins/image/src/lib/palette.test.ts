import { describe, expect, it } from 'vitest';
import { buildPalette, hardenAlpha, medianCut, sampleOpaque, settle } from './palette';

/** Build RGBA bytes from a list of [r, g, b, a] pixels. */
const pixels = (list: number[][]) => Uint8ClampedArray.from(list.reduce<number[]>((all, p) => all.concat(p), []));
const repeat = (pixel: number[], times: number) => Array.from({ length: times }, () => pixel);

describe('hardenAlpha', () => {
  it('makes pixels fully opaque or fully clear and counts the clear ones', () => {
    const hard = hardenAlpha(pixels([[10, 20, 30, 200], [40, 50, 60, 100], [70, 80, 90, 128]]));
    expect(Array.from(hard.data)).toEqual([10, 20, 30, 255, 0, 0, 0, 0, 70, 80, 90, 255]);
    expect(hard.clear).toBe(1);
  });
  it('does not change the input', () => {
    const input = pixels([[1, 2, 3, 4]]);
    hardenAlpha(input);
    expect(Array.from(input)).toEqual([1, 2, 3, 4]);
  });
});

describe('medianCut', () => {
  it('finds the two colours of a two-colour image exactly', () => {
    const data = pixels(repeat([255, 255, 255, 255], 30).concat(repeat([0, 0, 0, 255], 10)));
    const palette = medianCut(sampleOpaque(data), 2);
    const keys = palette.map((c) => `${c.r},${c.g},${c.b}`).sort();
    expect(keys).toEqual(['0,0,0', '255,255,255']);
  });
  it('returns fewer colours when the image does not hold that many', () => {
    const data = pixels(repeat([200, 10, 10, 255], 8).concat(repeat([10, 10, 200, 255], 8)));
    expect(medianCut(sampleOpaque(data), 6).length).toBe(2);
  });
  it('splits along the channel with the widest spread', () => {
    const data = pixels([[0, 100, 100, 255], [10, 100, 100, 255], [240, 100, 100, 255], [250, 100, 100, 255]]);
    const palette = medianCut(sampleOpaque(data), 2).sort((a, b) => a.r - b.r);
    expect(palette).toEqual([{ r: 5, g: 100, b: 100, a: 255 }, { r: 245, g: 100, b: 100, a: 255 }]);
  });
  it('gives nothing for an image with no opaque pixels', () => {
    expect(medianCut(sampleOpaque(pixels(repeat([5, 5, 5, 0], 4))), 4)).toEqual([]);
  });
});

describe('settle', () => {
  it('moves each colour to the average of its nearest samples', () => {
    const samples = sampleOpaque(pixels([[0, 0, 0, 255], [20, 20, 20, 255], [240, 240, 240, 255], [250, 250, 250, 255]]));
    const settled = settle(samples, [{ r: 60, g: 60, b: 60, a: 255 }, { r: 200, g: 200, b: 200, a: 255 }]);
    expect(settled).toEqual([{ r: 10, g: 10, b: 10, a: 255 }, { r: 245, g: 245, b: 245, a: 255 }]);
  });
  it('keeps a colour that wins no sample', () => {
    const samples = sampleOpaque(pixels([[0, 0, 0, 255]]));
    const settled = settle(samples, [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 0, b: 0, a: 255 }]);
    expect(settled[1]).toEqual({ r: 255, g: 0, b: 0, a: 255 });
  });
});

describe('buildPalette', () => {
  it('adds one transparent entry when the image has see-through pixels', () => {
    const data = pixels(repeat([255, 0, 0, 255], 6).concat(repeat([0, 0, 0, 0], 10)));
    const palette = buildPalette(data, 4);
    expect(palette.colors).toEqual([{ r: 255, g: 0, b: 0, a: 255 }, { r: 0, g: 0, b: 0, a: 0 }]);
    expect(palette.clearIndex).toBe(1);
  });
  it('has no transparent entry for an opaque image', () => {
    const palette = buildPalette(pixels(repeat([9, 9, 9, 255], 4)), 2);
    expect(palette.clearIndex).toBe(-1);
    expect(palette.colors).toEqual([{ r: 9, g: 9, b: 9, a: 255 }]);
  });
  it('gives the same palette every time', () => {
    const list: number[][] = [];
    for (let i = 0; i < 500; i++) list.push([(i * 37) % 256, (i * 91) % 256, (i * 13) % 256, 255]);
    const data = pixels(list);
    expect(buildPalette(data, 8)).toEqual(buildPalette(data, 8));
    expect(buildPalette(data, 8).colors.length).toBe(8);
  });
});
